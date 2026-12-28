/**
 * Rolling countryside around a permanent circuit.
 *
 * Design ref: 02_design.md section 6.7.5. The land is a smooth average of the
 * road's own elevation, so the course lies in the hills instead of on top of
 * a ridge; close to the road it is held within embankment-like slopes and
 * dips just below the pavement.
 */

import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { SideRange } from "../course/facilities";
import { trackBounds } from "./environment";
import { createGroundMaterial, setGroundCover } from "./groundSurface";
import { buildHeightField, RoadIndex, SEGMENT_M } from "./heightField";
import type { Overpass } from "./overpass";
import { inRange, sweep, uncovered, valueNoise, type Roadside } from "./placement";
import { DRAW_LATER, markGround } from "./scenery";

const FLAT_M = 5.4; // [m] level ground outside the barriers: the shoulder
const BURIED_M = 0.6; // the land passes this far below the road and everything beside it
const CUT_SLOPE = 0.55; // steepest rise away from the road
const FILL_SLOPE = 0.4; // steepest drop
const ABUTMENT_SLOPE = 3; // rise beside the lower road where the upper one crosses it
const CLAMP_REACH_M = 130; // beyond this the road no longer limits the land
const AVERAGE_STEP = 4; // use every nth segment for the average
const AVERAGE_BLUR_M = 30;
const HILL_HEIGHT_M = 26;

const CELLS_M: [number, number, number] = [4, 16, 48];
const EXTENT_M = 1700; // past the course: beyond where the haze hides everything

const SHOULDER_M = 5.6; // level strip outside the barrier

const MOUNTAIN_DISTANCE_M = 3600;

export class Landscape {
  private readonly roads: RoadIndex;

  constructor(
    private readonly track: Roadside,
    /** Stretches where something needs level ground farther out than usual; depth from the barrier. */
    pads: (SideRange & { depth: number })[],
    private readonly overpass: Overpass | null,
  ) {
    this.roads = new RoadIndex(track, CLAMP_REACH_M, (s, side) => {
      // The road index works in straight pieces, over which the barrier may swing in and out.
      const barrier = Math.max(...[0, 0.5, 1].map((t) => track.barrierAt(track.sampleAt(s + t * SEGMENT_M), side)));
      return barrier + pads.reduce((depth, pad) => (pad.side === side && inRange(s, pad) ? Math.max(depth, pad.depth) : depth), FLAT_M);
    });
  }

  /** How far (x, z) is outside the level ground beside the road; negative on it. Large where no road is near. */
  clearance(x: number, z: number): number {
    return this.roads.clearance(x, z);
  }

  heightAt(x: number, z: number): number {
    let floor = -Infinity;
    let cap = Infinity;
    let clearance = CLAMP_REACH_M;
    let steepCaps: number[] | null = null;
    let onUpperRoad = false;
    this.roads.visit(x, z, (beyond, roadY, segment) => {
      clearance = Math.min(clearance, beyond);
      const outside = Math.max(0, beyond);
      const level = roadY - BURIED_M;
      if (this.overpass && Math.abs(segment.s - this.overpass.lowerS) < 40) (steepCaps ??= []).push(level, outside);
      else {
        if (beyond <= 1) onUpperRoad = true;
        cap = Math.min(cap, level + CUT_SLOPE * outside);
      }
      floor = Math.max(floor, level - FILL_SLOPE * outside);
    });
    // Beside the lower road at the bridge, the land climbs at once to carry
    // the upper road, and gently everywhere else.
    const caps = steepCaps as number[] | null;
    if (caps) {
      const slope = onUpperRoad ? ABUTMENT_SLOPE : CUT_SLOPE;
      for (let i = 0; i < caps.length; i += 2) cap = Math.min(cap, caps[i] + slope * caps[i + 1]);
    }

    const { segments } = this.roads;
    let sum = 0;
    let total = 0;
    let nearestSq = Infinity;
    for (let i = 0; i < segments.length; i += AVERAGE_STEP) {
      const segment = segments[i];
      const distanceSq = (x - segment.x) ** 2 + (z - segment.z) ** 2;
      nearestSq = Math.min(nearestSq, distanceSq);
      const weight = 1 / (distanceSq + AVERAGE_BLUR_M * AVERAGE_BLUR_M) ** 1.5;
      sum += weight * segment.y;
      total += weight;
    }
    const away = Math.sqrt(nearestSq);
    const hills =
      (valueNoise(x / 260, z / 260) - 0.45) * HILL_HEIGHT_M * THREE.MathUtils.smoothstep(away, 40, 500) +
      (valueNoise(x / 45 + 7, z / 45) - 0.5) * 2.4 * THREE.MathUtils.smoothstep(clearance, 0, 40);
    const natural = sum / total - BURIED_M + hills;
    return Math.min(Math.max(natural, floor), cap);
  }

