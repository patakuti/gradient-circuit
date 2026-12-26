/**
 * What lines a permanent circuit: guardrails, tire barriers, concrete walls,
 * catch fences, signboards, braking markers and marshal posts.
 *
 * Design ref: 02_design.md section 6.7.5. Whichever kind of barrier it is,
 * its face stands exactly on sim/surface.ts's barrierOffsetAt(), where the
 * car stops.
 */

import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { CircuitFacilities, Side, SideRange } from "../course/facilities";
import {
  BRAND_COUNT,
  brandUv,
  createBrandTexture,
  createConcreteTexture,
  createFenceTexture,
  createGuardrailTextures,
  createMarkerTexture,
  createTireWallTextures,
} from "./circuitTextures";
import { frameAt, inRange, PartList, rangeLength, sweepMesh, uncovered, type Profile, type Roadside, type SweepOptions } from "./placement";
import { createRng } from "./scenery";

const SIDES = ["left", "right"] as const;

// Guardrail: three beams on posts.
const BEAM_BOTTOMS_M = [0.12, 0.45, 0.78];
const BEAM_HEIGHT_M = 0.31;
const BEAM_LENGTH_M = 4;
const POST_SPACING_M = 4;

const TIRE_DEPTH_M = 1.2;
const TIRE_HEIGHT_M = 1.02;
const TIRE_TILE_M = 8 * 0.62; // eight stacks
const TIRE_EASE_M = 6; // the rail swings out behind the tires over this length

const WALL_HEIGHT_M = 1.1;
const WALL_THICKNESS_M = 0.35;

const FENCE_BEHIND_M = 0.55; // behind the rail
const FENCE_TOP_M = 4;
const FENCE_POST_SPACING_M = 5;

const BOARD_SIZE_M = [4.8, 1.2] as const;
const BOARD_SPACING_M = 5;
const BOARD_BOTTOM_M = 1.12;
const BOARDS_PER_BRAND = 5;

const MARKERS_M = [150, 100, 50];
const MARSHAL_POST_SPACING_M = 390;

/** How far the guardrail sits outside the barrier line: behind the tires (or whatever faces it), where there are any. */
export function railOffsetAt(track: Roadside, faced: SideRange[], side: Side, s: number, depth = TIRE_DEPTH_M): number {
  let ease = 0;
  for (const range of faced) {
    if (range.side !== side) continue;
    const into = rangeLength(track, { sStart: range.sStart, sEnd: s }); // wraps to almost a lap just before the start
    const length = rangeLength(track, range);
    const outside = into <= length ? 0 : Math.min(into - length, track.length - into);
    ease = Math.max(ease, 1 - THREE.MathUtils.smoothstep(outside, 0, TIRE_EASE_M));
  }
  return ease * (depth + 0.1);
}

export function instanced(
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  matrices: THREE.Matrix4[],
  name: string,
): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geometry, material, matrices.length);
  matrices.forEach((matrix, i) => mesh.setMatrixAt(i, matrix));
  mesh.name = name;
  return mesh;
}

/** Evenly spaced positions along a range, both ends included. */
export function along(track: Roadside, range: SideRange, spacing: number): number[] {
  const length = rangeLength(track, range);
  const n = Math.max(1, Math.round(length / spacing));
  return Array.from({ length: n + 1 }, (_, i) => range.sStart + (i / n) * length);
}

export function buildTrackside(
  track: Roadside,
  facilities: CircuitFacilities,
  /** Bridge edges: walled in concrete, with nothing standing behind. */
  bridges: SideRange[],
  /** Under the bridge there is no room behind the barrier. */
  under: { sStart: number; sEnd: number } | null,
): THREE.Group {
  const group = new THREE.Group();
  group.name = "trackside";
  const { pit, tireBarriers, grandstands } = facilities;
  const pitWall: SideRange = { sStart: pit.laneStart, sEnd: pit.laneEnd, side: pit.side };
  const walls = [pitWall, ...bridges];
  const railOffset = (side: Side, s: number): number => railOffsetAt(track, tireBarriers, side, s);
  const clearOfBridge = (s: number, side: Side): boolean =>
    !bridges.some((b) => b.side === side && inRange(s, b)) && !(under && inRange(s, { sStart: under.sStart - 4, sEnd: under.sEnd + 4 }));

  group.add(buildGuardrails(track, SIDES.flatMap((side) => uncovered(track, side, walls)), railOffset));
  group.add(buildTireBarriers(track, tireBarriers));
  group.add(buildConcreteWalls(track, walls));

  // Fences where people sit, stand or work, and around the outside of corners.
  const fenced = mergeRanges(track, [
    ...grandstands.map((r) => ({ ...r, sStart: r.sStart - 15, sEnd: r.sEnd + 15 })),
    ...tireBarriers.map((r) => ({ side: r.side, sStart: r.sStart - 5, sEnd: r.sEnd + 5 })),
  ]);
  group.add(buildFences(track, fenced, (side, s) => railOffset(side, s) + FENCE_BEHIND_M));
  group.add(
    buildSignboards(
      track,
      [...grandstands, ...facilities.signboards],
      (side, s) => railOffset(side, s) + FENCE_BEHIND_M - 0.2,
      clearOfBridge,
    ),
  );
  group.add(buildBrakingMarkers(track, facilities.brakingPoints, railOffset, clearOfBridge));
  group.add(buildMarshalPosts(track, walls, railOffset, clearOfBridge));
  return group;
}

