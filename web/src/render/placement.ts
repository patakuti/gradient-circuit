/**
 * Building blocks for putting things beside the track.
 *
 * Design ref: 02_design.md section 6.7.5. Everything here is measured from
 * the barrier line (sim/surface.ts), the one place the visible edge and the
 * physical one share.
 */

import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { CourseFeature, CourseKind } from "../course/catalog";
import type { Side, SideRange } from "../course/facilities";
import { barrierOffsetAt } from "../sim/surface";
import type { Track, TrackSample } from "../sim/track";
import type { Vec3 } from "../sim/vec";

/** What geometry along the course needs to know about it. */
export type TrackLine = Pick<Track, "length" | "count" | "ds" | "sampleAt" | "positionAt">;

/** The course together with where its barriers stand. */
export class Roadside implements TrackLine {
  readonly length: number;
  readonly count: number;
  readonly ds: number;
  private readonly curbs: CourseFeature[];

  constructor(
    private readonly track: Track,
    private readonly kind: CourseKind,
    features: CourseFeature[] = [],
  ) {
    ({ length: this.length, count: this.count, ds: this.ds } = track);
    this.curbs = features.filter((feature) => feature.type === "curb");
  }

  sampleAt(s: number): TrackSample {
    return this.track.sampleAt(s);
  }

  positionAt(s: number, lateralOffset: number): Vec3 {
    return this.track.positionAt(s, lateralOffset);
  }

  /** [m] from the centerline to the barrier's face. */
  barrierAt(sample: TrackSample, side: Side): number {
    return barrierOffsetAt(this.kind, sample, side, this.curbs);
  }
}

export function sideSign(side: Side): 1 | -1 {
  return side === "left" ? 1 : -1;
}

/** Length of a range that may wrap past the start line. */
export function rangeLength(track: { length: number }, range: { sStart: number; sEnd: number }): number {
  return range.sEnd >= range.sStart ? range.sEnd - range.sStart : range.sEnd + track.length - range.sStart;
}

export function inRange(s: number, range: { sStart: number; sEnd: number }): boolean {
  return range.sStart <= range.sEnd ? s >= range.sStart && s < range.sEnd : s >= range.sStart || s < range.sEnd;
}

/** The parts of the lap on `side` that none of `ranges` cover. */
export function uncovered(track: { length: number }, side: Side, ranges: SideRange[]): SideRange[] {
  const mine = ranges.filter((r) => r.side === side).sort((a, b) => a.sStart - b.sStart);
  if (mine.length === 0) return [{ sStart: 0, sEnd: track.length, side }];
  return mine
    .map((r, i) => ({ sStart: r.sEnd, sEnd: mine[(i + 1) % mine.length].sStart, side }))
    .filter((r) => rangeLength(track, r) > 1 && rangeLength(track, r) < track.length - 1);
}

/** World position `out` meters outside the barrier line and `up` meters above the road. */
export function besideTrack(road: Roadside, sample: TrackSample, side: Side, out: number, up: number): THREE.Vector3 {
  const d = (road.barrierAt(sample, side) + out) * sideSign(side);
  return new THREE.Vector3(
    sample.position.x + sample.normal.x * d,
    sample.position.y + up,
    sample.position.z + sample.normal.z * d,
  );
}

/**
 * A right-handed frame beside the track: +Y up, +Z away from the track. Seen
 * from the track, +X points to the left.
 */
export function frameAt(road: Roadside, s: number, side: Side, out: number, up = 0): THREE.Matrix4 {
  const sample = road.sampleAt(s);
  const z = new THREE.Vector3(sample.normal.x, 0, sample.normal.z).normalize().multiplyScalar(sideSign(side));
  const y = new THREE.Vector3(0, 1, 0);
  const x = new THREE.Vector3().crossVectors(y, z);
  return new THREE.Matrix4().makeBasis(x, y, z).setPosition(besideTrack(road, sample, side, out, up));
}

/** A corner of a swept cross-section: meters outside the barrier line, meters above the road, texture u. */
export interface ProfilePoint {
  out: number;
  up: number;
  u: number;
}

/** Faces of a cross-section, each from one point to the next. May vary along the course. */
export type Profile = (sample: TrackSample, fromStart: number, toEnd: number) => [ProfilePoint, ProfilePoint][];

export interface SweepOptions {
  step?: number;
  vTile?: number;
  /** Brightness along the course, baked into vertex colors (the material needs `vertexColors`). */
  lightAt?: (s: number) => number;
}

