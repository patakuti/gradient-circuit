/**
 * Places that stand out in the town: the casino, a chapel under the climb,
 * the open-air pool, and the old town on its rock.
 *
 * Design ref: 02_design.md section 6.7.6. Loosely modeled on their famous
 * counterparts, not copies.
 */

import * as THREE from "three";
import type { StreetFacilities } from "../course/facilities";
import type { Town } from "./buildings";
import type { CityLand } from "./cityLand";
import { frameAt, PartList, rangeLength, type Roadside } from "./placement";
import { createRng } from "./scenery";
import { createWaterNormalTexture } from "./textures";

const CREAM = 0xf6ecd2;
const TRIM = 0xfdf8ea;
const COPPER = 0x7fa894;
const SLATE = 0x6c757b;
const GOLD = 0xc9a24a;
const DARK = 0x2a3036;

export function buildLandmarks(track: Roadside, land: CityLand, town: Town, street: StreetFacilities): THREE.Group {
  const group = new THREE.Group();
  group.name = "landmarks";
  group.add(buildCasino(track, town, street), buildChapel(track, town, street), buildPool(track, town, street), buildOldTown(land, town, street));
  return group;
}

const at = (x: number, y: number, z: number): THREE.Matrix4 => new THREE.Matrix4().makeTranslation(x, y, z);

/** A belle-epoque front between two domed towers, behind a small garden. */
function buildCasino(track: Roadside, town: Town, { casino }: StreetFacilities): THREE.Group {
  const group = new THREE.Group();
  group.name = "casino";
  const middle = casino.sStart + rangeLength(track, casino) / 2;
  const frame = frameAt(track, middle, casino.side, 11);
  if (!town.reserve(frame, 46, 22, 2)) throw new Error("no room for the casino");
  const rng = createRng(77);
  const parts = new PartList();
  // The wings use the town's own facades.
  for (const x of [-13.6, 0, 13.6]) {
    town.buildSingle(
      { frame: frame.clone().multiply(at(x, 0, x === 0 ? -1.2 : 0)), bays: 4, depth: 20, floors: x === 0 ? 3 : 2, style: "classic", detailed: true, foundation: 12 },
      rng,
    );
  }
  for (const x of [-20.5, 20.5]) {
    const tower = frame.clone().multiply(at(x, 0, 2));
    parts.box(tower, [0, 4, 0], [5.4, 32, 5.4], CREAM);
    for (const y of [4.4, 11, 16.6]) parts.box(tower, [0, y, 0], [6, 0.5, 6], TRIM);
    for (const [y, h] of [[7.6, 3.6], [13.8, 3.2]]) {
      parts.box(tower, [0, y, -2.62], [1.6, h, 0.3], DARK);
      parts.box(tower, [-Math.sign(x) * -2.62, y, 0], [0.3, h, 1.6], DARK);
      parts.add(new THREE.CylinderGeometry(0.8, 0.8, 0.3, 16).rotateX(Math.PI / 2), DARK, tower.clone().multiply(at(0, y + h / 2, -2.62)));
    }
    for (let y = 0.8; y < 10; y += 0.75) parts.box(tower, [0, y, 0], [5.46, 0.05, 5.46], 0xcdbf9d); // rusticated foot
    for (const cx of [-2.45, 2.45]) parts.box(tower, [cx, 14, -2.72], [0.55, 11, 0.2], TRIM);
    // Open belfry and dome.
    for (const [cx, cz] of [[-2.1, -2.1], [2.1, -2.1], [2.1, 2.1], [-2.1, 2.1]]) parts.box(tower, [cx, 22, cz], [0.9, 4.2, 0.9], TRIM);
    parts.box(tower, [0, 21.8, 0], [2.6, 3.8, 2.6], 0xd8c79c);
    parts.box(tower, [0, 24.3, 0], [6, 0.6, 6], TRIM);
    parts.add(new THREE.SphereGeometry(2.6, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 1.25, 1), COPPER, tower.clone().multiply(at(0, 24.6, 0)));
    parts.add(new THREE.CylinderGeometry(0.5, 0.6, 1.4, 10), GOLD, tower.clone().multiply(at(0, 28.4, 0)));
    parts.add(new THREE.ConeGeometry(0.35, 2.4, 8), GOLD, tower.clone().multiply(at(0, 30.2, 0)));
    for (const [cx, cz] of [[-2.7, -2.7], [2.7, -2.7], [2.7, 2.7], [-2.7, 2.7]]) parts.add(new THREE.ConeGeometry(0.35, 1.6, 6), TRIM, tower.clone().multiply(at(cx, 25.3, cz)));
  }
  // Glass canopy, clock, and steps.
  parts.box(frame, [0, 3.9, -3.2], [11, 0.18, 4], 0x3c5148);
  for (const x of [-5, -1.7, 1.7, 5]) parts.bar(frame, [x, 0, -4.9], [x, 3.9, -4.9], 0.16, GOLD, 8);
  const clock = new THREE.CylinderGeometry(1.5, 1.5, 0.4, 28).rotateX(Math.PI / 2);
  parts.box(frame, [0, 14.4, -1.3], [5.2, 4.2, 0.9], TRIM);
  parts.add(clock, GOLD, frame.clone().multiply(at(0, 14.5, -1.75)));
  parts.add(clock.clone().scale(0.85, 0.85, 1), 0xfdfcf6, frame.clone().multiply(at(0, 14.5, -1.8)));
  parts.box(frame, [0, 15, -2.05], [0.12, 0.95, 0.05], DARK);
  parts.box(frame, [0.35, 14.5, -2.05], [0.7, 0.12, 0.05], DARK);
  for (let i = 0; i < 3; i++) parts.box(frame, [0, 0.1 + i * 0.14, -3.6 + i * 0.4], [12 - i, 0.16, 3], 0xd9d2c2);
  // Garden: lawns, box hedges and a fountain.
  for (const x of [-13, 13]) {
    parts.box(frame, [x, 0.2, -5.2], [14, 0.24, 4.4], 0x55743a);
    for (const z of [-7.4, -3]) parts.box(frame, [x, 0.5, z], [14, 0.7, 0.4], 0x2f4a26);
    for (let i = -2; i <= 2; i++) parts.add(new THREE.IcosahedronGeometry(0.45, 1), i % 2 ? 0xd05a7a : 0xe9c64f, frame.clone().multiply(at(x + i * 2.6, 0.55, -5.2)));
  }
  group.add(parts.build("casinoDetails", { roughness: 0.7 }));
  return group;
}

