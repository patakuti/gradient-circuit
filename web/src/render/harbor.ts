/**
 * Yachts along the quays and on pontoons, the breakwater, and ships at anchor.
 *
 * Design ref: 02_design.md section 6.7.6.
 */

import * as THREE from "three";
import type { StreetFacilities } from "../course/facilities";
import type { CityLand } from "./cityLand";
import { frameAt, PartList, rangeLength, type Roadside } from "./placement";
import { createRng } from "./scenery";
import { instanced } from "./trackside";

const GLASS = 0x18222b;
const WHITE = 0xf7f8f8;
const TEAK = 0xb98d5f;

interface BoatModel {
  length: number;
  beam: number;
  geometry: THREE.BufferGeometry;
}

/**
 * A hull lofted from stern (z = 0) to bow (z = length), sheer rising toward
 * the bow, with a deck on top. The waterline is at y = 0.
 */
function addHull(parts: PartList, length: number, beam: number, height: number, color: number, stripe: number): void {
  const stations = 14;
  // From below the waterline to the deck edge: share of the beam, share of the height.
  const profile = [[0.55, -0.25], [0.82, 0], [0.86, 0.08], [0.97, 0.62], [1, 1]] as const;
  const at = (i: number, k: number, side: number): THREE.Vector3 => {
    const t = i / stations;
    const [out, up] = profile[k];
    const taper = 1 - Math.max(0, (t - 0.42) / 0.58) ** 2.3;
    const flare = out * taper;
    const sheer = height * (1 + 0.42 * t * t);
    const rake = Math.max(0, up) * t ** 6 * length * 0.07; // the stem leans forward
    return new THREE.Vector3((side * beam * flare) / 2, up < 0 ? up * height : up * sheer, t * length * 0.95 + rake);
  };
  const strip = (k: number, tint: number): void => {
    const points: number[] = [];
    for (const side of [-1, 1]) {
      for (let i = 0; i < stations; i++) {
        const [a, b, c, d] = [at(i, k, side), at(i + 1, k, side), at(i + 1, k + 1, side), at(i, k + 1, side)];
        for (const p of side > 0 ? [a, c, b, a, d, c] : [a, b, c, a, c, d]) points.push(p.x, p.y, p.z);
      }
    }
    // Transom.
    const [a, b, c, d] = [at(0, k, -1), at(0, k, 1), at(0, k + 1, 1), at(0, k + 1, -1)];
    for (const p of [a, c, b, a, d, c]) points.push(p.x, p.y, p.z);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(points, 3));
    geometry.computeVertexNormals();
    parts.add(geometry, tint, new THREE.Matrix4());
  };
  strip(0, 0x7a2f2a);
  strip(1, stripe);
  strip(2, color);
  strip(3, color);
  const deck: number[] = [];
  for (let i = 0; i < stations; i++) {
    const [a, b, c, d] = [at(i, 4, -1), at(i, 4, 1), at(i + 1, 4, 1), at(i + 1, 4, -1)];
    for (const p of [a, c, b, a, d, c]) deck.push(p.x, p.y - 0.08, p.z);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(deck, 3));
  geometry.computeVertexNormals();
  parts.add(geometry, TEAK, new THREE.Matrix4());
}

