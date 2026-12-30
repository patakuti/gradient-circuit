/**
 * Bodywork, wings, halo and suspension: everything that leans with the
 * chassis (design 6.8.3). Parts are handed to `add` in car coordinates and
 * merged there into one mesh per material.
 */

import * as THREE from "three";
import {
  curvedPlate,
  floorPlate,
  loft,
  loftPatch,
  mouth,
  sidePlate,
  strut,
  surfaceX,
  sweep,
  wing,
  wingPatch,
  type Section,
  type WingStation,
} from "./loft";
import { decalMaterial, textTexture, type CarMaterials } from "./materials";

export type AddPart = (material: THREE.Material, ...geometries: THREE.BufferGeometry[]) => void;

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const SIDES = [-1, 1] as const;
const { lerp, smoothstep } = THREE.MathUtils;
const AXLE_Z = 1.75;

// Nose and tub. The top stays below the driver's eye line everywhere, and
// drops toward the tip so it doesn't hide the road from the cockpit.
const TUB: Section[] = [
  { z: 2.6, halfWidth: 0.075, bottom: 0.17, top: 0.235, power: 2.6 },
  { z: 2.45, halfWidth: 0.1, bottom: 0.175, top: 0.3, power: 2.6 },
  { z: 2.0, halfWidth: 0.14, bottom: 0.2, top: 0.41 },
  { z: 1.5, halfWidth: 0.195, bottom: 0.2, top: 0.51, power: 3.4 },
  { z: 1.0, halfWidth: 0.265, bottom: 0.17, top: 0.585, power: 3.6 },
  { z: 0.6, halfWidth: 0.325, bottom: 0.14, top: 0.625, power: 3.8 },
  { z: 0.0, halfWidth: 0.36, bottom: 0.13, top: 0.64, power: 4 },
  { z: -0.65, halfWidth: 0.36, bottom: 0.13, top: 0.7, power: 3.4 },
];

// Airbox behind the driver's head, falling away into the engine cover.
const COVER: Section[] = [
  { z: -0.5, halfWidth: 0.115, bottom: 0.9, top: 1.13, power: 2.6 },
  { z: -0.6, halfWidth: 0.15, bottom: 0.62, top: 1.155, power: 2.5 },
  { z: -0.8, halfWidth: 0.24, bottom: 0.28, top: 1.11, power: 2.1 },
  { z: -1.2, halfWidth: 0.245, bottom: 0.2, top: 0.93, power: 2 },
  { z: -1.7, halfWidth: 0.18, bottom: 0.2, top: 0.72, power: 2.1 },
  { z: -2.1, halfWidth: 0.125, bottom: 0.24, top: 0.585, power: 2.3 },
  { z: -2.34, halfWidth: 0.1, bottom: 0.33, top: 0.53, power: 2.4 },
];

const GEARBOX: Section[] = [
  { z: -1.3, halfWidth: 0.17, bottom: 0.14, top: 0.5, power: 4 },
  { z: -2.0, halfWidth: 0.12, bottom: 0.16, top: 0.45, power: 4 },
  { z: -2.4, halfWidth: 0.075, bottom: 0.25, top: 0.4, power: 4 },
  { z: -2.7, halfWidth: 0.05, bottom: 0.29, top: 0.39, power: 4 },
];

function sidepod(side: number): Section[] {
  // Letterbox inlet, deep undercut, then pinched in clear of the rear tire.
  return [
    { z: 0.45, x: side * 0.545, halfWidth: 0.2, bottom: 0.435, top: 0.595, power: 4.5 },
    { z: 0.3, x: side * 0.54, halfWidth: 0.225, bottom: 0.36, top: 0.62, power: 4, undercut: 0.2 },
    { z: -0.1, x: side * 0.525, halfWidth: 0.245, bottom: 0.13, top: 0.625, power: 3.4, undercut: 0.62 },
    { z: -0.6, x: side * 0.5, halfWidth: 0.23, bottom: 0.12, top: 0.565, power: 3, undercut: 0.55 },
    { z: -1.1, x: side * 0.41, halfWidth: 0.185, bottom: 0.12, top: 0.455, undercut: 0.35 },
    { z: -1.6, x: side * 0.29, halfWidth: 0.125, bottom: 0.12, top: 0.36, undercut: 0.1 },
    { z: -2.1, x: side * 0.17, halfWidth: 0.075, bottom: 0.13, top: 0.3 },
  ];
}