/** The little church the first corner is named after. */
function buildChapel(track: Roadside, town: Town, { chapel }: StreetFacilities): THREE.Mesh {
  const frame = frameAt(track, chapel.s, chapel.side, 6);
  if (!town.reserve(frame, 11, 17, 2)) throw new Error("no room for the chapel");
  const parts = new PartList();
  parts.box(frame, [0, 2.5, 9], [8.4, 13, 14], 0xf3dfae);
  parts.box(frame, [0, 5.5, 1.9], [9, 15, 0.6], TRIM);
  // Gabled roof and pediment.
  const gable = (width: number, rise: number, depth: number): THREE.BufferGeometry => {
    const shape = new THREE.Shape([new THREE.Vector2(-width / 2, 0), new THREE.Vector2(width / 2, 0), new THREE.Vector2(0, rise)]);
    return new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false });
  };
  parts.add(gable(9.4, 2.8, 15), 0xb06a48, frame.clone().multiply(at(0, 9, 2)));
  parts.add(gable(10, 2.6, 0.9), TRIM, frame.clone().multiply(at(0, 12.9, 1.4)));
  parts.box(frame, [0, 1.8, 1.5], [2, 3.8, 0.3], 0x5b4330);
  parts.add(new THREE.CylinderGeometry(1, 1, 0.3, 18).rotateX(Math.PI / 2), DARK, frame.clone().multiply(at(0, 8.6, 1.55)));
  for (const x of [-3.6, 3.6]) parts.box(frame, [x, 6, 1.5], [0.8, 13.6, 0.5], 0xfaf1d6);
  // Bell tower.
  const tower = frame.clone().multiply(at(3.2, 0, 13));
  parts.box(tower, [0, 6, 0], [3.4, 24, 3.4], 0xf3dfae);
  parts.box(tower, [0, 16.3, 0], [2, 2.6, 3.5], DARK);
  parts.box(tower, [0, 18.2, 0], [4, 0.5, 4], TRIM);
  parts.add(new THREE.ConeGeometry(2.6, 5, 4).rotateY(Math.PI / 4), SLATE, tower.clone().multiply(at(0, 20.9, 0)));
  parts.box(tower, [0, 24.4, 0], [0.1, 2, 0.1], GOLD);
  parts.box(tower, [0, 24.7, 0], [0.9, 0.1, 0.1], GOLD);
  return parts.build("chapel", { roughness: 0.85 });
}

