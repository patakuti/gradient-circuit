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
import type { Track } from "../sim/track";
import { trackBounds } from "./environment";
import { createGroundMaterial, setGroundCover } from "./groundSurface";
import type { Overpass } from "./overpass";
import { inRange, sweep, uncovered, valueNoise } from "./placement";
import { markGround } from "./scenery";

const SEGMENT_M = 10; // the track, as straight pieces
const FLAT_M = 17; // [m] level ground each side of the centerline: road, grass, barrier and shoulder
const BURIED_M = 0.6; // the land passes this far below the road and everything beside it
const CUT_SLOPE = 0.55; // steepest rise away from the road
const FILL_SLOPE = 0.4; // steepest drop
const ABUTMENT_SLOPE = 3; // rise beside the lower road where the upper one crosses it
const CLAMP_REACH_M = 130; // beyond this the road no longer limits the land
const AVERAGE_STEP = 4; // use every nth segment for the average
const AVERAGE_BLUR_M = 30;
const HILL_HEIGHT_M = 26;

const BLOCK_M = 96;
const FINE_CELL_M = 4;
const COARSE_CELL_M = 16;
const FAR_CELL_M = 48;
const EXTENT_M = 1700; // past the course: beyond where the haze hides everything
const SKIRT_M = 6;

const SHOULDER_M = 5.6; // level strip outside the barrier

const MOUNTAIN_DISTANCE_M = 3600;

interface Segment {
  x: number;
  z: number;
  y: number;
  dx: number; // to the next segment's start
  dy: number;
  dz: number;
  lengthSq: number;
  flatLeft: number;
  flatRight: number;
  underBridge: boolean;
}

export class Landscape {
  private readonly segments: Segment[] = [];
  private readonly nearby = new Map<number, Segment[]>();

  constructor(
    private readonly track: Track,
    /** Stretches where something needs level ground farther out than usual; depth from the centerline. */
    pads: (SideRange & { depth: number })[],
    overpass: Overpass | null,
  ) {
    const count = Math.round(track.length / SEGMENT_M);
    for (let i = 0; i < count; i++) {
      const s = (i / count) * track.length;
      const a = track.sampleAt(s).position;
      const b = track.sampleAt(((i + 1) / count) * track.length).position;
      const flat = (side: "left" | "right"): number =>
        pads.reduce((depth, pad) => (pad.side === side && inRange(s, pad) ? Math.max(depth, pad.depth) : depth), FLAT_M);
      const [dx, dy, dz] = [b.x - a.x, b.y - a.y, b.z - a.z];
      this.segments.push({
        ...{ x: a.x, y: a.y, z: a.z, dx, dy, dz },
        lengthSq: dx * dx + dz * dz,
        flatLeft: flat("left"),
        flatRight: flat("right"),
        underBridge: overpass !== null && Math.abs(s - overpass.lowerS) < 40,
      });
    }
    for (const segment of this.segments) {
      const reach = CLAMP_REACH_M + BLOCK_M;
      for (let bx = Math.floor((segment.x - reach) / BLOCK_M); bx <= (segment.x + reach) / BLOCK_M; bx++) {
        for (let bz = Math.floor((segment.z - reach) / BLOCK_M); bz <= (segment.z + reach) / BLOCK_M; bz++) {
          const key = blockKey(bx, bz);
          const list = this.nearby.get(key);
          if (list) list.push(segment);
          else this.nearby.set(key, [segment]);
        }
      }
    }
  }

  /** How far (x, z) is outside the level ground beside the road; negative on it. Large where no road is near. */
  clearance(x: number, z: number): number {
    let best = CLAMP_REACH_M;
    this.visitNearby(x, z, (beyond) => (best = Math.min(best, beyond)));
    return best;
  }