function addHull(add: AddPart, materials: CarMaterials): void {
  add(materials.paint, ...loft(TUB), ...loft(COVER, true));
  const airbox = mouth(COVER[0], 0.022, 0.18);
  add(materials.carbon, airbox.lip);
  add(materials.black, ...airbox.duct);
  add(materials.carbon, strut(v(0, 0.905, -0.5), v(0, 1.125, -0.5), 0.008)); // splitter in the airbox
  for (const side of SIDES) {
    const pod = sidepod(side);
    add(materials.paint, ...loft(pod, true));
    const inlet = mouth(pod[0], 0.018, 0.22);
    add(materials.carbon, inlet.lip);
    add(materials.black, ...inlet.duct);
    for (const x of [0.45, 0.545, 0.64]) {
      add(materials.carbon, sidePlate([[0.42, 0.45], [0.3, 0.45], [0.3, 0.58], [0.42, 0.58]], side * x, 0.006));
    }
    // Cooling gills on top of the pod: a dark slot under a raised blade.
    for (let i = 0; i < 8; i++) {
      const z = -0.32 - i * 0.085;
      add(materials.black, loftPatch(pod, z, z - 0.045, Math.PI * 0.32, Math.PI * 0.66, 0.003));
      add(materials.carbon, loftPatch(pod, z + 0.012, z - 0.016, Math.PI * 0.31, Math.PI * 0.67, 0.011));
    }
    // Side-impact wing beside the inlet.
    const vane = [0.36, 0.55, 0.77].map((x): WingStation => ({ x: side * x, y: 0.665 - (x - 0.36) * 0.12, z: 0.5, chord: 0.12, angle: 0.08 }));
    add(materials.carbon, ...wing(side > 0 ? vane : vane.reverse()));
  }
  // Fin along the engine cover.
  const spine = (z: number) => lerp(1.08, 0.55, smoothstep(-z, 0.85, 2.3));
  add(
    materials.paint,
    ...curvedPlate(-0.95, -2.3, (z) => spine(z) - 0.12, (z) => lerp(1.06, 0.93, (-z - 0.95) / 1.35), () => 0, 0.012),
  );
  // Cockpit opening with a padded rim, headrest and a small screen.
  add(materials.black, loftPatch(TUB, 0.74, -0.6, Math.PI * 0.2, Math.PI * 0.8, 0.004));
  for (const side of SIDES) {
    const rim = new THREE.CatmullRomCurve3([v(0, 0.622, 0.79), v(side * 0.17, 0.628, 0.72), v(side * 0.285, 0.65, 0.3), v(side * 0.3, 0.7, -0.15), v(side * 0.21, 0.76, -0.5)]);
    add(materials.black, sweep(side > 0 ? rim : new THREE.CatmullRomCurve3([...rim.points].reverse()), () => [0.04, 0.032], 40));
  }
  const pad = loft([
    { z: -0.36, halfWidth: 0.17, bottom: 0.72, top: 0.86, power: 4 },
    { z: -0.56, halfWidth: 0.19, bottom: 0.68, top: 0.92, power: 4 },
  ]);
  add(materials.black, ...pad);
  const screen = Array.from({ length: 17 }, (_, i) => -1 + i / 8);
  const pane = new THREE.PlaneGeometry(1, 1, 16, 1);
  const position = pane.getAttribute("position");
  for (let i = 0; i < position.count; i++) {
    const a = screen[i % 17] * 1.15;
    const high = i < 17;
    position.setXYZ(i, -Math.sin(a) * 0.2, high ? 0.675 : 0.615, 0.62 + Math.cos(a) * 0.19 - (high ? 0.05 : 0));
  }
  pane.computeVertexNormals();
  add(materials.screen, pane);
}