/** The pool the harbor esses wind around. */
function buildPool(track: Roadside, town: Town, { pool }: StreetFacilities): THREE.Group {
  const group = new THREE.Group();
  group.name = "pool";
  const middle = pool.sStart + rangeLength(track, pool) / 2;
  const frame = frameAt(track, middle, pool.side, 4.5, 0.15);
  town.reserve(frame, 60, 24, -Infinity);
  const parts = new PartList();
  const [length, width] = [44, 14];
  const mid = 12;
  parts.box(frame, [0, -0.6, mid], [length + 16, 1.4, width + 9], 0xe6dfcf); // deck
  for (const z of [mid - width / 2 - 0.3, mid + width / 2 + 0.3]) parts.box(frame, [0, 0.2, z], [length + 1.2, 0.3, 0.6], TRIM);
  for (const x of [-length / 2 - 0.3, length / 2 + 0.3]) parts.box(frame, [x, 0.2, mid], [0.6, 0.3, width], TRIM);
  for (let i = 0; i < 8; i++) {
    const z = mid - width / 2 + (i + 0.5) * (width / 8);
    parts.box(frame, [length / 2 + 0.3, 0.55, z], [0.6, 0.5, 0.7], 0x2f6fb0); // starting blocks
    if (i > 0) parts.box(frame, [0, 0.27, z - width / 16], [length, 0.05, 0.12], i % 2 ? 0xc4262e : 0xf2f2ee); // lane lines
  }
  // Diving tower.
  const tower = frame.clone().multiply(at(-length / 2 - 3.5, 0, mid));
  for (const x of [-1, 1]) for (const z of [-1, 1]) parts.box(tower, [x, 3.6, z], [0.25, 7.2, 0.25], TRIM);
  for (const y of [3, 5, 7.2]) parts.box(tower, [1, y, 0], [5, 0.22, 2], TRIM);
  // Parasols and loungers along the far side.
  const colors = [0xc4262e, 0xf4f1e6, 0x2f6fb0, 0xf2c03c];
  for (let i = 0; i < 14; i++) {
    const x = -length / 2 + 1.5 + i * 3.2;
    parts.bar(frame, [x, 0, mid + 9.6], [x, 2.3, mid + 9.6], 0.07, 0xd9d9d4, 4);
    parts.add(new THREE.ConeGeometry(1.45, 0.6, 8), colors[i % colors.length], frame.clone().multiply(at(x, 2.4, mid + 9.6)));
    for (const dx of [-0.6, 0.6]) parts.box(frame, [x + dx, 0.35, mid + 9.3], [0.6, 0.12, 1.8], 0xf6f4ee);
  }
  group.add(parts.build("poolDeck", { roughness: 0.8 }));

  const normalMap = createWaterNormalTexture();
  normalMap.repeat.set(5, 2);
  const water = new THREE.Mesh(
    new THREE.PlaneGeometry(length, width).rotateX(-Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: 0x35b7cf, roughness: 0.08, normalMap, normalScale: new THREE.Vector2(0.12, 0.12) }),
  );
  water.applyMatrix4(frame.clone().multiply(at(0, 0.2, mid)));
  water.userData.ground = true;
  group.add(water);
  return group;
}