/** Joins overlapping ranges on the same side, so nothing is built twice. */
export function mergeRanges(track: Roadside, ranges: SideRange[]): SideRange[] {
  const result: SideRange[] = [];
  for (const side of SIDES) {
    const step = 5;
    const n = Math.floor(track.length / step);
    const covered = Array.from({ length: n }, (_, i) =>
      ranges.some((r) => r.side === side && inRange(i * step, { sStart: (r.sStart + track.length) % track.length, sEnd: r.sEnd % track.length })),
    );
    for (let i = 0; i < n; i++) {
      if (!covered[i] || covered[(i - 1 + n) % n]) continue;
      let end = i;
      while (covered[(end + 1) % n]) end++;
      result.push({ sStart: i * step, sEnd: ((end + 1) * step) % track.length, side });
    }
  }
  return result;
}

export function buildGuardrails(
  track: Roadside,
  ranges: SideRange[],
  railOffset: (side: Side, s: number) => number,
  { step = 2, lightAt }: Pick<SweepOptions, "step" | "lightAt"> = {},
): THREE.Group {
  const group = new THREE.Group();
  group.name = "guardrails";
  const { map, normalMap } = createGuardrailTextures();
  const beams = new THREE.MeshStandardMaterial({
    ...{ map, normalMap },
    normalScale: new THREE.Vector2(0.8, 0.8),
    metalness: 0.55,
    roughness: 0.5,
    vertexColors: lightAt !== undefined,
  });
  for (const range of ranges) {
    const profile: Profile = (sample) => {
      const out = railOffset(range.side, sample.s);
      return BEAM_BOTTOMS_M.map((bottom) => [
        { out, up: bottom, u: 0 },
        { out, up: bottom + BEAM_HEIGHT_M, u: 1 },
      ]);
    };
    group.add(sweepMesh(track, [range], profile, beams, { step, vTile: BEAM_LENGTH_M, lightAt }));
  }
  const at = ranges.flatMap((range) => along(track, range, POST_SPACING_M).map((s) => ({ s, side: range.side })));
  const posts = instanced(
    new THREE.BoxGeometry(0.1, 1.45, 0.14),
    new THREE.MeshStandardMaterial({ color: 0x8b8f91, metalness: 0.5, roughness: 0.55 }),
    at.map(({ s, side }) => frameAt(track, s, side, railOffset(side, s) + 0.1, 0.35)),
    "guardrailPosts",
  );
  if (lightAt) at.forEach(({ s }, i) => posts.setColorAt(i, new THREE.Color().setScalar(lightAt(s))));
  group.add(posts);
  return group;
}

function buildTireBarriers(track: Roadside, ranges: SideRange[]): THREE.Mesh {
  const { map, normalMap } = createTireWallTextures();
  const material = new THREE.MeshStandardMaterial({ map, normalMap, roughness: 0.9 });
  const front = { up: -0.05, u: 0 };
  const mesh = sweepMesh(
    track,
    ranges,
    (_sample, fromStart, toEnd) => {
      // Close the ends by pinching the last row onto the front.
      const depth = Math.min(fromStart, toEnd) < 0.01 ? 0.02 : TIRE_DEPTH_M;
      return [
        [{ out: 0, ...front }, { out: 0, up: TIRE_HEIGHT_M, u: 0.499 }],
        [{ out: 0, up: TIRE_HEIGHT_M, u: 0.501 }, { out: depth, up: TIRE_HEIGHT_M, u: 1 }],
        [{ out: depth, up: TIRE_HEIGHT_M, u: 0.499 }, { out: depth, ...front }],
      ];
    },
    material,
    { step: 1.24, vTile: TIRE_TILE_M },
  );
  mesh.name = "tireBarriers";
  return mesh;
}

