/**
 * The driver and the steering wheel (design 6.8.3).
 */

import * as THREE from "three";
import { strut } from "./loft";
import type { CarMaterials } from "./materials";
import { mergeGroup } from "./merge";

/** Steering wheel turn for full lock [rad]. */
const WHEEL_LOCK_RAD = 1.0;
const HAND_X = 0.172; // on the grips
const HEAD_TURN_RAD = 0.45;
const SHIFT_LIGHTS = 9;
/** The first shift light comes on at this share of the redline. */
const FIRST_LIGHT = 0.6;

export interface Cockpit {
  /** Head and helmet; hidden in the cockpit view, where the camera is inside. */
  head: THREE.Group;
  group: THREE.Group;
  /** @param steer -1..1, positive = left. @param rpmFraction engine speed / redline */
  update(steer: number, rpmFraction: number): void;
}

function buildHead(materials: CarMaterials): THREE.Group {
  const head = new THREE.Group();
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.15, 32, 24), materials.helmet);
  helmet.scale.set(0.95, 1, 1.08);
  head.add(helmet);
  const visor = new THREE.Mesh(
    new THREE.SphereGeometry(0.153, 32, 8, Math.PI * 0.12, Math.PI * 0.76, Math.PI * 0.4, Math.PI * 0.17),
    materials.visor,
  );
  visor.scale.copy(helmet.scale);
  head.add(visor);
  head.position.set(0, 0.86, -0.27);
  return head;
}

function buildSteeringWheel(materials: CarMaterials): { wheel: THREE.Group; lights: THREE.Mesh[] } {
  const wheel = new THREE.Group();
  const add = (geometry: THREE.BufferGeometry, material: THREE.Material) => wheel.add(new THREE.Mesh(geometry, material));
  add(new THREE.BoxGeometry(0.2, 0.11, 0.03), materials.carbon);
  for (const side of [-1, 1]) {
    const grip = new THREE.CatmullRomCurve3(
      [
        [0.08, 0.055],
        [0.155, 0.065],
        [0.17, 0],
        [0.145, -0.07],
        [0.08, -0.055],
      ].map(([x, y]) => new THREE.Vector3(side * x, y, 0)),
    );
    add(new THREE.TubeGeometry(grip, 24, 0.02, 10), materials.black);
    // Gloved hand around the grip.
    add(new THREE.SphereGeometry(0.043, 16, 12).scale(0.85, 1.15, 0.9).translate(side * HAND_X, -0.005, -0.005), materials.red);
    add(new THREE.SphereGeometry(0.018, 8, 8).scale(1.6, 0.8, 1).translate(side * 0.14, 0.015, -0.03), materials.black);
  }
  // Display and dials on the face toward the driver (-z).
  add(new THREE.PlaneGeometry(0.095, 0.05).rotateY(Math.PI).translate(0, 0.005, -0.017), materials.black);
  const dials: [number, number, THREE.Material][] = [
    [-0.07, 0.02, materials.gold],
    [0.07, 0.02, materials.white],
    [-0.065, -0.028, materials.red],
    [0.065, -0.028, materials.metal],
  ];
  for (const [x, y, material] of dials) {
    add(new THREE.CylinderGeometry(0.012, 0.012, 0.016, 12).rotateX(Math.PI / 2).translate(x, y, -0.022), material);
  }
  mergeGroup(wheel);
  const lights: THREE.Mesh[] = []; // switched one by one, so not merged
  for (let i = 0; i < SHIFT_LIGHTS; i++) {
    const color = i < 3 ? 0x22ff55 : i < 6 ? 0xff2a1a : 0x3a6bff;
    const light = new THREE.Mesh(new THREE.PlaneGeometry(0.01, 0.01).rotateY(Math.PI), new THREE.MeshBasicMaterial({ color }));
    // +x is the driver's left: the row fills from left to right.
    light.position.set(((SHIFT_LIGHTS - 1) / 2 - i) * 0.015, 0.045, -0.017);
    wheel.add(light);
    lights.push(light);
  }
  return { wheel, lights };
}

export function buildCockpit(materials: CarMaterials): Cockpit {
  const group = new THREE.Group();
  const head = buildHead(materials);
  group.add(head);

  // Shoulders and arms reaching to the wheel.
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const forearms = [-1, 1].map((side) => {
    const elbow = v(side * 0.23, 0.62, 0.15);
    group.add(new THREE.Mesh(strut(v(side * 0.2, 0.66, -0.3), elbow, 0.055), materials.suit));
    // 1 m long from its origin along +z; update() aims and scales it to the hand.
    const mesh = new THREE.Mesh(strut(v(0, 0, 0), v(0, 0, 1), 0.036), materials.suit);
    mesh.position.copy(elbow);
    group.add(mesh);
    return { mesh, grip: v(side * HAND_X, 0, -0.02) };
  });
  group.add(new THREE.Mesh(strut(v(-0.2, 0.66, -0.3), v(0.2, 0.66, -0.3), 0.08), materials.suit));

  const { wheel, lights } = buildSteeringWheel(materials);
  const column = new THREE.Group(); // tilts the wheel's face up toward the eyes
  column.position.set(0, 0.74, 0.64);
  column.rotation.x = 0.4;
  column.add(wheel);
  group.add(column);

  const forward = v(0, 0, 1);
  const reach = v(0, 0, 0);
  return {
    head,
    group,
    update(steer, rpmFraction) {
      wheel.rotation.z = -steer * WHEEL_LOCK_RAD;
      for (const { mesh, grip } of forearms) {
        reach.copy(grip).applyEuler(wheel.rotation).applyEuler(column.rotation).add(column.position).sub(mesh.position);
        mesh.scale.z = reach.length();
        mesh.quaternion.setFromUnitVectors(forward, reach.normalize());
      }
      head.rotation.y = steer * HEAD_TURN_RAD;
      const lit = Math.ceil(((rpmFraction - FIRST_LIGHT) / (1 - FIRST_LIGHT)) * SHIFT_LIGHTS);
      lights.forEach((light, i) => (light.visible = i < lit));
    },
  };
}
