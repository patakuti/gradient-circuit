/**
 * Grandstands and the people in them.
 *
 * Design ref: 02_design.md section 6.7.5. A stand is a row of level blocks,
 * so it steps down a sloping straight and bends around a corner. Each row of
 * spectators is one strip of see-through texture.
 */

import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { GrandstandSpec } from "../course/facilities";
import { CROWD_ROWS, CROWD_TILE_M, createCrowdTexture } from "./circuitTextures";
import { besideTrack, frameAt, PartList, rangeLength, type Roadside } from "./placement";
import { createRng } from "./scenery";

const SETBACK_M = 5; // from the barrier line to the front of the stand, unless the stand says otherwise
const BLOCK_M = 18;
const AISLE_M = 1.2;
const ROW_DEPTH_M = 0.82;
const ROW_RISE_M = 0.44;
const FIRST_ROW_M = 1.7; // high enough to see over the fence's boards

const ROOF_SHARE = 0.55; // only the rear rows are covered: a full roof would keep the road in shadow all day

const CONCRETE = 0xa9a7a0;
const CONCRETE_DARK = 0x7c7b76;
const STEEL = 0xd4d7d8;
const ROOF = 0xe6e8e9;

/** How much level ground a stand needs, from the barrier line. */
export function grandstandDepth(spec: GrandstandSpec): number {
  return (spec.setback ?? SETBACK_M) + spec.rows * ROW_DEPTH_M + 5;
}

export function buildGrandstands(track: Roadside, specs: GrandstandSpec[]): THREE.Group {
  const group = new THREE.Group();
  group.name = "grandstands";
  const rng = createRng(29);
  const parts = new PartList();
  const crowd: THREE.BufferGeometry[] = [];
  for (const spec of specs) {
    const setback = spec.setback ?? SETBACK_M;
    // Around a bend the stand's front is longer than the road beside it, so
    // blocks are spaced by distance along the front.
    const front: number[] = [0];
    const steps = Math.ceil(rangeLength(track, spec));
    const at = (i: number): THREE.Vector3 => besideTrack(track, track.sampleAt(spec.sStart + i), spec.side, setback, 0);
    for (let i = 1; i <= steps; i++) front.push(front[i - 1] + at(i).distanceTo(at(i - 1)));
    const pitch = front[steps] / Math.max(1, Math.round(front[steps] / BLOCK_M));
    for (let middle = pitch / 2; middle < front[steps]; middle += pitch) {
      const s = spec.sStart + front.findIndex((d) => d >= middle);
      buildBlock(frameAt(track, s, spec.side, setback), pitch, spec, parts, crowd, rng);
    }
  }
  group.add(parts.build("standStructure", { roughness: 0.85 }));
  const people = new THREE.Mesh(
    mergeGeometries(crowd),
    new THREE.MeshStandardMaterial({ map: createCrowdTexture(), alphaTest: 0.45, roughness: 0.95, side: THREE.DoubleSide }),
  );
  people.name = "crowd";
  people.userData.noShadow = true;
  group.add(people);
  return group;
}

function buildBlock(
  frame: THREE.Matrix4,
  pitch: number,
  spec: GrandstandSpec,
  parts: PartList,
  crowd: THREE.BufferGeometry[],
  rng: () => number,
): void {
  const { rows, roof } = spec;
  const width = pitch + 0.4; // blocks overlap a little on the inside of a bend
  const depth = rows * ROW_DEPTH_M;
  const top = FIRST_ROW_M + rows * ROW_RISE_M;

  // Front wall and the raked steps.
  parts.box(frame, [0, FIRST_ROW_M / 2 - 1, 0], [width, FIRST_ROW_M + 2, 0.2], CONCRETE);
  parts.box(frame, [0, FIRST_ROW_M + 0.55, -0.05], [width, 0.06, 0.06], STEEL);
  for (let row = 0; row < rows; row++) {
    const y = FIRST_ROW_M + row * ROW_RISE_M;
    const z = (row + 0.5) * ROW_DEPTH_M;
    parts.box(frame, [0, y - ROW_RISE_M / 2, z], [width, ROW_RISE_M, ROW_DEPTH_M], row % 2 ? CONCRETE : 0xa19f98);

    const seats = pitch - AISLE_M;
    const strip = new THREE.PlaneGeometry(seats, 1);
    const u = Math.floor(rng() * 32) / 32;
    const v = Math.floor(rng() * CROWD_ROWS) / CROWD_ROWS;
    const uv = strip.getAttribute("uv");
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, u + (uv.getX(i) * seats) / CROWD_TILE_M, v + 0.004 + (uv.getY(i) * 0.99) / CROWD_ROWS);
    }
    // Leaning back a little, and lit from above like a crowd rather than like a wall.
    const normal = strip.getAttribute("normal");
    for (let i = 0; i < normal.count; i++) normal.setXYZ(i, 0, 0.6, 0.8);
    strip.rotateY(Math.PI);
    crowd.push(strip.translate(0, y + 0.5, z + 0.12).applyMatrix4(frame));
  }

  // Back wall, and columns holding up the high side.
  parts.box(frame, [0, top - 0.3, depth + 0.1], [width, 2.2, 0.2], CONCRETE_DARK);
  for (const x of [-pitch / 2 + 0.4, 0, pitch / 2 - 0.4]) {
    parts.box(frame, [x, (top - 1) / 2 - 1, depth - 0.3], [0.45, top + 1, 0.6], CONCRETE_DARK);
    parts.box(frame, [x, (top - 1) / 4 - 0.6, depth / 2], [0.4, top / 2 + 0.6, 0.6], CONCRETE_DARK);
  }
  if (!roof) return;

  // Cantilevered roof: only thin masts at the back.
  const height = top + 5.2;
  const reach = depth * ROOF_SHARE + 1.5;
  const slab = new THREE.Matrix4().makeRotationX(-0.07).setPosition(0, height, depth + 1.2 - reach / 2);
  parts.box(frame.clone().multiply(slab), [0, 0, 0], [width, 0.28, reach], ROOF);
  parts.box(frame.clone().multiply(slab), [0, -0.05, -reach / 2], [width, 0.7, 0.12], 0xc4262e);
  for (const x of [-pitch / 4, pitch / 4]) {
    parts.bar(frame, [x, top - 1, depth], [x, height + 3.4, depth + 0.6], 0.4, STEEL, 8);
    parts.bar(frame, [x, height + 3.3, depth + 0.6], [x, height + 0.3, depth + 2 - reach], 0.14, STEEL);
    parts.bar(frame, [x, height + 3.3, depth + 0.6], [x, height + 0.2, depth - reach * 0.45], 0.14, STEEL);
  }
}
