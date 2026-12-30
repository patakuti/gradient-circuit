/**
 * Bodywork, wings, halo and suspension: everything that leans with the
 * chassis (design 6.8.3). Parts are handed to `add` in car coordinates and
 * merged there into one mesh per material.
 */

import * as THREE from "three";
import { floorPlate, loft, loftPatch, sidePlate, strut, wing, type Section, type WingStation } from "./loft";
import { decalMaterial, projectLivery, textTexture, type CarMaterials } from "./materials";

export type AddPart = (material: THREE.Material, ...geometries: THREE.BufferGeometry[]) => void;

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const SIDES = [-1, 1] as const;

// Nose and tub. The top stays below the driver's eye line everywhere, and
// drops toward the tip so it doesn't hide the road from the cockpit.
const TUB: Section[] = [
  { z: 2.14, halfWidth: 0.045, bottom: 0.27, top: 0.33, power: 2.4 },
  { z: 1.9, halfWidth: 0.11, bottom: 0.25, top: 0.39 },
  { z: 1.5, halfWidth: 0.18, bottom: 0.24, top: 0.49 },
  { z: 1.0, halfWidth: 0.27, bottom: 0.18, top: 0.57 },
  { z: 0.65, halfWidth: 0.33, bottom: 0.15, top: 0.62, power: 3.6 },
  { z: 0.0, halfWidth: 0.37, bottom: 0.14, top: 0.62, power: 4 },
  { z: -0.62, halfWidth: 0.37, bottom: 0.14, top: 0.68, power: 3.6 },
];

// Airbox behind the driver's head, falling away into the engine cover.
const COVER: Section[] = [
  { z: -0.52, halfWidth: 0.13, bottom: 0.6, top: 1.1, power: 2.6 },
  { z: -0.62, halfWidth: 0.19, bottom: 0.3, top: 1.15, power: 2.4 },
  { z: -0.9, halfWidth: 0.27, bottom: 0.22, top: 1.04, power: 2.4 },
  { z: -1.25, halfWidth: 0.24, bottom: 0.21, top: 0.84, power: 2.4 },
  { z: -1.7, halfWidth: 0.16, bottom: 0.22, top: 0.64 },
  { z: -2.12, halfWidth: 0.085, bottom: 0.27, top: 0.5 },
];

function sidepod(side: number): Section[] {
  // Pinched in toward the tail ("coke bottle"), clear of the rear tire.
  return [
    { z: 0.22, x: side * 0.55, halfWidth: 0.17, bottom: 0.27, top: 0.57, power: 3.4 },
    { z: -0.1, x: side * 0.55, halfWidth: 0.21, bottom: 0.16, top: 0.6, power: 3.4 },
    { z: -0.6, x: side * 0.51, halfWidth: 0.21, bottom: 0.14, top: 0.55 },
    { z: -1.1, x: side * 0.39, halfWidth: 0.15, bottom: 0.14, top: 0.45 },
    { z: -1.5, x: side * 0.27, halfWidth: 0.1, bottom: 0.14, top: 0.36 },
    { z: -1.85, x: side * 0.17, halfWidth: 0.06, bottom: 0.15, top: 0.3 },
  ];
}

