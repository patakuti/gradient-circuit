/**
 * The ground of a street course on a steep coast: a level terrace beside the
 * road, stone walls holding it up (or holding the hill back), and rocky slopes
 * and sea beyond.
 *
 * Design ref: 02_design.md section 6.7.6.
 */

import * as THREE from "three";
import type { CourseFeature } from "../course/catalog";
import type { Side, StreetFacilities } from "../course/facilities";
import { createPavingTexture, createStoneWallTextures } from "./cityTextures";
import { grandstandDepth } from "./grandstand";
import { buildHeightField, RoadIndex } from "./heightField";
import { createHillMaterial } from "./hillSurface";
import { besideTrack, inRange, rangeLength, sideSign, sweepMesh, valueNoise, type Profile, type Roadside } from "./placement";
import { DRAW_LATER, markGround } from "./scenery";
import { createCurbGroundMaterial, GROUND_TILE_M } from "./streetCurbs";
import { createWaterNormalTexture } from "./textures";
import { TUNNEL_ROOF_M } from "./tunnel";

const SIDES = ["left", "right"] as const;

const BURIED_M = 0.6; // the land passes this far below the terraces
const TERRACE_M = 19; // room for a row of buildings
const OPEN_TERRACE_M = 11;
const QUAY_M = 9;
const MIN_TERRACE_M = 1.2;
const TERRACE_CHANGE = 0.5; // [m/m] how fast the width may change along the road
const WALL_SLOPE = 5; // the land drops or climbs this steeply behind the walls
const DROP_INSET_M = 5; // where it drops, it starts this far under the terrace, so it stays behind the wall
const RISE_GAP_M = 1.5; // where it climbs, it starts this far outside, so the mesh can't cut the corner onto the road
const REACH_M = 130;
const CELLS_M: [number, number, number] = [3, 8, 32];
const EXTENT_M = 2300;

const SEABED_M = 7; // below sea level
const AVERAGE_BLUR_M = 26;
const AVERAGE_STEP = 6; // use every nth piece of road for the average
const HILL_SLOPE = 0.3;
const HILL_TOP_M = 330;

const TUNNEL_CLEAR_M = 5.5; // below the road this far out: more than a grid cell past the wall, so no slope shows inside
const TUNNEL_ROOF_REACH_M = 9; // [m] the land stays level with the tunnel roof this far from its wall

const CHUNK_M = 200;
const PAVING_TILE_M = 4;
const WALL_TILE_M = 5;
const PARAPET_M = 0.9;
const QUAY_EDGE_M = 0.25;
const SIDEWALK_M = 0.12; // height of the curbstone
const SIDEWALK_START_M = 0.42; // behind the barrier's posts
const HIGHEST_WALL_M = 16;

/** Evens out a closed row of widths without exceeding any of them: the least nearby, then averaged. */
function smoothedBelow(widths: Float32Array, reach: number): Float32Array {
  const n = widths.length;
  const around = (values: Float32Array, i: number): number[] => Array.from({ length: 2 * reach + 1 }, (_, k) => values[(i + k - reach + n) % n]);
  const least = widths.map((_, i) => Math.min(...around(widths, i)));
  return least.map((_, i) => around(least, i).reduce((a, b) => a + b) / (2 * reach + 1));
}

export class CityLand {
  /** Roads with their terraces as the level ground. */
  private readonly roads: RoadIndex;
  /** Roads with only what lies between the barriers. */
  private readonly corridor: RoadIndex;
  private readonly terraces: Record<Side, Float32Array>;
  private readonly tunnel: CourseFeature | undefined;

  constructor(
    private readonly track: Roadside,
    features: CourseFeature[],
    private readonly street: StreetFacilities,
  ) {
    this.tunnel = features.find((feature) => feature.type === "tunnel");
    this.corridor = new RoadIndex(track, REACH_M, (s, side) => track.barrierAt(track.sampleAt(s), side), 4);
    this.terraces = { left: this.layTerrace("left"), right: this.layTerrace("right") };
    this.roads = new RoadIndex(track, REACH_M, (s, side) => track.barrierAt(track.sampleAt(s), side) + this.terraceAt(s, side), 6);
  }

  get seaLevel(): number {
    return this.street.coast.seaLevel;
  }

  isCoast(s: number, side: Side): boolean {
    return side === "left" && inRange(s, this.street.coast);
  }

  isTunnel(s: number): boolean {
    return this.tunnel !== undefined && inRange(s, this.tunnel);
  }