/** Ramparts, palace and houses on top of the rock. */
function buildOldTown(land: CityLand, town: Town, { headland }: StreetFacilities): THREE.Mesh {
  const rng = createRng(61);
  const parts = new PartList();
  const { x: cx, z: cz, halfLength, halfDepth, top } = headland;
  const stone = 0xd9c9a4;
  // Facing the harbor: +Z runs away from it.
  const frame = new THREE.Matrix4().makeTranslation(cx, top - 1, cz);
  const wall = (x0: number, z0: number, x1: number, z1: number, height: number, thickness: number): void => {
    const length = Math.hypot(x1 - x0, z1 - z0);
    const turn = new THREE.Matrix4().makeRotationY(-Math.atan2(z1 - z0, x1 - x0)).setPosition((x0 + x1) / 2, 0, (z0 + z1) / 2);
    const local = frame.clone().multiply(turn);
    parts.box(local, [0, height / 2 - 8, 0], [length, height + 16, thickness], stone);
    for (let x = -length / 2 + 0.8; x < length / 2; x += 2.4) parts.box(local, [x, height + 0.6, 0], [1.3, 1.3, thickness], stone);
  };
  // Ramparts along the harbor side, stepping with the rock's outline.
  const edge = (t: number): [number, number] => [t * halfLength * 0.7, -Math.sqrt(1 - (t * 0.7) ** 2) * halfDepth * 0.7];
  for (let i = -5; i < 5; i++) {
    const [a, b] = [edge(i / 5), edge((i + 1) / 5)];
    wall(a[0], a[1], b[0], b[1], 3.6, 1.6);
    if (i % 2 === 0) {
      const turret = frame.clone().multiply(at(a[0], 0, a[1]));
      parts.add(new THREE.CylinderGeometry(3.4, 4, 24, 14), stone, turret.clone().multiply(at(0, -4.4, 0)));
      parts.add(new THREE.CylinderGeometry(3.9, 3.9, 1.4, 14), 0xe6d8b6, turret.clone().multiply(at(0, 7.6, 0)));
    }
  }
  // Palace: a long arcaded wing between two battlemented towers.
  const palace = frame.clone().multiply(at(-95, 0, -26));
  parts.box(palace, [0, 7, 0], [62, 16, 15], 0xf0e2bd);
  parts.box(palace, [0, 15.4, 0], [64, 0.9, 16.4], TRIM);
  for (let i = -7; i <= 7; i++) {
    parts.box(palace, [i * 4, 10.6, -7.6], [1.5, 3, 0.3], DARK);
    parts.box(palace, [i * 4, 4.4, -7.6], [2.3, 4.6, 0.3], 0x5a5142);
  }
  for (const [x, h, w] of [[-34, 27, 11], [33, 23, 10], [12, 21, 8]]) {
    parts.box(palace, [x, h / 2 - 2, 2], [w, h + 4, w], stone);
    for (let k = 0; k < 4; k++) {
      const turn = palace.clone().multiply(at(x, h + 0.7, 2)).multiply(new THREE.Matrix4().makeRotationY((k * Math.PI) / 2));
      for (let i = -w / 2 + 0.7; i < w / 2; i += 2.2) parts.box(turn, [i, 0.4, -w / 2 + 0.3], [1.2, 1.6, 0.6], stone);
      parts.box(turn, [0, -8, -w / 2 - 0.02], [1.4, 3, 0.2], DARK);
    }
  }
  parts.bar(palace, [-34, 27, 2], [-34, 39, 2], 0.25, 0xe8e8e4, 6);
  parts.box(palace, [-31.6, 37, 2], [4.6, 1.4, 0.08], 0xc4262e);
  parts.box(palace, [-31.6, 35.6, 2], [4.6, 1.4, 0.08], 0xf4f4f0);
  // Cathedral.
  const church = frame.clone().multiply(at(78, 0, -18));
  parts.box(church, [0, 8, 0], [16, 20, 34], 0xefe9d9);
  for (const x of [-7, 7]) {
    parts.box(church, [x, 12, -16], [5, 30, 5], 0xf3eddd);
    parts.add(new THREE.ConeGeometry(3.4, 5, 4).rotateY(Math.PI / 4), 0xcfc4a8, church.clone().multiply(at(x, 29.4, -16)));
  }
  parts.add(new THREE.SphereGeometry(5.4, 18, 9, 0, Math.PI * 2, 0, Math.PI / 2), 0xd8d0ba, church.clone().multiply(at(0, 18, 8)));
  // Houses packed in between.
  const keepClear = [[-95, -26, 42, 14], [78, -18, 14, 22]];
  for (let gx = -halfLength * 0.72; gx < halfLength * 0.74; gx += 15) {
    for (let gz = -halfDepth * 0.5; gz < halfDepth * 0.5; gz += 15) {
      if (keepClear.some(([x, z, w, d]) => Math.abs(gx - x) < w && Math.abs(gz - z) < d)) continue;
      const [x, z] = [cx + gx + (rng() - 0.5) * 3, cz + gz + (rng() - 0.5) * 3];
      const y = land.heightAt(x, z);
      if (y < top - 4) continue;
      const place = new THREE.Matrix4().makeRotationY((rng() - 0.5) * 0.3).setPosition(x, y, z);
      town.buildSingle({ frame: place, bays: 3, depth: 9 + rng() * 2, floors: 3 + Math.floor(rng() * 2), style: "villa", detailed: false, foundation: 4 }, rng);
    }
  }
  return parts.build("oldTown", { roughness: 0.92 });
}