function addFloor(add: AddPart, materials: CarMaterials): void {
  add(
    materials.carbon,
    floorPlate(
      [[0.2, 1.3], [0.42, 1.12], [0.62, 0.9], [0.74, 0.62], [0.78, 0.3], [0.78, -0.75], [0.74, -0.95], [0.6, -1.15], [0.53, -1.32], [0.52, -2.0]],
      0.075,
      0.035,
    ),
    floorPlate([[0.15, 2.0], [0.2, 1.3]], 0.095, 0.02), // plank under the nose
  );
  for (const side of SIDES) {
    // Curled floor edge, with a slot gap and stays.
    add(materials.carbon, ...curvedPlate(0.35, -0.75, () => 0.085, (z) => 0.13 + 0.035 * smoothstep(-z, -0.35, 0.75), (_, y) => side * (0.795 + (y - 0.085) * 0.5), 0.008));
    add(materials.red, strut(v(side * 0.79, 0.112, 0.35), v(side * 0.79, 0.112, -0.75), 0.006));
    for (const z of [0.1, -0.2, -0.5]) add(materials.metal, strut(v(side * 0.7, 0.11, z), v(side * 0.8, 0.14, z), 0.005));
    // Fences that split the air under the floor.
    [0.3, 0.42, 0.54, 0.66].forEach((x, i) => {
      add(
        materials.carbon,
        ...curvedPlate(1.24 - i * 0.12, 0.62 - i * 0.06, () => 0.045, (z) => 0.13 + 0.1 * smoothstep(z, 0.55, 1.1), (z) => side * (x + 0.1 * (1 - smoothstep(z, 0.5, 1.2))), 0.009),
      );
    });
    // Bargeboard under the inlet.
    add(materials.carbon, ...curvedPlate(0.86, 0.42, () => 0.1, (z) => 0.3 + 0.08 * smoothstep(-z, -0.86, -0.42), (z, y) => side * (0.42 + (0.86 - z) * 0.35 + (y - 0.1) * 0.25), 0.01));
  }
  addDiffuser(add, materials);
}

function addDiffuser(add: AddPart, materials: CarMaterials): void {
  const HALF = 0.5;
  const roofAt = (z: number) => 0.1 + 0.27 * smoothstep(-z, 1.85, 2.75) ** 0.9;
  const [front, back] = [-1.9, -2.62];
  // Roof, as a plate built on its side: x and y trade places.
  const slab = curvedPlate(front, back, () => -HALF, () => HALF, (z) => -roofAt(z), 0.012);
  for (const part of slab) add(materials.carbon, part.rotateZ(-Math.PI / 2));
  for (const side of SIDES) {
    add(materials.carbon, ...curvedPlate(front, back, (z) => 0.055 + 0.09 * smoothstep(-z, 2.1, 2.62), (z) => roofAt(z) + 0.012, (z, y) => side * (HALF - 0.05 * smoothstep(-z, 1.9, 2.6) * (0.35 - y) * 3), 0.012));
    for (const x of [0.13, 0.26, 0.38]) {
      add(materials.carbon, ...curvedPlate(front, back + 0.1, (z) => 0.05 + 0.15 * smoothstep(-z, 2.0, 2.55), roofAt, (z) => side * (x + 0.035 * smoothstep(-z, 1.9, 2.6)), 0.008));
    }
    // Lip along the trailing edge.
    add(materials.red, strut(v(0, roofAt(back) + 0.012, back), v(side * HALF, roofAt(back) + 0.012, back), 0.009));
  }
}