  /** Width [m] of the level ground outside the barrier. */
  terraceAt(s: number, side: Side): number {
    const n = this.terraces[side].length;
    return this.terraces[side][((Math.round(s) % n) + n) % n];
  }

  /** How far (x, z) is outside the nearest terrace. */
  clearance(x: number, z: number): number {
    return this.roads.clearance(x, z);
  }

  /** How far (x, z) is outside the nearest barrier. */
  offRoad(x: number, z: number): number {
    return this.corridor.clearance(x, z);
  }

  /** The nearest road: which stretch, which side of it, how far from its centerline. */
  nearest(x: number, z: number): { s: number; side: Side; distance: number } {
    let best = Infinity;
    let near = this.corridor.segments[0];
    const { segments } = this.corridor;
    for (let i = 0; i < segments.length; i += 2) {
      const segment = segments[i];
      const distanceSq = (x - segment.x) ** 2 + (z - segment.z) ** 2;
      if (distanceSq < best) [best, near] = [distanceSq, segment];
    }
    const left = (x - near.x) * near.dz - (z - near.z) * near.dx > 0;
    return { s: near.s, side: left ? "left" : "right", distance: Math.sqrt(best) };
  }

  isSea(x: number, z: number): boolean {
    const near = this.nearest(x, z);
    return this.isCoast(near.s, near.side) && this.headlandAt(x, z) < this.seaLevel;
  }

  heightAt(x: number, z: number): number {
    let floor = -Infinity;
    let cap = Infinity;
    this.roads.visit(x, z, (beyond, roadY, segment, side) => {
      const level = roadY - BURIED_M;
      if (side === "right" && this.isTunnel(segment.s)) {
        // Over the tunnel the land climbs to the roof, just outside its wall.
        const out = beyond + this.terraceAt(segment.s, side);
        if (out < TUNNEL_CLEAR_M) cap = Math.min(cap, level);
        else floor = Math.max(floor, roadY + TUNNEL_ROOF_M - 0.3 - WALL_SLOPE * Math.max(0, out - TUNNEL_ROOF_REACH_M));
        return;
      }
      cap = Math.min(cap, level + WALL_SLOPE * Math.max(0, beyond - RISE_GAP_M));
      const inset = Math.min(this.terraceAt(segment.s, side) - 0.5, DROP_INSET_M);
      floor = Math.max(floor, level - WALL_SLOPE * Math.max(0, beyond + inset));
    });
    return Math.min(Math.max(this.naturalAt(x, z), floor), cap);
  }

  /** The land as it would be without the roads' terraces. */
  private naturalAt(x: number, z: number): number {
    let sum = 0;
    let total = 0;
    let nearestSq = Infinity;
    const { segments } = this.corridor;
    let near = segments[0];
    for (let i = 0; i < segments.length; i += AVERAGE_STEP) {
      const segment = segments[i];
      const distanceSq = (x - segment.x) ** 2 + (z - segment.z) ** 2;
      if (distanceSq < nearestSq) [nearestSq, near] = [distanceSq, segment];
      const blurred = distanceSq + AVERAGE_BLUR_M * AVERAGE_BLUR_M;
      const weight = 1 / (blurred * Math.sqrt(blurred));
      sum += weight * segment.y;
      total += weight;
    }
    const headland = this.headlandAt(x, z);
    const left = (x - near.x) * near.dz - (z - near.z) * near.dx > 0;
    if (left && this.isCoast(near.s, "left")) return Math.max(this.seaLevel - SEABED_M, headland);

    const away = Math.sqrt(nearestSq);
    let rise = 0;
    if (left) {
      // Outside the lap is inland. The hills flatten out toward both ends of the coast.
      const { sStart, sEnd } = this.street.coast;
      const fromCoast = Math.min(Math.abs(sStart - near.s), rangeLength(this.track, { sStart: sEnd, sEnd: near.s }));
      const inland = THREE.MathUtils.smoothstep(fromCoast, 20, 330);
      const slope = HILL_SLOPE * (0.75 + 0.5 * valueNoise(x / 210 + 3, z / 210));
      rise = HILL_TOP_M * inland * (1 - Math.exp((-slope * Math.max(0, away - 15)) / HILL_TOP_M));
    }
    const bumps =
      (valueNoise(x / 38 + 11, z / 38) - 0.5) * 5 * THREE.MathUtils.smoothstep(away, 15, 60) +
      (valueNoise(x / 170, z / 170 + 8) - 0.5) * 60 * THREE.MathUtils.smoothstep(away, 120, 700);
    return Math.max(sum / total - BURIED_M + rise + Math.max(bumps, -rise * 0.6 - 3), headland);
  }