/**
 * Extrudes a cross-section along the track. Faces keep hard edges between
 * them. Texture v counts `vTile` meters per repeat.
 */
export function sweep(
  road: Roadside,
  range: SideRange,
  profile: Profile,
  { step = 2, vTile = 1, lightAt }: SweepOptions = {},
): THREE.BufferGeometry {
  const length = rangeLength(road, range);
  const rows = Math.max(1, Math.round(length / step)) + 1;
  const positions: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  let perRow = 0;
  for (let row = 0; row < rows; row++) {
    const along = (row / (rows - 1)) * length;
    const sample = road.sampleAt(range.sStart + along);
    const faces = profile(sample, along, length - along);
    perRow = faces.length * 2;
    const light = lightAt?.(sample.s) ?? 1;
    for (const face of faces) {
      for (const point of face) {
        besideTrack(road, sample, range.side, point.out, point.up).toArray(positions, positions.length);
        uvs.push(point.u, along / vTile);
        colors.push(light, light, light);
      }
    }
    if (row === 0) continue;
    for (let i = 0; i < perRow; i += 2) {
      const b = row * perRow + i;
      const a = b - perRow;
      indices.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  if (lightAt) geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

/** Sweeps several ranges into one mesh. The cross-section is a surface, not a solid, so it shows from both sides. */
export function sweepMesh(
  road: Roadside,
  ranges: SideRange[],
  profile: Profile,
  material: THREE.Material,
  options?: SweepOptions,
): THREE.Mesh {
  material.side = THREE.DoubleSide;
  return new THREE.Mesh(mergeGeometries(ranges.map((range) => sweep(road, range, profile, options))), material);
}

/** Collects plain colored solids into a single mesh. */
export class PartList {
  private readonly parts: THREE.BufferGeometry[] = [];

  add(geometry: THREE.BufferGeometry, color: THREE.ColorRepresentation, matrix: THREE.Matrix4): void {
    const part = geometry.index ? geometry.toNonIndexed() : geometry.clone();
    part.deleteAttribute("uv");
    part.applyMatrix4(matrix);
    const c = new THREE.Color(color);
    const colors = new Float32Array(part.getAttribute("position").count * 3);
    for (let i = 0; i < colors.length; i += 3) c.toArray(colors, i);
    part.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    this.parts.push(part);
  }

  /** A box of `size` centered at `at`, both in `frame`'s axes. */
  box(frame: THREE.Matrix4, at: [number, number, number], size: [number, number, number], color: THREE.ColorRepresentation): void {
    this.add(new THREE.BoxGeometry(...size), color, frame.clone().multiply(new THREE.Matrix4().makeTranslation(...at)));
  }

  /** A round or square bar between two points in `frame`'s axes. */
  bar(
    frame: THREE.Matrix4,
    from: [number, number, number],
    to: [number, number, number],
    thickness: number,
    color: THREE.ColorRepresentation,
    segments = 5,
  ): void {
    const a = new THREE.Vector3(...from);
    const b = new THREE.Vector3(...to);
    const direction = b.clone().sub(a);
    const length = direction.length();
    const turn = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize());
    const place = new THREE.Matrix4().compose(a.add(b).multiplyScalar(0.5), turn, new THREE.Vector3(1, 1, 1));
    this.add(
      new THREE.CylinderGeometry(thickness / 2, thickness / 2, length, segments, 1, true),
      color,
      frame.clone().multiply(place),
    );
  }

  build(name: string, { roughness = 0.75, metalness = 0 } = {}): THREE.Mesh {
    const mesh = new THREE.Mesh(
      mergeGeometries(this.parts),
      new THREE.MeshStandardMaterial({ vertexColors: true, roughness, metalness }),
    );
    mesh.name = name;
    return mesh;
  }
}

/** Smooth, repeatable 2D noise in [0, 1]. */
export function valueNoise(x: number, z: number): number {
  const hash = (ix: number, iz: number): number => {
    let h = Math.imul(ix, 374761393) + Math.imul(iz, 668265263);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  };
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
  const near = hash(ix, iz) * (1 - sx) + hash(ix + 1, iz) * sx;
  const far = hash(ix, iz + 1) * (1 - sx) + hash(ix + 1, iz + 1) * sx;
  return near * (1 - sz) + far * sz;
}