function addFrontWing(add: AddPart, materials: CarMaterials): void {
  const TIP = 0.93;
  /** One side of an element, from `inner` to the endplate. */
  const span = (side: number, inner: number, y: number, z: number, chord: number, angle: number, lift: number) => {
    const stations = Array.from({ length: 22 }, (_, i): WingStation => {
      const x = lerp(inner, TIP, i / 21);
      const out = smoothstep(x, 0.08, 0.62);
      const roll = smoothstep(x, 0.72, TIP); // unloads toward the endplate
      return {
        x: side * x,
        y: y + out * lift - roll * 0.012,
        z: z - x * x * 0.08,
        chord: chord * (0.72 + 0.28 * out) * (1 - 0.12 * roll),
        angle: angle * lerp(0.25, 1, out) * (1 - 0.3 * roll),
      };
    });
    return side > 0 ? stations : stations.reverse();
  };
  for (const side of SIDES) {
    add(materials.carbon, ...wing(span(side, 0, 0.1, 2.8, 0.26, 0.08, 0), 0.08));
    add(materials.navy, ...wing(span(side, 0, 0.135, 2.6, 0.17, 0.3, 0.035), 0.08));
    add(materials.white, ...wing(span(side, 0.07, 0.185, 2.47, 0.135, 0.5, 0.075), 0.08));
    add(materials.red, ...wing(span(side, 0.09, 0.225, 2.375, 0.115, 0.68, 0.125), 0.08));
    // Slot-gap brackets.
    for (const x of [0.3, 0.52, 0.74]) {
      add(materials.metal, strut(v(side * x, 0.125, 2.6), v(side * x, 0.24, 2.44), 0.005), strut(v(side * x, 0.23, 2.42), v(side * x, 0.36, 2.28), 0.005));
    }
    // Endplate, flared outward at the back, with a dive plane and a foot.
    const plateTop = (z: number) => lerp(0.17, 0.42, smoothstep(-z, -2.76, -2.3));
    add(materials.red, ...curvedPlate(2.76, 2.17, () => 0.07, plateTop, (z, y) => side * (TIP + 0.05 * smoothstep(-z, -2.76, -2.17) - (y - 0.07) * 0.12), 0.011));
    const plane = [0, 0.055].map((x): WingStation => ({ x: side * (0.945 + x), y: 0.21, z: 2.52, chord: 0.24, angle: 0.32 }));
    add(materials.carbon, ...wing(side > 0 ? plane : plane.reverse(), 0.05));
    add(materials.carbon, floorPlate([[0.04, 2.74], [0.05, 2.2]], 0.062, 0.01).translate(side * 0.95, 0, 0));
  }
}