/** One deck of a superstructure: raked at the front, with a band of dark glass. */
function addCabin(parts: PartList, width: number, height: number, y: number, z0: number, z1: number, rake: number, color = WHITE): void {
  const slice = (y0: number, y1: number, grow: number, tint: number): void => {
    const [f0, f1] = [z1 - rake * ((y0 - y) / height), z1 - rake * ((y1 - y) / height)];
    const w = width / 2 + grow;
    const p = [
      [-w, y0, z0 - grow], [w, y0, z0 - grow], [w * 0.8, y0, f0 + grow], [-w * 0.8, y0, f0 + grow],
      [-w * 0.95, y1, z0 - grow], [w * 0.95, y1, z0 - grow], [w * 0.74, y1, f1 + grow], [-w * 0.74, y1, f1 + grow],
    ];
    const faces = [[0, 4, 5, 1], [1, 5, 6, 2], [2, 6, 7, 3], [3, 7, 4, 0], [4, 7, 6, 5]];
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(faces.flatMap(([a, b, c, d]) => [a, b, c, a, c, d].flatMap((i) => p[i])), 3));
    geometry.computeVertexNormals();
    parts.add(geometry, tint, new THREE.Matrix4());
  };
  slice(y, y + height * 0.34, 0, color);
  slice(y + height * 0.34, y + height * 0.76, -0.03, GLASS);
  slice(y + height * 0.76, y + height, 0.12, color);
}

function finish(parts: PartList): THREE.BufferGeometry {
  return parts.build("boat").geometry;
}

function motorYacht(length: number, color: number, stripe: number): BoatModel {
  const parts = new PartList();
  const beam = 1.9 + length * 0.155;
  const height = 0.9 + length * 0.055;
  addHull(parts, length, beam, height, color, stripe);
  const id = new THREE.Matrix4();
  const decks = length > 36 ? 3 : length > 22 ? 2 : 1;
  let y = height * 1.02;
  for (let i = 0; i < decks; i++) {
    const h = 2.1 + 0.15 * (decks - i);
    const z0 = length * (0.2 + 0.05 * i);
    const z1 = length * (0.7 - 0.11 * i);
    addCabin(parts, beam * (0.82 - 0.1 * i), h, y, z0, z1, h * 1.3);
    // The deck above reaches back over the terrace.
    parts.box(id, [0, y + h + 0.05, (z0 - length * 0.09 + z1 - h * 1.3) / 2], [beam * (0.8 - 0.1 * i), 0.13, z1 - h * 1.3 - z0 + length * 0.09], WHITE);
    for (const side of [-1, 1]) parts.box(id, [side * beam * (0.36 - 0.05 * i), y + h / 2, z0 - length * 0.07], [0.1, h, 0.1], WHITE);
    y += h + 0.12;
  }
  // Radar arch, domes and aerials.
  const z = length * 0.38;
  for (const side of [-1, 1]) parts.bar(id, [side * beam * 0.26, y, z], [side * beam * 0.2, y + 1.3, z - 0.6], 0.2, WHITE);
  parts.box(id, [0, y + 1.35, z - 0.6], [beam * 0.46, 0.18, 0.6], WHITE);
  if (length > 20) for (const side of [-1, 1]) parts.add(new THREE.IcosahedronGeometry(0.42, 1), WHITE, new THREE.Matrix4().makeTranslation(side * beam * 0.14, y + 1.8, z - 0.6));
  parts.bar(id, [0, y + 1.4, z - 0.6], [0, y + 3.6, z - 1], 0.06, 0xd7dadb, 3);
  // Railing around the foredeck.
  for (const side of [-1, 1]) {
    const deck = height * 1.25;
    parts.bar(id, [side * beam * 0.44, deck + 0.75, length * 0.58], [side * beam * 0.12, deck + 1.05, length * 0.94], 0.05, 0xcfd4d6, 3);
    for (const t of [0.62, 0.74, 0.86]) {
      const x = side * beam * THREE.MathUtils.lerp(0.44, 0.12, (t - 0.58) / 0.36);
      parts.bar(id, [x, deck * 0.9, length * t], [x, deck + 0.9, length * t], 0.04, 0xcfd4d6, 3);
    }
  }
  return { length, beam, geometry: finish(parts) };
}