  heightAt(x: number, z: number): number {
    let floor = -Infinity;
    let cap = Infinity;
    let clearance = CLAMP_REACH_M;
    let steepCaps: number[] | null = null;
    let onUpperRoad = false;
    this.visitNearby(x, z, (beyond, roadY, segment) => {
      clearance = Math.min(clearance, beyond);
      const outside = Math.max(0, beyond);
      const level = roadY - BURIED_M;
      if (segment.underBridge) (steepCaps ??= []).push(level, outside);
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

    let sum = 0;
    let total = 0;
    let nearestSq = Infinity;
    for (let i = 0; i < this.segments.length; i += AVERAGE_STEP) {
      const segment = this.segments[i];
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
    for (const block of this.buildBlocks()) group.add(markGround(new THREE.Mesh(block, material)));
    group.add(markGround(this.buildShoulders(bridges, material)));
    group.add(buildMountains(this.track, horizonColor));
    return group;
  }

  private visitNearby(x: number, z: number, visit: (beyond: number, roadY: number, segment: Segment) => void): void {
    const list = this.nearby.get(blockKey(Math.floor(x / BLOCK_M), Math.floor(z / BLOCK_M)));
    if (!list) return;
    for (const segment of list) {
      const px = x - segment.x;
      const pz = z - segment.z;
      const t = Math.max(0, Math.min(1, (px * segment.dx + pz * segment.dz) / segment.lengthSq));
      const distance = Math.hypot(px - t * segment.dx, pz - t * segment.dz);
      // sim/track.ts: normal = up x tangent, positive to the left.
      const left = px * segment.dz - pz * segment.dx > 0;
      const beyond = distance - (left ? segment.flatLeft : segment.flatRight);
      if (beyond < CLAMP_REACH_M) visit(beyond, segment.y + t * segment.dy, segment);
    }
  }

  private buildBlocks(): THREE.BufferGeometry[] {
    const bounds = trackBounds(this.track);
    const blocks: THREE.BufferGeometry[] = [];
    const far: THREE.BufferGeometry[] = [];
    const x0 = Math.floor((bounds.minX - EXTENT_M) / BLOCK_M);
    const x1 = Math.ceil((bounds.maxX + EXTENT_M) / BLOCK_M);
    const z0 = Math.floor((bounds.minZ - EXTENT_M) / BLOCK_M);
    const z1 = Math.ceil((bounds.maxZ + EXTENT_M) / BLOCK_M);
    for (let bx = x0; bx < x1; bx++) {
      for (let bz = z0; bz < z1; bz++) {
        // The block's half diagonal: any road inside it, or just beside it, makes it fine.
        const clearance = this.clearance((bx + 0.5) * BLOCK_M, (bz + 0.5) * BLOCK_M) - BLOCK_M * 0.71;
        if (clearance < 15) blocks.push(this.buildBlock(bx, bz, FINE_CELL_M));
        else if (clearance < CLAMP_REACH_M - BLOCK_M * 0.72) blocks.push(this.buildBlock(bx, bz, COARSE_CELL_M));
        else far.push(this.buildBlock(bx, bz, FAR_CELL_M));
      }
    }
    return [...blocks, mergeGeometries(far)];
  }

  private buildBlock(bx: number, bz: number, cell: number): THREE.BufferGeometry {
    const n = BLOCK_M / cell;
    const side = n + 3; // one extra ring: neighbors for the normals, then folded down as a skirt
    const heights = new Float32Array(side * side);
    for (let row = 0; row < side; row++) {
      for (let col = 0; col < side; col++) {
        heights[row * side + col] = this.heightAt(bx * BLOCK_M + (col - 1) * cell, bz * BLOCK_M + (row - 1) * cell);
      }
    }
    const positions = new Float32Array(side * side * 3);
    const normals = new Float32Array(side * side * 3);
    const cover = new Float32Array(side * side * 3);
    const indices: number[] = [];
    const normal = new THREE.Vector3();
    for (let row = 0; row < side; row++) {
      for (let col = 0; col < side; col++) {
        const i = row * side + col;
        const c = Math.min(Math.max(col, 1), n + 1);
        const r = Math.min(Math.max(row, 1), n + 1);
        const inner = r * side + c;
        const x = bx * BLOCK_M + (c - 1) * cell;
        const z = bz * BLOCK_M + (r - 1) * cell;
        const y = heights[inner] - (inner === i ? 0 : SKIRT_M);
        positions.set([x, y, z], i * 3);
        normal
          .set(heights[inner - 1] - heights[inner + 1], 2 * cell, heights[inner - side] - heights[inner + side])
          .normalize();
        normal.toArray(normals, i * 3);
        const clearance = this.clearance(x, z);
        const steepness = THREE.MathUtils.smoothstep(1 - normal.y, 0.03, 0.12);
        cover.set([THREE.MathUtils.smoothstep(clearance, 2, 14), forestAt(x, z, clearance), 0.25 + 0.4 * steepness], i * 3);
        if (row > 0 && col > 0) indices.push(i - side - 1, i - 1, i - side, i - side, i - 1, i);
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
    geometry.setAttribute("groundCover", new THREE.BufferAttribute(cover, 3));
    geometry.setIndex(indices);
    return geometry;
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

function blockKey(bx: number, bz: number): number {
  return (bx + 5000) * 10000 + (bz + 5000);
}

/** How wooded the land is, 0..1. Used for both the trees and the color of the ground beneath them. */
export function forestAt(x: number, z: number, clearance: number): number {
  const patches = 0.65 * valueNoise(x / 150 + 31, z / 150 + 12) + 0.35 * valueNoise(x / 47, z / 47 + 5);
  return THREE.MathUtils.smoothstep(patches, 0.42, 0.56) * THREE.MathUtils.smoothstep(clearance, 6, 16);
}

/** Two hazy ranges on the horizon, higher beyond the far end of the course. */
function buildMountains(track: Track, horizonColor: number): THREE.Group {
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
      const towardWest = 0.5 - 0.5 * cx;
      const height = (60 + 520 * ridge * (0.35 + 0.65 * towardWest)) * scale;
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