function addRearWing(add: AddPart, materials: CarMaterials): void {
  const HALF = 0.53;
  const element = (y: number, z: number, chord: number, angle: number, dip: number) =>
    Array.from({ length: 21 }, (_, i): WingStation => {
      const x = lerp(-HALF, HALF, i / 20);
      // Deep in the middle, shallower and higher toward the endplates.
      const edge = smoothstep(Math.abs(x), 0.25, HALF);
      return { x, y: y - dip * (1 - edge), z, chord: chord * (1 - 0.15 * edge), angle: angle * (1 - 0.2 * edge) };
    });
  const flap = element(1.065, -2.5, 0.2, 0.72, 0.012);
  add(materials.carbon, ...wing(element(0.945, -2.2, 0.34, 0.2, 0.05), 0.12));
  add(materials.white, ...wing(flap, 0.09));
  add(decalMaterial(textTexture("SLIPSTREAM", 1024, 160, "#b3101a")), wingPatch(flap.slice(3, 18), 0.16, 0.86, 0.09));
  // Gurney flap along the trailing edge.
  const tail = flap.map((s) => v(s.x, s.y + s.chord * Math.sin(s.angle) + 0.006, s.z - s.chord * Math.cos(s.angle)));
  add(materials.carbon, sweep(new THREE.CatmullRomCurve3(tail), () => [0.004, 0.009], 24));
  // Two-element beam wing over the diffuser.
  add(materials.carbon, ...wing(element(0.475, -2.3, 0.17, 0.25, 0)), ...wing(element(0.535, -2.42, 0.13, 0.5, 0)));

  const front = (y: number) => lerp(-2.22, -2.14, smoothstep(y, 0.5, 1));
  for (const side of SIDES) {
    // Tucked in below, full height at the back, cut away at the lower front.
    const plateX = (_z: number, y: number) => side * (HALF + 0.012 - 0.07 * (1 - smoothstep(y, 0.42, 0.86)));
    add(
      materials.red,
      ...curvedPlate(front(1), -2.72, (z) => lerp(0.86, 0.43, smoothstep(-z, 2.16, 2.36)), (z) => lerp(1.02, 1.215, smoothstep(-z, 2.12, 2.4)), plateX, 0.014),
    );
    // Louvres, a pinstripe, and the light strip on the trailing edge.
    for (let i = 0; i < 4; i++) {
      const y = 1.15 - i * 0.028;
      add(materials.black, strut(v(plateX(0, y) + side * 0.008, y, -2.34), v(plateX(0, y) + side * 0.008, y + 0.012, -2.56), 0.005));
    }
    add(materials.white, strut(v(side * (HALF + 0.012), 1.217, -2.4), v(side * (HALF + 0.012), 1.217, -2.72), 0.008));
    const strip = new THREE.BoxGeometry(0.02, 0.3, 0.012).translate(side * (HALF + 0.004), 1.0, -2.728);
    add(materials.rearLight, strip);
    // Swan-neck mounts over the main plane.
    const neck = new THREE.CatmullRomCurve3([v(side * 0.075, 0.42, -2.16), v(side * 0.075, 0.75, -2.13), v(side * 0.075, 1.0, -2.2), v(side * 0.075, 1.015, -2.3), v(side * 0.075, 0.945, -2.36)]);
    add(materials.carbon, new THREE.TubeGeometry(neck, 32, 0.013, 8));
  }
  // Flap actuator.
  add(materials.carbon, ...loft([
    { z: -2.26, halfWidth: 0.018, bottom: 0.99, top: 1.03 },
    { z: -2.38, halfWidth: 0.03, bottom: 0.98, top: 1.07 },
    { z: -2.52, halfWidth: 0.016, bottom: 1.03, top: 1.1 },
  ]));
}

function addHalo(add: AddPart, materials: CarMaterials): void {
  const left = [v(0.31, 0.69, -0.62), v(0.345, 0.87, -0.42), v(0.355, 0.94, -0.15), v(0.315, 0.935, 0.3), v(0.215, 0.918, 0.62), v(0.115, 0.908, 0.775)];
  const hoop = new THREE.CatmullRomCurve3([...left, v(0, 0.905, 0.82), ...left.map((p) => v(-p.x, p.y, p.z)).reverse()]);
  // Flat section, swelling toward the mounts at both ends.
  const swell = (t: number) => Math.max(0, Math.abs(t - 0.5) * 2 - 0.55) / 0.45;
  add(materials.carbon, sweep(hoop, (t) => [0.036 + 0.02 * swell(t), 0.02 + 0.014 * swell(t)], 96));
  add(materials.carbon, strut(v(0, 0.905, 0.815), v(0, 0.57, 1.0), 0.013, 3));
  for (const side of SIDES) {
    const mount = new THREE.SphereGeometry(1, 16, 12).scale(0.06, 0.05, 0.11).translate(side * 0.31, 0.68, -0.62);
    add(materials.carbon, mount);
  }
  // Camera pod and its stem, aerials, pitot tube.
  add(materials.gold, ...loft([
    { z: -0.6, halfWidth: 0.13, bottom: 1.205, top: 1.225 },
    { z: -0.68, halfWidth: 0.14, bottom: 1.19, top: 1.24 },
    { z: -0.78, halfWidth: 0.13, bottom: 1.205, top: 1.22 },
  ]));
  add(materials.black, new THREE.CircleGeometry(0.014, 12).translate(-0.09, 1.216, -0.6), new THREE.CircleGeometry(0.014, 12).translate(0.09, 1.216, -0.6));
  add(materials.carbon, strut(v(0, 1.14, -0.69), v(0, 1.2, -0.69), 0.012, 3));
  add(materials.metal, strut(v(0, 0.46, 1.7), v(0, 0.62, 1.7), 0.005), strut(v(0, 0.62, 1.7), v(0, 0.62, 1.78), 0.005));
  for (const x of [-0.06, 0.06]) add(materials.black, strut(v(x, 0.545, 1.22), v(x, 0.68, 1.2), 0.004));
}