/** Both faces of a shape that is only open on one side. */
function twoSided(material: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial {
  const clone = material.clone();
  clone.side = THREE.DoubleSide;
  return clone;
}

function addHull(add: AddPart, materials: CarMaterials): void {
  const paint = (...geometries: THREE.BufferGeometry[]) => add(materials.paint, ...geometries.map(projectLivery));
  paint(...loft(TUB), ...loft(COVER));
  for (const side of SIDES) {
    const pod = sidepod(side);
    paint(...loft(pod));
    // Radiator inlet.
    const inlet = new THREE.CircleGeometry(1, 24);
    inlet.scale(0.13, 0.11, 1);
    inlet.translate(side * 0.55, 0.43, 0.227);
    add(materials.black, inlet);
    add(materials.carbon, strut(v(side * 0.4, 0.555, 0.235), v(side * 0.7, 0.555, 0.235), 0.022, 0.6));
    // Louvres on top of the pod.
    for (let i = 0; i < 6; i++) {
      add(materials.black, loftPatch(pod, -0.5 - i * 0.09, -0.54 - i * 0.09, Math.PI * 0.38, Math.PI * 0.62, 0.004));
    }
  }
  const intake = new THREE.CircleGeometry(1, 24);
  intake.scale(0.085, 0.085, 1);
  intake.translate(0, 0.99, -0.515);
  add(materials.black, intake);
  // Cockpit opening, its padded rim, and the headrest.
  add(materials.black, loftPatch(TUB, 0.52, -0.55, Math.PI * 0.22, Math.PI * 0.78, 0.004));
  for (const side of SIDES) {
    const rim = new THREE.CatmullRomCurve3([
      v(side * 0.1, 0.625, 0.56),
      v(side * 0.27, 0.645, 0.3),
      v(side * 0.3, 0.69, -0.15),
      v(side * 0.2, 0.74, -0.5),
    ]);
    add(materials.carbon, new THREE.TubeGeometry(rim, 24, 0.04, 10));
  }
}

function addFloor(add: AddPart, materials: CarMaterials): void {
  add(
    materials.carbon,
    floorPlate(
      [[0.2, 1.15], [0.5, 0.85], [0.76, 0.6], [0.76, -0.85], [0.56, -1.2], [0.52, -2.05]],
      0.09,
      0.04,
    ),
    floorPlate([[0.17, 2.0], [0.22, 1.15]], 0.11, 0.025), // plank under the nose
  );
  for (const side of SIDES) {
    add(materials.red, strut(v(side * 0.77, 0.14, 0.6), v(side * 0.77, 0.14, -0.85), 0.012));
    // Vanes ahead of the sidepods.
    for (const [x, z, height] of [[0.5, 0.62, 0.46], [0.62, 0.52, 0.36]] as const) {
      add(materials.carbon, sidePlate([[z + 0.2, 0.12], [z - 0.12, 0.12], [z - 0.14, height], [z, height]], side * x, 0.018));
    }
    for (const x of [0.16, 0.33, 0.5]) {
      add(materials.carbon, sidePlate([[-1.75, 0.09], [-2.2, 0.17], [-2.2, 0.11], [-2.0, 0.07]], side * x, 0.016));
    }
  }
  // The diffuser's upswept roof.
  const roof = (x: number): WingStation => ({ x, y: 0.1, z: -1.85, chord: 0.4, angle: 0.24 });
  add(materials.carbon, wing([roof(-0.52), roof(0.52)], 0.07));
}

function addFrontWing(add: AddPart, materials: CarMaterials): void {
  // Each element runs tip - neutral middle - tip.
  const element = (y: number, z: number, chord: number, angle: number, lift: number) =>
    wing(
      Array.from({ length: 33 }, (_, i) => -0.92 + (i / 32) * 1.84).map((x): WingStation => {
        const out = THREE.MathUtils.smoothstep(Math.abs(x), 0.1, 0.8);
        return { x, y: y + out * lift, z: z - (Math.abs(x) / 0.92) ** 2 * 0.05, chord: chord * (0.7 + 0.3 * out), angle: angle * out };
      }),
    );
  add(materials.carbon, element(0.12, 2.55, 0.3, 0.12, 0));
  add(materials.red, element(0.15, 2.36, 0.22, 0.34, 0.055));
  add(materials.white, element(0.18, 2.18, 0.16, 0.52, 0.13));
  for (const side of SIDES) {
    add(
      materials.red,
      sidePlate([[2.52, 0.09], [2.0, 0.09], [1.99, 0.41], [2.18, 0.41], [2.46, 0.22]], side * 0.93, 0.022),
    );
    add(materials.carbon, floorPlate([[0.05, 2.48], [0.05, 2.02]], 0.085, 0.012).translate(side * 0.95, 0, 0));
    add(materials.carbon, strut(v(side * 0.07, 0.29, 2.0), v(side * 0.12, 0.14, 2.28), 0.03, 0.35));
  }
}

function addRearWing(add: AddPart, materials: CarMaterials): void {
  const element = (material: THREE.Material, y: number, z: number, chord: number, angle: number, dip: number) =>
    add(
      material,
      wing([-0.53, -0.3, 0, 0.3, 0.53].map((x): WingStation => ({ x, y: y - (1 - (x / 0.53) ** 2) * dip, z, chord, angle }))),
    );
  element(materials.carbon, 0.95, -2.1, 0.32, 0.22, 0.035);
  element(materials.red, 1.08, -2.33, 0.17, 0.55, 0.01);
  element(materials.carbon, 0.52, -2.12, 0.2, 0.3, 0); // beam wing
  for (const side of SIDES) {
    add(
      materials.red,
      sidePlate(
        [[-2.04, 0.98], [-2.14, 1.19], [-2.5, 1.19], [-2.5, 0.84], [-2.4, 0.66], [-2.32, 0.44], [-2.16, 0.44], [-2.2, 0.78]],
        side * 0.54,
        0.025,
      ),
    );
    add(materials.white, strut(v(side * 0.556, 1.19, -2.14), v(side * 0.556, 1.19, -2.5), 0.009));
  }
  // Swan-neck mount over the main plane.
  const neck = new THREE.CatmullRomCurve3([v(0, 0.45, -1.95), v(0, 0.82, -2.08), v(0, 1.02, -2.14), v(0, 0.97, -2.24)]);
  add(materials.carbon, new THREE.TubeGeometry(neck, 20, 0.024, 8));
}

function addHalo(add: AddPart, materials: CarMaterials): void {
  const left = [v(0.33, 0.7, -0.6), v(0.36, 0.94, -0.25), v(0.31, 0.93, 0.3), v(0.17, 0.9, 0.72)];
  const hoop = new THREE.CatmullRomCurve3([
    ...left,
    v(0, 0.895, 0.8),
    ...left.map((p) => v(-p.x, p.y, p.z)).reverse(),
  ]);
  add(materials.carbon, new THREE.TubeGeometry(hoop, 64, 0.028, 10));
  add(materials.carbon, strut(v(0, 0.895, 0.8), v(0, 0.57, 0.96), 0.014, 2.2));
  // Camera pod and aerials.
  add(materials.gold, strut(v(-0.13, 1.21, -0.66), v(0.13, 1.21, -0.66), 0.028, 0.6));
  add(materials.carbon, strut(v(0, 1.14, -0.66), v(0, 1.21, -0.66), 0.018));
  add(materials.metal, strut(v(0, 0.47, 1.55), v(0, 0.66, 1.55), 0.006));
}

function addDetails(add: AddPart, materials: CarMaterials): void {
  for (const side of SIDES) {
    // Mirrors.
    const shell = new THREE.SphereGeometry(1, 16, 10);
    shell.scale(0.1, 0.055, 0.065);
    shell.translate(side * 0.56, 0.77, 0.74);
    add(materials.paint, projectLivery(shell));
    const glass = new THREE.CircleGeometry(1, 16);
    glass.scale(0.082, 0.042, 1);
    glass.rotateY(Math.PI);
    glass.translate(side * 0.56, 0.77, 0.674);
    add(materials.mirror, glass);
    add(materials.carbon, strut(v(side * 0.28, 0.57, 0.72), v(side * 0.5, 0.74, 0.74), 0.018, 0.4));
  }
  // Gearbox, crash structure, rain light and exhaust.
  const gearbox: Section[] = [
    { z: -1.9, halfWidth: 0.11, bottom: 0.18, top: 0.42 },
    { z: -2.3, halfWidth: 0.055, bottom: 0.27, top: 0.39 },
  ];
  add(materials.carbon, ...loft(gearbox));
  add(materials.rearLight, new THREE.BoxGeometry(0.09, 0.13, 0.04).translate(0, 0.33, -2.32));
  const pipe = new THREE.CylinderGeometry(0.075, 0.065, 0.3, 20, 1, true);
  pipe.rotateX(-Math.PI / 2);
  pipe.translate(0, 0.53, -2.1);
  add(twoSided(materials.metal), pipe);
  add(materials.black, new THREE.CircleGeometry(0.065, 20).rotateY(Math.PI).translate(0, 0.53, -2.2));
}

/** Arms from the tub to the wheel hubs; their outer ends sit inside the uprights. */
function addSuspension(add: AddPart, materials: CarMaterials): void {
  for (const side of SIDES) {
    const arm = (from: [number, number, number], to: [number, number, number], radius = 0.024) =>
      add(materials.carbon, strut(v(side * from[0], from[1], from[2]), v(side * to[0], to[1], to[2]), radius, 0.45));
    arm([0.19, 0.48, 1.95], [0.78, 0.45, 1.62]);
    arm([0.24, 0.52, 1.25], [0.78, 0.45, 1.57]);
    arm([0.15, 0.27, 1.95], [0.78, 0.21, 1.62]);
    arm([0.22, 0.22, 1.22], [0.78, 0.21, 1.57]);
    arm([0.2, 0.5, 1.45], [0.76, 0.24, 1.6], 0.02); // pushrod
    arm([0.17, 0.38, 1.82], [0.78, 0.34, 1.8], 0.016); // tie rod

    arm([0.15, 0.48, -1.25], [0.76, 0.46, -1.57]);
    arm([0.1, 0.44, -1.92], [0.76, 0.46, -1.63]);
    arm([0.18, 0.2, -1.15], [0.76, 0.2, -1.57]);
    arm([0.1, 0.22, -1.95], [0.76, 0.2, -1.63]);
    arm([0.13, 0.5, -1.5], [0.74, 0.22, -1.6], 0.02); // pullrod
    arm([0.09, 0.34, -1.6], [0.72, 0.33, -1.6], 0.035); // driveshaft
  }
}

function addLettering(add: AddPart): void {
  const words = decalMaterial(textTexture("SLIPSTREAM", 1024, 160));
  const number = decalMaterial(textTexture("5", 160, 160));
  const title = decalMaterial(textTexture("GRADIENT", 1024, 160));
  for (const side of SIDES) {
    // Seen from outside, text runs rearward on the left side of the car and
    // forward on the right.
    const patch = (sections: Section[], rear: number, front: number, low: number, high: number) =>
      side > 0
        ? loftPatch(sections, front, rear, low, high, 0.006, true)
        : loftPatch(sections, rear, front, Math.PI - low, Math.PI - high, 0.006, true);
    add(words, patch(sidepod(side), -0.78, 0.02, 0.2, 0.72));
    add(title, patch(COVER, -1.62, -0.78, 0.05, 0.42));
    add(number, patch(TUB, 0.82, 1.16, 0.0, 0.75));
  }
  // On top of the nose, read by the driver.
  add(number, loftPatch(TUB, 1.02, 1.42, Math.PI * 0.32, Math.PI * 0.68));
}

export function addBody(add: AddPart, materials: CarMaterials): void {
  addHull(add, materials);
  addFloor(add, materials);
  addFrontWing(add, materials);
  addRearWing(add, materials);
  addHalo(add, materials);
  addDetails(add, materials);
  addSuspension(add, materials);
  addLettering(add);
}