function buildConcreteWalls(track: Roadside, ranges: SideRange[]): THREE.Mesh {
  const material = new THREE.MeshStandardMaterial({ map: createConcreteTexture(), roughness: 0.9 });
  const tile = 6;
  const mesh = sweepMesh(
    track,
    ranges,
    () => [
      [{ out: 0, up: -0.05, u: 0 }, { out: 0.04, up: WALL_HEIGHT_M, u: WALL_HEIGHT_M / tile }],
      [{ out: 0.04, up: WALL_HEIGHT_M, u: 0.3 }, { out: WALL_THICKNESS_M, up: WALL_HEIGHT_M, u: 0.36 }],
      [{ out: WALL_THICKNESS_M, up: WALL_HEIGHT_M, u: 0 }, { out: WALL_THICKNESS_M + 0.1, up: -0.05, u: 0.2 }],
    ],
    material,
    { vTile: tile },
  );
  mesh.name = "concreteWalls";
  return mesh;
}

export function buildFences(track: Roadside, ranges: SideRange[], offset: (side: Side, s: number) => number): THREE.Group {
  const group = new THREE.Group();
  group.name = "catchFences";
  const wire = new THREE.MeshStandardMaterial({
    map: createFenceTexture(),
    transparent: true,
    depthWrite: false,
    opacity: 0.7,
    forceSinglePass: true, // a flat sheet: its two sides never show at once
    roughness: 0.6,
  });
  const steel = 0x84898c;
  for (const range of ranges) {
    const posts = new PartList();
    const profile: Profile = (sample) => {
      const out = offset(range.side, sample.s);
      return [
        [{ out, up: 0.1, u: 0 }, { out, up: FENCE_TOP_M - 0.7, u: (FENCE_TOP_M - 0.8) * 2 }],
        [{ out, up: FENCE_TOP_M - 0.7, u: 0 }, { out: out - 0.45, up: FENCE_TOP_M, u: 1.6 }],
      ];
    };
    const mesh = sweepMesh(track, [range], profile, wire, { vTile: 0.5 });
    mesh.userData.noShadow = true;
    group.add(mesh);
    const at = along(track, range, FENCE_POST_SPACING_M);
    for (const s of at) {
      const frame = frameAt(track, s, range.side, offset(range.side, s) + 0.06);
      posts.bar(frame, [0, -0.6, 0], [0, FENCE_TOP_M - 0.7, 0], 0.11, steel);
      posts.bar(frame, [0, FENCE_TOP_M - 0.7, 0], [0, FENCE_TOP_M, -0.47], 0.08, steel, 4);
    }
    // Cables tying the posts together.
    for (let i = 1; i < at.length; i++) {
      const [a, b] = [at[i - 1], at[i]].map((s) => frameAt(track, s, range.side, offset(range.side, s)));
      for (const up of [1.6, 2.5, 3.3]) {
        const from = new THREE.Vector3(0, up, 0).applyMatrix4(a);
        const to = new THREE.Vector3(0, up, 0).applyMatrix4(b);
        posts.bar(new THREE.Matrix4(), [from.x, from.y, from.z], [to.x, to.y, to.z], 0.025, 0xa3a7a9, 3);
      }
    }
    group.add(posts.build("fencePosts", { roughness: 0.5, metalness: 0.4 }));
  }
  return group;
}

/** A flat panel facing the track, its texture cut out of a larger sheet. */
function panel(width: number, height: number, [u0, v0, u1, v1]: [number, number, number, number]): THREE.BufferGeometry {
  const geometry = new THREE.PlaneGeometry(width, height);
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute([u0, v1, u1, v1, u0, v0, u1, v0], 2));
  return geometry.rotateY(Math.PI); // PlaneGeometry faces +Z, the track is toward -Z
}

export function buildSignboards(
  track: Roadside,
  ranges: SideRange[],
  offset: (side: Side, s: number) => number,
  allowed: (s: number, side: Side) => boolean,
): THREE.Group {
  const group = new THREE.Group();
  group.name = "signboards";
  const rng = createRng(11);
  const panels: THREE.BufferGeometry[] = [];
  const backs = new PartList();
  const [width, height] = BOARD_SIZE_M;
  for (const range of ranges) {
    let brand = 0;
    along(track, range, BOARD_SPACING_M).slice(0, -1).forEach((start, i) => {
      if (i % BOARDS_PER_BRAND === 0) brand = Math.floor(rng() * BRAND_COUNT);
      const s = (start + BOARD_SPACING_M / 2 + track.length) % track.length;
      if (!allowed(s, range.side)) return;
      const frame = frameAt(track, s, range.side, offset(range.side, s), BOARD_BOTTOM_M + height / 2);
      // Follow the slope of the road.
      const slope = Math.atan(track.sampleAt(s).grade) * (range.side === "left" ? -1 : 1);
      frame.multiply(new THREE.Matrix4().makeRotationZ(slope));
      panels.push(panel(width, height, brandUv(brand)).applyMatrix4(frame));
      backs.box(frame, [0, 0, 0.04], [width, height, 0.05], 0x6d7174);
      for (const x of [-width * 0.35, width * 0.35]) backs.box(frame, [x, -0.7, 0.1], [0.08, 2.4, 0.08], 0x6d7174);
    });
  }
  const boards = new THREE.Mesh(
    mergeGeometries(panels),
    new THREE.MeshStandardMaterial({ map: createBrandTexture(), roughness: 0.55 }),
  );
  group.add(boards, backs.build("signboardBacks"));
  return group;
}