function addMirrors(add: AddPart, materials: CarMaterials): void {
  for (const side of SIDES) {
    const x = side * 0.57;
    add(materials.paint, ...loft([
      { z: 0.86, x, halfWidth: 0.06, bottom: 0.745, top: 0.79, power: 2.4 },
      { z: 0.81, x, halfWidth: 0.1, bottom: 0.725, top: 0.808, power: 3.4 },
      { z: 0.74, x, halfWidth: 0.108, bottom: 0.72, top: 0.812, power: 4.5 },
    ]));
    // Tilted up a little, so it reflects the sky behind.
    const glass = new THREE.CircleGeometry(1, 32).scale(0.098, 0.038, 1).rotateY(Math.PI).rotateX(0.3);
    add(materials.mirror, glass.translate(x, 0.766, 0.727));
    add(materials.carbon, strut(v(side * 0.26, 0.56, 0.86), v(side * 0.5, 0.735, 0.81), 0.02, 0.3));
  }
}

function addTail(add: AddPart, materials: CarMaterials): void {
  add(materials.carbon, ...loft(GEARBOX));
  // Exhaust: thin pipe with a rolled lip, and a wastegate pipe on each side.
  const pipe = (x: number, y: number, radius: number, from: number, to: number) => {
    const length = from - to;
    add(materials.hotMetal, new THREE.CylinderGeometry(radius, radius * 0.9, length, 32, 1, true).rotateX(-Math.PI / 2).translate(x, y, to + length / 2));
    add(materials.metal, new THREE.TorusGeometry(radius, radius * 0.08, 8, 32).translate(x, y, to));
    add(materials.black, new THREE.CircleGeometry(radius * 0.95, 24).rotateY(Math.PI).translate(x, y, to + length * 0.55));
  };
  pipe(0, 0.455, 0.072, -2.2, -2.48);
  for (const side of SIDES) pipe(side * 0.1, 0.43, 0.022, -2.2, -2.42);
  // Rain light on the crash structure, in a dark frame.
  add(materials.black, new THREE.BoxGeometry(0.095, 0.13, 0.03).translate(0, 0.34, -2.7));
  add(materials.rearLight, new THREE.PlaneGeometry(0.075, 0.11).rotateY(Math.PI).translate(0, 0.34, -2.7165));
  // Jacking hook.
  add(materials.metal, new THREE.TorusGeometry(0.022, 0.006, 8, 16).rotateY(Math.PI / 2).translate(0, 0.265, -2.68));
}

