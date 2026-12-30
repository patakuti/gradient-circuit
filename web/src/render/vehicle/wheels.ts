/**
 * Tires, rims and brakes (design 6.8.3). Built around the origin with the
 * axle along x; `side` (+1 left, -1 right) is the outward direction.
 */

import * as THREE from "three";
import type { CarMaterials } from "./materials";

export const WHEEL_RADIUS = 0.33;
export const FRONT_TIRE_WIDTH = 0.28;
export const REAR_TIRE_WIDTH = 0.36;
const RIM_RADIUS = 0.22;
const SPOKES = 9;

function mesh(geometry: THREE.BufferGeometry, material: THREE.Material): THREE.Mesh {
  return new THREE.Mesh(geometry, material);
}

/** The part of a wheel that rolls. */
export function buildSpinning(materials: CarMaterials, width: number, side: number): THREE.Group {
  const group = new THREE.Group();
  const half = width / 2;
  // Tire cross-section (radius, across): flat tread, rounded shoulders.
  const profile = [
    [RIM_RADIUS, half - 0.015],
    [0.27, half],
    [0.305, half - 0.008],
    [0.324, half - 0.03],
    [WHEEL_RADIUS, half - 0.065],
  ];
  const points = [
    ...profile.map(([r, a]) => new THREE.Vector2(r, -a)),
    ...[...profile].reverse().map(([r, a]) => new THREE.Vector2(r, a)),
  ];
  group.add(mesh(new THREE.LatheGeometry(points, 48).rotateZ(-Math.PI / 2), materials.rubber));

  const sidewall = mesh(new THREE.RingGeometry(RIM_RADIUS + 0.004, 0.312, 48), materials.sidewall);
  sidewall.geometry.rotateY((side * Math.PI) / 2);
  sidewall.position.x = side * (half + 0.003);
  group.add(sidewall);

  // Rim barrel, dished toward the hub, with a lip.
  const barrel = new THREE.CylinderGeometry(RIM_RADIUS, RIM_RADIUS, width - 0.03, 32, 1, true).rotateZ(Math.PI / 2);
  const barrelMaterial = materials.rim.clone();
  barrelMaterial.side = THREE.DoubleSide;
  group.add(mesh(barrel, barrelMaterial));
  const lip = mesh(new THREE.TorusGeometry(RIM_RADIUS - 0.006, 0.012, 8, 40).rotateY(Math.PI / 2), materials.gold);
  lip.position.x = side * (half - 0.012);
  group.add(lip);

  for (let i = 0; i < SPOKES; i++) {
    const spoke = mesh(new THREE.BoxGeometry(0.022, RIM_RADIUS - 0.03, 0.03), materials.metal);
    spoke.geometry.translate(0, (RIM_RADIUS - 0.01) / 2 + 0.01, 0);
    spoke.rotation.x = (i / SPOKES) * Math.PI * 2;
    spoke.position.x = side * (half - 0.05);
    group.add(spoke);
  }
  const hub = mesh(new THREE.CylinderGeometry(0.055, 0.07, 0.07, 20).rotateZ((-side * Math.PI) / 2), materials.rim);
  hub.position.x = side * (half - 0.035);
  group.add(hub);
  const nut = mesh(new THREE.CylinderGeometry(0.028, 0.034, 0.05, 6).rotateZ((-side * Math.PI) / 2), materials.gold);
  nut.position.x = side * (half + 0.01);
  group.add(nut);
  return group;
}

/** The part that steers with the wheel but doesn't roll: disc, caliper, duct, upright. */
export function buildBrake(materials: CarMaterials, width: number, side: number): THREE.Group {
  const group = new THREE.Group();
  const inner = -side * (width / 2);
  const disc = mesh(new THREE.CylinderGeometry(0.165, 0.165, 0.035, 32).rotateZ(Math.PI / 2), materials.brakeDisc);
  disc.position.x = -side * 0.02;
  group.add(disc);
  const caliper = mesh(new THREE.TorusGeometry(0.16, 0.035, 8, 16, 1.5).rotateY(Math.PI / 2), materials.gold);
  caliper.position.x = -side * 0.02;
  caliper.rotation.x = 0.7;
  group.add(caliper);
  const upright = mesh(new THREE.BoxGeometry(0.08, 0.3, 0.09), materials.carbon);
  upright.position.x = inner + side * 0.04;
  group.add(upright);
  const duct = mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.05, 32).rotateZ(Math.PI / 2), materials.carbon);
  duct.position.x = inner + side * 0.02;
  group.add(duct);
  const scoop = mesh(new THREE.BoxGeometry(0.07, 0.15, 0.13), materials.carbon);
  scoop.position.set(inner - side * 0.03, -0.02, 0.14);
  group.add(scoop);
  return group;
}