  /** Height of the rocky headland, or far below the sea outside it. */
  headlandAt(x: number, z: number): number {
    const { headland } = this.street;
    const ragged = 0.13 * (valueNoise(x / 26, z / 26) - 0.5) + 0.1 * (valueNoise(x / 9, z / 9) - 0.5);
    const inside = 1 - Math.hypot((x - headland.x) / headland.halfLength, (z - headland.z) / headland.halfDepth) + ragged;
    const base = this.seaLevel - SEABED_M;
    return base + (headland.top - base) * THREE.MathUtils.smoothstep(inside, 0, 0.22);
  }

  /**
   * As wide as wanted, but never past the point where the offset curve would
   * fold in on itself, nor closer to another stretch of road than to its own.
   */
  private layTerrace(side: Side): Float32Array {
    const { track, street } = this;
    const n = track.count;
    const widths = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const s = i * track.ds;
      const sample = track.sampleAt(s);
      const barrier = track.barrierAt(sample, side);
      if (this.isTunnel(s)) {
        widths[i] = 1.6;
        continue;
      }
      const open = street.openSides.some((range) => range.side === side && inRange(s, range));
      let wanted = this.isCoast(s, side) ? QUAY_M : open ? OPEN_TERRACE_M : TERRACE_M;
      for (const stand of street.grandstands) {
        const near = { sStart: stand.sStart - 12 + track.length, sEnd: stand.sEnd + 12 };
        if (stand.side === side && inRange(s, { ...near, sStart: near.sStart % track.length })) wanted = Math.max(wanted, grandstandDepth(stand));
      }
      for (const place of [street.casino, street.pool]) {
        if (place.side === side && inRange(s, { sStart: place.sStart - 6, sEnd: place.sEnd + 6 })) wanted = Math.max(wanted, 34);
      }
      const bend = Math.max(...[-8, -4, 0, 4, 8].map((d) => track.sampleAt(s + d).curvature * sideSign(side)));
      if (bend > 0) wanted = Math.min(wanted, 0.7 / bend - barrier);
      let width = MIN_TERRACE_M;
      while (width < wanted && !this.closerToAnotherRoad(besideTrack(track, sample, side, width + 1, 0), s, width + 1)) width += 1;
      widths[i] = Math.max(MIN_TERRACE_M, Math.min(width, wanted));
    }
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < n; i++) widths[i] = Math.min(widths[i], widths[(i - 1 + n) % n] + TERRACE_CHANGE);
      for (let i = n - 1; i >= 0; i--) widths[i] = Math.min(widths[i], widths[(i + 1) % n] + TERRACE_CHANGE);
    }
    return smoothedBelow(widths, 6);
  }

  private closerToAnotherRoad(at: THREE.Vector3, s: number, width: number): boolean {
    let closer = false;
    this.corridor.visit(at.x, at.z, (beyond, _roadY, segment) => {
      const along = Math.abs(segment.s - s);
      if (Math.min(along, this.track.length - along) > 45 && beyond < width + 0.6) closer = true;
    });
    return closer;
  }

  build(): THREE.Group {
    const group = new THREE.Group();
    group.name = "cityLand";
    const hills = createHillMaterial(this.seaLevel);
    for (const block of buildHeightField(this.track, this.roads, {
      extent: EXTENT_M,
      cells: CELLS_M,
      skirt: 45, // cliffs
      heightAt: (x, z) => this.heightAt(x, z),
      coverAt: (x, z, normalY) => {
        const { distance } = this.nearest(x, z);
        const town = 1 - THREE.MathUtils.smoothstep(distance, 500, 1300);
        return [town, 1 - normalY, 0];
      },
    })) {
      const mesh = markGround(new THREE.Mesh(block, hills));
      mesh.name = "hills";
      mesh.renderOrder = DRAW_LATER.land;
      group.add(mesh);
    }
    group.add(this.buildTerraces(), this.buildSea());
    return group;
  }

  private buildTerraces(): THREE.Group {
    const group = new THREE.Group();
    group.name = "terraces";
    const paving = new THREE.MeshStandardMaterial({ map: createPavingTexture(), roughness: 0.92 });
    const asphalt = createCurbGroundMaterial("asphalt");
    const stone = createStoneWallTextures();
    const masonry = new THREE.MeshStandardMaterial({ ...stone, roughness: 0.95 });
    const { track } = this;
    const outsideTunnel = this.tunnel ? { sStart: this.tunnel.sEnd, sEnd: this.tunnel.sStart } : { sStart: 0, sEnd: track.length };
    const length = rangeLength(track, outsideTunnel);
    const chunks = Math.ceil(length / CHUNK_M);
    for (let i = 0; i < chunks; i++) {
      for (const side of SIDES) {
        const range = { sStart: outsideTunnel.sStart + (i / chunks) * length, sEnd: 0, side };
        // sweep() takes ranges that wrap at most once, from a start inside the lap.
        range.sStart %= track.length;
        range.sEnd = range.sStart + length / chunks;
        const add = (profile: Profile, material: THREE.Material, name: string, vTile: number, flat: boolean): void => {
          const mesh = sweepMesh(track, [range], profile, material, { step: 1, vTile });
          mesh.name = name;
          group.add(flat ? markGround(mesh) : mesh);
        };
        // Run-off between a curb and the barrier (nothing, where the barrier stands at the road's edge).
        add(
          (sample) => {
            const half = side === "left" ? sample.widthLeft : sample.widthRight;
            const out = half - track.barrierAt(sample, side);
            return [[{ out, up: -0.005, u: 0 }, { out: SIDEWALK_START_M, up: 0, u: (SIDEWALK_START_M - out) / GROUND_TILE_M }]];
          },
          asphalt,
          "apron",
          GROUND_TILE_M,
          true,
        );
        add(
          (sample) => {
            const width = this.terraceAt(sample.s, side);
            const u = (out: number): number => out / PAVING_TILE_M;
            return [
              [{ out: SIDEWALK_START_M, up: -0.05, u: 0 }, { out: SIDEWALK_START_M, up: SIDEWALK_M, u: 0.05 }],
              [{ out: SIDEWALK_START_M, up: SIDEWALK_M, u: u(SIDEWALK_START_M) }, { out: width + 0.05, up: SIDEWALK_M, u: u(width) }],
            ];
          },
          paving,
          "paving",
          PAVING_TILE_M,
          true,
        );
        add((sample) => this.wallProfile(sample.s, side), masonry, "terraceWalls", WALL_TILE_M, false);
      }
    }
    return group;
  }

  /** From below the ground outside to above the higher side, wherever that is. */
  private wallProfile(s: number, side: Side): ReturnType<Profile> {
    const sample = this.track.sampleAt(s);
    const width = this.terraceAt(s, side);
    const outside = [2.5, 4.5].map((d) => {
      const at = besideTrack(this.track, sample, side, width + d, 0);
      return this.heightAt(at.x, at.z) - sample.position.y;
    });
    const quay = this.isCoast(s, side) && sample.position.y - this.seaLevel < 4;
    const parapet = quay ? QUAY_EDGE_M : PARAPET_M;
    const top = Math.min(HIGHEST_WALL_M, Math.max(parapet, Math.max(...outside) + 0.6));
    const bottom = Math.min(-0.3, Math.min(...outside) - 1.5);
    const u = (up: number): number => up / WALL_TILE_M;
    return [
      [{ out: width, up: 0, u: 0 }, { out: width + 0.04, up: top, u: u(top) }],
      [{ out: width + 0.04, up: top, u: 0.02 }, { out: width + 0.5, up: top, u: 0.1 }],
      [{ out: width + 0.5, up: top, u: u(top) }, { out: width + 0.5, up: bottom, u: u(bottom) }],
    ];
  }

  private buildSea(): THREE.Mesh {
    const size = 9000;
    const tile = 26;
    const normalMap = createWaterNormalTexture();
    normalMap.repeat.set(size / tile, size / tile);
    const water = new THREE.Mesh(
      new THREE.PlaneGeometry(size, size).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({
        color: 0x0d5a78,
        roughness: 0.16,
        envMapIntensity: 0.6, // the sky is reflected at grazing angles only; waves show the blue in between
        normalMap,
        normalScale: new THREE.Vector2(0.2, 0.2),
      }),
    );
    const { coast } = this.street;
    const middle = this.track.sampleAt((coast.sStart + coast.sEnd) / 2).position;
    water.position.set(middle.x, this.seaLevel, middle.z);
    water.name = "sea";
    water.renderOrder = DRAW_LATER.sea;
    // The waves drift slowly toward the shore.
    water.onBeforeRender = () => {
      const t = performance.now() / 1000;
      normalMap.offset.set((t * 0.35) / tile, (t * 0.22) / tile);
    };
    return markGround(water);
  }
}