/** Arms from the body to the wheel hubs; their outer ends sit inside the brake drums. */
function addSuspension(add: AddPart, materials: CarMaterials): void {
  for (const side of SIDES) {
    /** From the body's own surface at (y, z), so that no arm can hang in the air. */
    const arm = (hull: Section[], y: number, z: number, to: [number, number, number], radius = 0.032, flatten = 0.32) => {
      const root = Math.max(0, surfaceX(hull, y, z) - 0.03);
      add(materials.carbon, strut(v(side * root, y, z), v(side * to[0], to[1], to[2]), radius, flatten));
      // Fairing where it enters the bodywork.
      add(materials.black, new THREE.SphereGeometry(1, 12, 8).scale(0.02, radius * 0.7, radius * 1.4).translate(side * (root + 0.03), y, z));
    };
    const f = AXLE_Z;
    arm(TUB, 0.41, f + 0.17, [0.8, 0.5, f + 0.02]);
    arm(TUB, 0.47, f - 0.42, [0.8, 0.5, f - 0.03]);
    arm(TUB, 0.24, f + 0.2, [0.8, 0.22, f + 0.02]);
    arm(TUB, 0.24, f - 0.45, [0.8, 0.22, f - 0.03]);
    arm(TUB, 0.45, f - 0.12, [0.78, 0.25, f], 0.016, 0.8); // pushrod
    arm(TUB, 0.3, f + 0.24, [0.8, 0.31, f + 0.14], 0.02, 0.4); // tie rod
    // Brake line clipped along the upper arm.
    add(materials.gold, strut(v(side * 0.24, 0.482, f - 0.36), v(side * 0.78, 0.512, f - 0.03), 0.004));

    const r = -AXLE_Z;
    arm(GEARBOX, 0.44, r + 0.36, [0.76, 0.5, r + 0.03]);
    arm(GEARBOX, 0.4, r - 0.3, [0.76, 0.5, r - 0.03]);
    arm(GEARBOX, 0.21, r + 0.42, [0.76, 0.21, r + 0.03]);
    arm(GEARBOX, 0.22, r - 0.3, [0.76, 0.21, r - 0.03]);
    arm(GEARBOX, 0.42, r + 0.12, [0.74, 0.24, r + 0.02], 0.016, 0.8); // pullrod
    arm(GEARBOX, 0.35, r, [0.74, 0.36, r], 0.03, 1); // driveshaft
  }
}

function addLettering(add: AddPart): void {
  const words = decalMaterial(textTexture("SLIPSTREAM", 1024, 160));
  const number = decalMaterial(textTexture("5", 256, 256));
  const bigNumber = decalMaterial(textTexture("5", 256, 256, "#c9a24a"));
  const title = decalMaterial(textTexture("GRADIENT", 1024, 160));
  const small = decalMaterial(textTexture("LATE APEX  /  UNDERCUT", 1024, 96));
  for (const side of SIDES) {
    // Seen from outside, text runs rearward on the left side of the car and
    // forward on the right.
    const patch = (sections: Section[], rear: number, front: number, low: number, high: number) =>
      side > 0
        ? loftPatch(sections, front, rear, low, high, 0.004, true)
        : loftPatch(sections, rear, front, Math.PI - low, Math.PI - high, 0.004, true);
    add(words, patch(sidepod(side), -0.66, 0.22, 0.12, 0.6));
    add(title, patch(COVER, -1.28, -0.76, 0.5, 0.84));
    add(small, patch(TUB, 1.02, 1.56, -0.1, 0.16));
    add(number, patch(TUB, 1.68, 1.92, 0.0, 0.85));
    // On the fin.
    const w = 0.2;
    const fin = new THREE.PlaneGeometry(w, w).rotateY((side * Math.PI) / 2).translate(side * 0.0085, 0.835, -2.12);
    add(bigNumber, fin);
  }
  // On top of the nose, read by the driver.
  add(number, loftPatch(TUB, 1.3, 1.58, Math.PI * 0.3, Math.PI * 0.7, 0.004));
}

export function addBody(add: AddPart, materials: CarMaterials): void {
  addHull(add, materials);
  addFloor(add, materials);
  addFrontWing(add, materials);
  addRearWing(add, materials);
  addHalo(add, materials);
  addMirrors(add, materials);
  addTail(add, materials);
  addSuspension(add, materials);
  addLettering(add);
}