function buildBrakingMarkers(
  track: Roadside,
  points: number[],
  railOffset: (side: Side, s: number) => number,
  allowed: (s: number, side: Side) => boolean,
): THREE.Group {
  const group = new THREE.Group();
  group.name = "brakingMarkers";
  const boards: THREE.BufferGeometry[] = [];
  const posts = new PartList();
  for (const point of points) {
    MARKERS_M.forEach((distance, i) => {
      const s = (point - distance + track.length) % track.length;
      for (const side of SIDES) {
        if (!allowed(s, side)) continue;
        const frame = frameAt(track, s, side, railOffset(side, s) + 0.35);
        // Local +X runs along the lap on the right side and against it on the left.
        const toDriver = new THREE.Matrix4().makeRotationY(side === "left" ? -Math.PI / 2 : Math.PI / 2);
        frame.multiply(toDriver);
        const cell: [number, number, number, number] = [i / MARKERS_M.length, 0, (i + 1) / MARKERS_M.length, 1];
        boards.push(panel(1.1, 1.1, cell).applyMatrix4(frame.clone().multiply(new THREE.Matrix4().makeTranslation(0, 1.85, -0.04))));
        posts.box(frame, [0, 1.85, 0], [1.14, 1.14, 0.05], 0x55585a);
        posts.box(frame, [0, 0.6, 0.06], [0.09, 1.9, 0.07], 0x55585a);
      }
    });
  }
  const material = new THREE.MeshStandardMaterial({
    map: createMarkerTexture(MARKERS_M.map(String)),
    roughness: 0.6,
  });
  group.add(new THREE.Mesh(mergeGeometries(boards), material), posts.build("markerPosts"));
  return group;
}

/** Small raised huts with an orange stripe and a light panel. */
function buildMarshalPosts(
  track: Roadside,
  walls: SideRange[],
  railOffset: (side: Side, s: number) => number,
  allowed: (s: number, side: Side) => boolean,
): THREE.Group {
  const group = new THREE.Group();
  group.name = "marshalPosts";
  const parts = new PartList();
  const lights: THREE.BufferGeometry[] = [];
  for (let i = 0; (i + 0.5) * MARSHAL_POST_SPACING_M < track.length; i++) {
    const s = (i + 0.5) * MARSHAL_POST_SPACING_M;
    const side = SIDES.find((candidate) => !walls.some((w) => w.side === candidate && inRange(s, w)) && allowed(s, candidate));
    if (!side) continue;
    const frame = frameAt(track, s, side, railOffset(side, s) + 2.4);
    parts.box(frame, [0, 0.45, 0], [2.4, 0.9, 1.8], 0x9a9a94);
    parts.box(frame, [0, 1.35, 0.8], [2.4, 1.5, 0.1], 0xe9e9e4);
    for (const x of [-1.15, 1.15]) parts.box(frame, [x, 1.5, 0], [0.1, 1.5, 1.7], 0xe9e9e4);
    parts.box(frame, [0, 1.2, -0.85], [2.4, 0.6, 0.08], 0xf26a1b);
    parts.box(frame, [0, 2.35, -0.1], [2.8, 0.12, 2.3], 0xf26a1b);
    // Light panel beside the hut, facing the drivers.
    parts.box(frame, [1.8, 1.4, -1], [0.1, 2.8, 0.1], 0x55585a);
    const turn = new THREE.Matrix4().makeRotationY(side === "left" ? -0.9 : 0.9);
    const light = frame.clone().multiply(new THREE.Matrix4().makeTranslation(1.8, 2.7, -1.05)).multiply(turn);
    parts.box(light, [0, 0, 0.05], [1.2, 0.9, 0.12], 0x18191b);
    lights.push(new THREE.PlaneGeometry(1.02, 0.72).rotateY(Math.PI).translate(0, 0, -0.03).applyMatrix4(light));
  }
  const glow = new THREE.MeshStandardMaterial({ color: 0x0a2010, emissive: 0x18c04a, emissiveIntensity: 0.9 });
  group.add(parts.build("marshalHuts"), new THREE.Mesh(mergeGeometries(lights), glow));
  return group;
}
