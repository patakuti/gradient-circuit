/**
 * Shared machinery for land around a course: finding the roads near a point,
 * and turning a height function into a mesh that gets finer toward the road.
 *
 * Design ref: 02_design.md sections 6.7.5 / 6.7.6.
 */

import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { Side } from "../course/facilities";
import { trackBounds } from "./environment";
import type { TrackLine } from "./placement";

const SEGMENT_M = 10; // the track, as straight pieces
const BLOCK_M = 96;
const SKIRT_M = 6;

/** A straight piece of road. */
export interface RoadSegment {
  s: number;
  x: number;
  y: number;
  z: number;
  dx: number; // to the next segment's start
  dy: number;
  dz: number;
  lengthSq: number;
  /** [m] level ground from the centerline, on each side. */
  flatLeft: number;
  flatRight: number;
  /** Squared distance from the start beyond which this piece can't matter. */
  farSq: number;
}

/** Finds the pieces of road around a point. */
export class RoadIndex {
  readonly segments: RoadSegment[] = [];
  private readonly nearby = new Map<number, RoadSegment[]>();

  constructor(
    track: TrackLine,
    /** [m] beyond the level ground; roads farther away are ignored. */
    readonly reach: number,
    flatAt: (s: number, side: Side) => number,
    segmentLength = SEGMENT_M,
  ) {
    const count = Math.round(track.length / segmentLength);
    // The barriers swing in and out within a piece.
    const widest = (s: number, side: Side): number => Math.max(...[0, 0.5, 1].map((t) => flatAt((s + (t * track.length) / count) % track.length, side)));
    for (let i = 0; i < count; i++) {
      const s = (i / count) * track.length;
      const a = track.sampleAt(s).position;
      const b = track.sampleAt(((i + 1) / count) * track.length).position;
      const [dx, dy, dz] = [b.x - a.x, b.y - a.y, b.z - a.z];
      this.segments.push({
        ...{ s, x: a.x, y: a.y, z: a.z, dx, dy, dz },
        lengthSq: dx * dx + dz * dz,
        flatLeft: widest(s, "left"),
        flatRight: widest(s, "right"),
        farSq: 0,
      });
      const segment = this.segments[i];
      segment.farSq = (reach + Math.max(segment.flatLeft, segment.flatRight) + Math.sqrt(segment.lengthSq)) ** 2;
    }
    for (const segment of this.segments) {
      const around = reach + BLOCK_M;
      for (let bx = Math.floor((segment.x - around) / BLOCK_M); bx <= (segment.x + around) / BLOCK_M; bx++) {
        for (let bz = Math.floor((segment.z - around) / BLOCK_M); bz <= (segment.z + around) / BLOCK_M; bz++) {
          const key = blockKey(bx, bz);
          const list = this.nearby.get(key);
          if (list) list.push(segment);
          else this.nearby.set(key, [segment]);
        }
      }
    }
  }

  /** Calls back with every road near (x, z) and how far the point is outside that road's level ground. */
  visit(x: number, z: number, visit: (beyond: number, roadY: number, segment: RoadSegment, side: Side) => void): void {
    const list = this.nearby.get(blockKey(Math.floor(x / BLOCK_M), Math.floor(z / BLOCK_M)));
    if (!list) return;
    for (const segment of list) {
      const px = x - segment.x;
      const pz = z - segment.z;
      if (px * px + pz * pz > segment.farSq) continue;
      const t = Math.max(0, Math.min(1, (px * segment.dx + pz * segment.dz) / segment.lengthSq));
      const distance = Math.hypot(px - t * segment.dx, pz - t * segment.dz);
      // sim/track.ts: normal = up x tangent, positive to the left.
      const left = px * segment.dz - pz * segment.dx > 0;
      const beyond = distance - (left ? segment.flatLeft : segment.flatRight);
      if (beyond < this.reach) visit(beyond, segment.y + t * segment.dy, segment, left ? "left" : "right");
    }
  }

  /** How far (x, z) is outside the level ground beside the road; negative on it. Large where no road is near. */
  clearance(x: number, z: number): number {
    let best = this.reach;
    this.visit(x, z, (beyond) => (best = Math.min(best, beyond)));
    return best;
  }
}

export interface HeightFieldOptions {
  extent: number; // [m] past the course
  /** [m] how far each block's rim is folded down, to hide gaps next to coarser blocks. */
  skirt?: number;
  /** Grid cells [m] next to the road, a little away from it, and everywhere else. Must divide the 96 m blocks. */
  cells: [number, number, number];
  heightAt: (x: number, z: number) => number;
  /** The `groundCover` attribute, for the ground shaders. */
  coverAt: (x: number, z: number, normalY: number) => [number, number, number];
}

/** One geometry per block near the road, and one for everything farther out. */
export function buildHeightField(track: TrackLine, roads: RoadIndex, options: HeightFieldOptions): THREE.BufferGeometry[] {
  const { extent, cells } = options;
  const bounds = trackBounds(track);
  const blocks: THREE.BufferGeometry[] = [];
  const far: THREE.BufferGeometry[] = [];
  const x0 = Math.floor((bounds.minX - extent) / BLOCK_M);
  const x1 = Math.ceil((bounds.maxX + extent) / BLOCK_M);
  const z0 = Math.floor((bounds.minZ - extent) / BLOCK_M);
  const z1 = Math.ceil((bounds.maxZ + extent) / BLOCK_M);
  for (let bx = x0; bx < x1; bx++) {
    for (let bz = z0; bz < z1; bz++) {
      // The block's half diagonal: any road inside it, or just beside it, makes it fine.
      const clearance = roads.clearance((bx + 0.5) * BLOCK_M, (bz + 0.5) * BLOCK_M) - BLOCK_M * 0.71;
      if (clearance < 15) blocks.push(buildBlock(bx, bz, cells[0], options));
      else if (clearance < roads.reach - BLOCK_M * 0.72) blocks.push(buildBlock(bx, bz, cells[1], options));
      else far.push(buildBlock(bx, bz, cells[2], options));
    }
  }
  return [...blocks, mergeGeometries(far)];
}

function buildBlock(bx: number, bz: number, cell: number, { heightAt, coverAt, skirt = SKIRT_M }: HeightFieldOptions): THREE.BufferGeometry {
  const n = BLOCK_M / cell;
  const side = n + 3; // one extra ring: neighbors for the normals, then folded down as a skirt
  const heights = new Float32Array(side * side);
  for (let row = 0; row < side; row++) {
    for (let col = 0; col < side; col++) {
      heights[row * side + col] = heightAt(bx * BLOCK_M + (col - 1) * cell, bz * BLOCK_M + (row - 1) * cell);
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
      const y = heights[inner] - (inner === i ? 0 : skirt);
      positions.set([x, y, z], i * 3);
      normal
        .set(heights[inner - 1] - heights[inner + 1], 2 * cell, heights[inner - side] - heights[inner + side])
        .normalize();
      normal.toArray(normals, i * 3);
      cover.set(coverAt(x, z, normal.y), i * 3);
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

function blockKey(bx: number, bz: number): number {
  return (bx + 5000) * 10000 + (bz + 5000);
}