  /** The land itself, level strips behind the barriers, and mountains on the horizon. */
  build(bridges: SideRange[], horizonColor: number): THREE.Group {
    const group = new THREE.Group();
    group.name = "landscape";
    const material = createGroundMaterial();
    for (const block of this.buildLand()) {
      const mesh = markGround(new THREE.Mesh(block, material));
      mesh.renderOrder = DRAW_LATER.land;
      group.add(mesh);
    }
    group.add(markGround(this.buildShoulders(bridges, material)));
    group.add(buildMountains(this.track, horizonColor, (x, _z, ridge) => 60 + 520 * ridge * (0.675 - 0.325 * x)));
    return group;
  }

  private buildLand(): THREE.BufferGeometry[] {
    return buildHeightField(this.track, this.roads, {
      extent: EXTENT_M,
      cells: CELLS_M,
      heightAt: (x, z) => this.heightAt(x, z),
      coverAt: (x, z, normalY) => {
        const clearance = this.clearance(x, z);
        const steepness = THREE.MathUtils.smoothstep(1 - normalY, 0.03, 0.12);
        return [THREE.MathUtils.smoothstep(clearance, 2, 14), forestAt(x, z, clearance), 0.25 + 0.4 * steepness];
      },
    });
  }

  private buildShoulders(bridges: SideRange[], material: THREE.Material): THREE.Mesh {
    const strips = (["left", "right"] as const).flatMap((side) =>
      uncovered(this.track, side, bridges).map((range) => {
        const geometry = sweep(this.track, range, () => [
          [{ out: 0, up: 0, u: 0 }, { out: SHOULDER_M * 0.65, up: -0.04, u: 1 }],
          [{ out: SHOULDER_M * 0.65, up: -0.04, u: 1 }, { out: SHOULDER_M, up: -1.1, u: 2 }],
          // Buried, except where the ground falls away more steeply than usual.
          [{ out: SHOULDER_M, up: -1.1, u: 2 }, { out: SHOULDER_M + 0.9, up: -5, u: 3 }],
        ]);
        return setGroundCover(geometry, (u) => (u < 0.5 ? [0.9, 0, 0.75] : [0.6, 0, 0.35]));
      }),
    );
    return new THREE.Mesh(mergeGeometries(strips), material);
  }
}

/** How wooded the land is, 0..1. Used for both the trees and the color of the ground beneath them. */
export function forestAt(x: number, z: number, clearance: number): number {
  const patches = 0.65 * valueNoise(x / 150 + 31, z / 150 + 12) + 0.35 * valueNoise(x / 47, z / 47 + 5);
  return THREE.MathUtils.smoothstep(patches, 0.42, 0.56) * THREE.MathUtils.smoothstep(clearance, 6, 16);
}

/**
 * Two hazy ranges on the horizon. `heightToward(x, z, ridge)` gives their
 * height [m] in a direction from the course; `ridge` is the outline, 0..1.
 */
export function buildMountains(
  track: Roadside,
  horizonColor: number,
  heightToward: (x: number, z: number, ridge: number) => number,
): THREE.Group {
  const group = new THREE.Group();
  group.name = "mountains";
  const bounds = trackBounds(track);
  const steps = 240;
  const haze = new THREE.Color(horizonColor);
  for (const [layer, tint, distance, scale] of [
    [0, 0x7d95a8, MOUNTAIN_DISTANCE_M + 500, 1],
    [1, 0x6d8791, MOUNTAIN_DISTANCE_M, 0.55],
  ] as const) {
    const positions: number[] = [];
    const colors: number[] = [];
    const indices: number[] = [];
    const color = new THREE.Color(tint);
    for (let i = 0; i <= steps; i++) {
      const angle = (i / steps) * Math.PI * 2;
      const [cx, cz] = [Math.cos(angle), Math.sin(angle)];
      const noise = (f: number): number => valueNoise(cx * f + 40 + layer * 9, cz * f + 40);
      const ridge = 0.55 * noise(2.2) + 0.28 * noise(6) + 0.12 * noise(17) + 0.05 * noise(45);
      const height = heightToward(cx, cz, ridge) * scale;
      const x = bounds.centerX + cx * distance;
      const z = bounds.centerZ + cz * distance;
      positions.push(x, bounds.minY - 150, z, x, bounds.minY + height, z);
      haze.toArray(colors, colors.length);
      haze.clone().lerp(color, 0.75).toArray(colors, colors.length);
      if (i > 0) indices.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2 - 1, i * 2 + 1, i * 2);
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    geometry.setIndex(indices);
    // Unlit and without fog: at this distance they are nothing but haze.
    const material = new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide });
    const range = new THREE.Mesh(geometry, material);
    range.userData.noShadow = true;
    group.add(range);
  }
  return group;
}