function sailingYacht(length: number): BoatModel {
  const parts = new PartList();
  const beam = length * 0.27;
  const height = 1.25;
  addHull(parts, length, beam, height, WHITE, 0x1f3a63);
  addCabin(parts, beam * 0.55, 0.75, height * 1.05, length * 0.3, length * 0.66, 1);
  const id = new THREE.Matrix4();
  const mast = length * 1.35;
  parts.bar(id, [0, height, length * 0.56], [0, height + mast, length * 0.56], 0.16, 0xe2e4e5, 6);
  parts.bar(id, [0, height + 1.5, length * 0.55], [0, height + 1.45, length * 0.14], 0.3, 0x2c4f86, 6); // sail furled along the boom
  for (const share of [0.45, 0.75]) parts.box(id, [0, height + mast * share, length * 0.56], [beam * 0.7, 0.06, 0.1], 0xe2e4e5);
  for (const [x, z] of [[0, 0.02], [0, 0.97], [-beam * 0.46, 0.52], [beam * 0.46, 0.52]] as const) {
    parts.bar(id, [x, height + 0.1, z * length], [0, height + mast * 0.98, length * 0.56], 0.03, 0x9fa5a8, 3);
  }
  return { length, beam, geometry: finish(parts) };
}

export function buildHarbor(track: Roadside, land: CityLand, street: StreetFacilities): THREE.Group {
  const group = new THREE.Group();
  group.name = "harbor";
  const rng = createRng(7);
  const models = [
    motorYacht(13, WHITE, 0x23364f),
    motorYacht(19, WHITE, 0x7d8a92),
    motorYacht(27, WHITE, 0x1b2a3d),
    motorYacht(27, 0x1c2d44, 0xb7bdc1),
    motorYacht(42, WHITE, 0x3a4a5a),
    sailingYacht(12),
    sailingYacht(16),
  ];
  const berths: THREE.Matrix4[][] = models.map(() => []);
  const occupied: { x: number; z: number; r: number }[] = [];
  const level = land.seaLevel;

  /** `stern` has +Z pointing from the quay to open water. */
  const moor = (stern: THREE.Matrix4, index: number): boolean => {
    const { length, beam } = models[index];
    const circles = [0.12, 0.37, 0.62, 0.87].map((t) => {
      const p = new THREE.Vector3(0, 0, t * length).applyMatrix4(stern);
      return { x: p.x, z: p.z, r: Math.max(beam / 2, length * 0.09) + 0.35 };
    });
    for (const [i, c] of circles.entries()) {
      if (!land.isSea(c.x, c.z) || (i > 0 && land.clearance(c.x, c.z) < c.r + 1)) return false;
      if (occupied.some((o) => (o.x - c.x) ** 2 + (o.z - c.z) ** 2 < (o.r + c.r) ** 2)) return false;
    }
    occupied.push(...circles);
    const roll = new THREE.Matrix4().makeRotationZ((rng() - 0.5) * 0.03);
    berths[index].push(stern.clone().multiply(roll));
    return true;
  };

  // Stern to the quay, all the way around the harbor.
  const { moorings } = street;
  for (let along = 0; along < rangeLength(track, moorings); ) {
    const s = moorings.sStart + along;
    const index = pickBoat(rng, [0.1, 0.22, 0.24, 0.12, 0.2, 0.05, 0.07]);
    const { beam } = models[index];
    const frame = frameAt(track, s + beam / 2, "left", land.terraceAt(s, "left") + 1.6);
    frame.multiply(new THREE.Matrix4().makeRotationY((rng() - 0.5) * 0.05));
    const at = new THREE.Vector3().setFromMatrixPosition(frame);
    frame.setPosition(at.x, level, at.z);
    along += moor(frame, index) ? beam + 1.1 + rng() * 1.6 : 1.5;
  }

  // Pontoons reaching into the basin, with smaller boats on both sides.
  const parts = new PartList();
  for (const [s, length] of [[2195, 95], [2390, 120], [2570, 130], [2745, 95]] as const) {
    const foot = frameAt(track, s, "left", land.terraceAt(s, "left"));
    const at = new THREE.Vector3().setFromMatrixPosition(foot);
    foot.setPosition(at.x, level, at.z);
    parts.box(foot, [0, 0.45, 48 + length / 2], [2.6, 0.35, length], 0x9c917f);
    for (let z = 50; z < 48 + length; z += 9) {
      for (const x of [-1.5, 1.5]) parts.bar(foot, [x, -2, z], [x, 1.7, z], 0.28, 0x5d554b, 6);
    }
    for (const side of [-1, 1]) {
      for (let z = 50; z < 46 + length; ) {
        const index = pickBoat(rng, [0.35, 0.25, 0, 0, 0, 0.25, 0.15]);
        const { beam } = models[index];
        const berth = foot.clone().multiply(new THREE.Matrix4().makeRotationY((side * Math.PI) / 2).setPosition(side * 2.2, 0, z + beam / 2));
        z += rng() < 0.12 ? 4 : moor(berth, index) ? beam + 0.9 : 1.5;
      }
    }
  }

  // Large yachts at anchor outside.
  for (const [x, z, turn] of [[60, 700, 0.6], [150, 470, 2.2], [260, 860, 1.4], [-60, 900, 3.6]] as const) {
    const scale = 1.5 + rng() * 0.6;
    berths[4].push(new THREE.Matrix4().makeRotationY(turn).scale(new THREE.Vector3(scale, scale, scale)).setPosition(x, level, z));
  }

  const paint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.28, metalness: 0 });
  models.forEach((model, i) => {
    if (berths[i].length > 0) group.add(instanced(model.geometry, paint, berths[i], "yachts"));
  });

  // Moles closing the harbor, a light on each head.
  for (const [from, to, light] of MOLES) {
    const a = new THREE.Vector3(from[0], level, from[1]);
    const b = new THREE.Vector3(to[0], level, to[1]);
    const frame = new THREE.Matrix4().lookAt(b, a, new THREE.Vector3(0, 1, 0)).setPosition(a.clone().add(b).multiplyScalar(0.5));
    const length = a.distanceTo(b);
    parts.box(frame, [0, -1.5, 0], [11, 7, length], 0xb9b0a0);
    parts.box(frame, [4.6, 2.9, 0], [1.4, 1.8, length], 0xcbc3b3);
    const head = new THREE.Matrix4().setPosition(b.x, level + 2, b.z);
    parts.add(new THREE.CylinderGeometry(7.5, 8, 5, 24), 0xb9b0a0, head.clone().multiply(new THREE.Matrix4().makeTranslation(0, -1.6, 0)));
    parts.add(new THREE.CylinderGeometry(1.1, 1.5, 8, 14), WHITE, head.clone().multiply(new THREE.Matrix4().makeTranslation(0, 4.8, 0)));
    parts.add(new THREE.CylinderGeometry(1.55, 1.55, 0.3, 14), 0x8d9396, head.clone().multiply(new THREE.Matrix4().makeTranslation(0, 8.9, 0)));
    parts.add(new THREE.CylinderGeometry(0.8, 0.8, 1.6, 10), light, head.clone().multiply(new THREE.Matrix4().makeTranslation(0, 9.8, 0)));
    parts.add(new THREE.ConeGeometry(1.1, 0.9, 12), light, head.clone().multiply(new THREE.Matrix4().makeTranslation(0, 11, 0)));
  }
  group.add(parts.build("piers", { roughness: 0.9 }));
  return group;
}

/** Breakwaters: from and to in world x/z, and the color of the light. */
const MOLES: [[number, number], [number, number], number][] = [
  [[-330, 1110], [-300, 850], 0xc4262e],
  [[-150, 395], [-215, 640], 0x2f8f4e],
];

function pickBoat(rng: () => number, weights: number[]): number {
  let roll = rng() * weights.reduce((a, b) => a + b);
  return Math.max(0, weights.findIndex((w) => (roll -= w) < 0));
}

