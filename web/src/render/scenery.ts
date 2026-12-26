/**
 * Course-external scenery: dispatches to the course-specific builder
 * (design 6.12) and hosts the shared helpers both of them use to lay
 * geometry along the track.
 */

import * as THREE from "three";
import type { Track, TrackSample } from "../sim/track";
import type { Vec3 } from "../sim/vec";
import type { CourseOption } from "../course/catalog";
import { Roadside, type TrackLine } from "./placement";
import { buildCityScenery } from "./cityScenery";
import { buildCircuitScenery } from "./circuitScenery";

/**
 * Builds a ribbon/strip of triangles between two rails that both follow the
 * track: `bottomAt`/`topAt` compute each rail's absolute position from a
 * track sample (e.g. road edge vs. road edge + height for a wall, or two
 * lateral offsets at the same height for a flat strip like a curb or water
 * plane). Omitting `range` closes the strip into a full loop (e.g.
 * a curb); passing `{ sStart, sEnd }` builds an open
 * segment covering only that part of the course (e.g. one
 * corner's curb). `vTile` sets the texture-`v` repeat period along the strip's
 * length, matching render/textures.ts's `v = s / 10` convention.
 */
export function buildStrip(
  track: TrackLine,
  bottomAt: (sample: TrackSample) => Vec3,
  topAt: (sample: TrackSample) => Vec3,
  range?: { sStart: number; sEnd: number },
  vTile = 10,
): THREE.BufferGeometry {
  const ds = track.ds;
  const closed = range === undefined;
  const sStart = range?.sStart ?? 0;
  const sEnd = range?.sEnd ?? track.length;
  // A closed strip repeats its first row at the end, so `v` keeps counting up
  // there instead of squeezing the whole lap's texture into the last segment.
  const n = closed ? track.count + 1 : Math.max(2, Math.round((sEnd - sStart) / ds) + 1);
  // ... and the tile is stretched to fit a whole number of times around the lap.
  const tile = closed ? track.length / Math.max(1, Math.round(track.length / vTile)) : vTile;

  const positions = new Float32Array(n * 2 * 3);
  const uvs = new Float32Array(n * 2 * 2);

  for (let i = 0; i < n; i++) {
    const s = sStart + i * ds;
    const sample = track.sampleAt(s);
    const bottom = bottomAt(sample);
    const top = topAt(sample);

    const bi = i * 2;
    const ti = i * 2 + 1;
    positions[bi * 3] = bottom.x;
    positions[bi * 3 + 1] = bottom.y;
    positions[bi * 3 + 2] = bottom.z;
    positions[ti * 3] = top.x;
    positions[ti * 3 + 1] = top.y;
    positions[ti * 3 + 2] = top.z;

    const v = s / tile;
    uvs[bi * 2] = 0;
    uvs[bi * 2 + 1] = v;
    uvs[ti * 2] = 1;
    uvs[ti * 2 + 1] = v;
  }

  const indices: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const j = i + 1;
    const b0 = i * 2, t0 = i * 2 + 1, b1 = j * 2, t1 = j * 2 + 1;
    indices.push(b0, t0, b1);
    indices.push(t0, t1, b1);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  if (closed) weldLoopNormals(geometry);
  return geometry;
}

/** Gives a closed two-vertices-per-row strip's first and last rows (same place) one shared normal, hiding the joint. */
export function weldLoopNormals(geometry: THREE.BufferGeometry): void {
  const normal = geometry.getAttribute("normal");
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  for (const first of [0, 1]) {
    const last = normal.count - 2 + first;
    a.fromBufferAttribute(normal, first).add(b.fromBufferAttribute(normal, last)).normalize();
    normal.setXYZ(first, a.x, a.y, a.z);
    normal.setXYZ(last, a.x, a.y, a.z);
  }
}

/**
 * Deterministic PRNG (mulberry32) so scenery placement (building heights,
 * tree spacing, ...) looks the same across reloads instead of reshuffling.
 */
export function createRng(seed: number): () => number {
  let a = seed;
  return function (): number {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Makes a subtree cast and receive shadows (design 6.7.3). Flat ground that
 * lies on the terrain has nothing to cast onto and would only shadow itself
 * in stripes: tag it with `markGround()` so it just receives. Thin see-through
 * things (wire mesh, distant trees) opt out with `userData.noShadow`.
 */
export function enableShadows(root: THREE.Object3D): void {
  root.traverse((object) => {
    object.castShadow = object.userData.ground !== true && object.userData.noShadow !== true;
    object.receiveShadow = true;
  });
}

export function markGround<T extends THREE.Object3D>(object: T): T {
  object.userData.ground = true;
  return object;
}

/**
 * Order for opaque things that are mostly hidden behind others: drawn after
 * those, their hidden pixels cost nothing. three.js can't work this out
 * itself, since scenery meshes are all positioned at the origin.
 */
export const DRAW_LATER = { distantBuildings: 1, land: 2, sea: 3 } as const;

/**
 * Thins out trees and grass (design 6.7.5): draws only this fraction of every
 * mesh that says how much there is in `userData.fullCount` (instances, or
 * vertices in groups of 12).
 */
export function setFoliageDensity(scenery: THREE.Object3D, fraction: number): void {
  scenery.traverse((object) => {
    const full = object.userData.fullCount as number | undefined;
    if (full === undefined) return;
    if (object instanceof THREE.InstancedMesh) object.count = Math.ceil(full * fraction);
    else if (object instanceof THREE.Mesh) object.geometry.setDrawRange(0, Math.ceil((full * fraction) / 12) * 12);
  });
}

export function buildScenery(
  renderer: THREE.WebGLRenderer,
  track: Track,
  course: CourseOption,
): THREE.Group {
  const group = new THREE.Group();
  group.name = "scenery";
  const roadside = new Roadside(track, course.kind, course.features);
  const build = course.kind === "street" ? buildCityScenery : buildCircuitScenery;
  group.add(build(renderer, roadside, course));
  enableShadows(group);
  return group;
}
