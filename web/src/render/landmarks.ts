/**
 * The start gantry over the road and the amusement park's Ferris wheel.
 *
 * Design ref: 02_design.md section 6.7.5.
 */

import * as THREE from "three";
import type { CircuitFacilities } from "../course/facilities";
import { brandUv, createBrandTexture } from "./circuitTextures";
import type { Landscape } from "./landscape";
import { frameAt, PartList, type Roadside } from "./placement";

const GANTRY_CLEARANCE_M = 6.2;
const POST_OUT_M = 1; // the posts stand this far outside the barriers

export function buildStartGantry(track: Roadside): THREE.Group {
  const group = new THREE.Group();
  group.name = "startGantry";
  const at = track.sampleAt(4);
  const [left, right] = [track.barrierAt(at, "left") + POST_OUT_M, track.barrierAt(at, "right") + POST_OUT_M];
  const half = (left + right) / 2;
  const middle = (right - left) / 2; // from the racing line to halfway between the posts
  // +X to the right of the road, -Z along the lap.
  const frame = new THREE.Matrix4()
    .lookAt(new THREE.Vector3(), new THREE.Vector3(at.tangent.x, 0, at.tangent.z), new THREE.Vector3(0, 1, 0))
    .setPosition(at.position.x - at.normal.x * middle, at.position.y, at.position.z - at.normal.z * middle);
  const parts = new PartList();
  const steel = 0x4a4e52;
  const top = GANTRY_CLEARANCE_M + 1.8;
  for (const z of [-0.6, 0.6]) {
    for (const x of [-half, half]) parts.box(frame, [x, top / 2 - 0.5, z], [0.3, top + 1, 0.3], steel);
    for (const y of [GANTRY_CLEARANCE_M, top]) parts.box(frame, [0, y, z], [half * 2, 0.18, 0.18], steel);
    for (let x = -half; x < half - 0.1; x += half / 7) {
      parts.bar(frame, [x, GANTRY_CLEARANCE_M, z], [x + half / 14, top, z], 0.09, steel, 4);
      parts.bar(frame, [x + half / 14, top, z], [x + half / 7, GANTRY_CLEARANCE_M, z], 0.09, steel, 4);
    }
  }
  // Start lights: five pairs, off.
  for (let i = -2; i <= 2; i++) {
    parts.box(frame, [i * 0.9, GANTRY_CLEARANCE_M - 0.75, 0.75], [0.6, 1.3, 0.25], 0x131416);
    for (const y of [-0.45, -1.05]) {
      const lens = new THREE.Matrix4().makeRotationX(Math.PI / 2).setPosition(i * 0.9, GANTRY_CLEARANCE_M + y, 0.89);
      parts.add(new THREE.CylinderGeometry(0.2, 0.2, 0.04, 16), 0x4a0c0c, frame.clone().multiply(lens));
    }
  }
  group.add(parts.build("gantryFrame", { roughness: 0.5, metalness: 0.4 }));

  const [u0, v0, u1, v1] = brandUv(0);
  const banner = new THREE.PlaneGeometry(7.2, 1.8);
  banner.setAttribute("uv", new THREE.Float32BufferAttribute([u0, v1, u1, v1, u0, v0, u1, v0], 2));
  const sign = new THREE.MeshStandardMaterial({ map: createBrandTexture(), roughness: 0.6 });
  for (const x of half > 10 ? [-7.4, 7.4] : [0]) {
    const board = new THREE.Mesh(banner, sign);
    board.applyMatrix4(frame.clone().multiply(new THREE.Matrix4().makeTranslation(x, top - 0.9, 0.78)));
    group.add(board);
  }
  return group;
}

export function buildFerrisWheel(
  track: Roadside,
  landscape: Landscape,
  { s, side, distance }: CircuitFacilities["ferrisWheel"],
): THREE.Mesh {
  const frame = frameAt(track, s, side, distance);
  const place = new THREE.Vector3().setFromMatrixPosition(frame);
  frame.setPosition(place.x, landscape.heightAt(place.x, place.z), place.z);
  // Turn it, so the course sees it at an angle.
  frame.multiply(new THREE.Matrix4().makeRotationY(0.6));

  const parts = new PartList();
  const radius = 22;
  const hub = radius + 5;
  const spokes = 24;
  const white = 0xeef0f1;
  const colors = [0xd8262f, 0xf2a01e, 0xf4e04d, 0x3f9e4d, 0x2b7fc4, 0x7a4fb0];
  for (const z of [-1.3, 1.3]) {
    const rim = new THREE.Matrix4().makeTranslation(0, hub, z);
    parts.add(new THREE.TorusGeometry(radius, 0.22, 6, 72), white, frame.clone().multiply(rim));
    parts.add(new THREE.TorusGeometry(radius * 0.8, 0.12, 5, 60), white, frame.clone().multiply(rim));
    for (const x of [-11, 11]) parts.bar(frame, [x, -2, z * 3.2], [0, hub, z * 1.3], 0.9, white, 8);
  }
  for (let i = 0; i < spokes; i++) {
    const angle = (i / spokes) * Math.PI * 2;
    const [x, y] = [Math.cos(angle), Math.sin(angle)];
    for (const z of [-1.3, 1.3]) parts.bar(frame, [0, hub, z], [x * radius, hub + y * radius, z], 0.12, white, 4);
    parts.bar(frame, [x * radius, hub + y * radius, -1.3], [x * radius, hub + y * radius, 1.3], 0.2, white, 4);
    parts.box(frame, [x * radius, hub + y * radius - 1.5, 0], [1.9, 2, 1.7], colors[i % colors.length]);
    parts.box(frame, [x * radius, hub + y * radius - 1.2, 0], [1.94, 0.8, 1.74], 0x27323a);
  }
  parts.bar(frame, [0, hub, -2.2], [0, hub, 2.2], 2, 0xc4262e, 16);
  return parts.build("ferrisWheel", { roughness: 0.45 });
}
