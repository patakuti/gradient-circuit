/**
 * Tires, rims and brakes (design 6.8.3). Built around the origin with the
 * axle along x; `side` (+1 left, -1 right) is the outward direction.
 */

import * as THREE from "three";
import type { CarMaterials } from "./materials";

export const WHEEL_RADIUS = 0.36;
export const FRONT_TIRE_WIDTH = 0.28;
export const REAR_TIRE_WIDTH = 0.36;
const RIM_RADIUS = 0.235;
const SPOKES = 10;

type AddMesh = (material: THREE.Material, geometry: THREE.BufferGeometry) => void;

function builder(): { group: THREE.Group; add: AddMesh } {
  const group = new THREE.Group();
  return { group, add: (material, geometry) => group.add(new THREE.Mesh(geometry, material)) };
}

/** Surface of revolution around the axle through [radius, across] points; `side` mirrors it. */
function turned(points: [number, number][], side: number, segments = 56): THREE.BufferGeometry {
  const profile = points.map(([r, a]) => new THREE.Vector2(r, a * side));
  if (side < 0) profile.reverse(); // keeps the faces outward
  return new THREE.LatheGeometry(profile, segments).rotateZ(-Math.PI / 2);
}

/** A ring facing outward, at `across` from the middle of the wheel. */
function ringFace(inner: number, outer: number, across: number, side: number): THREE.BufferGeometry {
  return new THREE.RingGeometry(inner, outer, 64).rotateY((side * Math.PI) / 2).translate(side * across, 0, 0);
}

/** Forked spokes cut from one plate, dished toward the hub. */
function spokes(half: number, side: number): THREE.BufferGeometry {
  const plate = new THREE.Shape();
  plate.absarc(0, 0, RIM_RADIUS - 0.012, 0, Math.PI * 2);
  const polar = (r: number, a: number): [number, number] => [Math.cos(a) * r, Math.sin(a) * r];
  const pitch = (Math.PI * 2) / SPOKES;
  const window = (points: [number, number][]) => {
    const path = new THREE.Path();
    points.forEach(([r, a], i) => (i === 0 ? path.moveTo(...polar(r, a)) : path.lineTo(...polar(r, a))));
    path.closePath();
    plate.holes.push(path);
  };
  for (let i = 0; i < SPOKES; i++) {
    const a = i * pitch;
    // Between two spokes, and the smaller opening inside each fork.
    window([[0.075, a - 0.05], [0.13, a - 0.17], [0.208, a - 0.165], [0.211, a], [0.208, a + 0.165], [0.13, a + 0.17], [0.075, a + 0.05]]);
    window([[0.155, a + pitch / 2], [0.209, a + pitch / 2 - 0.075], [0.209, a + pitch / 2 + 0.075]]);
  }
  const geometry = new THREE.ExtrudeGeometry(plate, {
    depth: 0.014,
    bevelEnabled: true,
    bevelThickness: 0.004,
    bevelSize: 0.003,
    bevelSegments: 1,
    curveSegments: 40,
  });
  const position = geometry.getAttribute("position");
  for (let i = 0; i < position.count; i++) {
    const r = Math.hypot(position.getX(i), position.getY(i)) / RIM_RADIUS;
    position.setZ(i, position.getZ(i) - 0.045 * (1 - r) ** 1.3);
  }
  geometry.computeVertexNormals();
  return geometry.rotateY((side * Math.PI) / 2).translate(side * (half - 0.04), 0, 0);
}

/** The part of a wheel that rolls. */
export function buildSpinning(materials: CarMaterials, width: number, side: number): THREE.Group {
  const { group, add } = builder();
  const half = width / 2;
  const shoulder: [number, number][] = [
    [RIM_RADIUS - 0.004, half - 0.028],
    [RIM_RADIUS + 0.012, half - 0.01],
    [0.275, half],
    [0.305, half - 0.001],
    [0.33, half - 0.009],
    [0.346, half - 0.022],
    [0.355, half - 0.042],
    [WHEEL_RADIUS, half - 0.075],
  ];
  const profile: [number, number][] = [
    ...shoulder.map(([r, a]): [number, number] => [r, -a]),
    ...[...shoulder].reverse(),
  ];
  add(materials.rubber, turned(profile, 1, 72));

  // The bulge of the sidewall stays under the printed ring.
  add(materials.sidewall, ringFace(RIM_RADIUS + 0.004, 0.345, half + 0.002, side));
  add(materials.spunSidewall, ringFace(RIM_RADIUS + 0.004, 0.345, half + 0.003, side));

  // Barrel with a flange, open toward the brake.
  add(materials.rim, turned([[RIM_RADIUS - 0.03, -half + 0.03], [RIM_RADIUS - 0.022, half - 0.06], [RIM_RADIUS - 0.014, half - 0.03]].map(
    ([r, a]): [number, number] => [r, a]).reverse(), side));
  add(materials.gold, turned([[RIM_RADIUS - 0.016, half - 0.03], [RIM_RADIUS - 0.012, half - 0.014], [RIM_RADIUS - 0.002, half - 0.011], [RIM_RADIUS + 0.003, half - 0.02]].reverse() as [number, number][], side));
  add(materials.rim, spokes(half, side));
  add(materials.spunSpokes, ringFace(0.07, RIM_RADIUS - 0.012, half - 0.016, side));

  // Hub and center nut: red on the left of the car, blue on the right.
  add(materials.metal, turned([[0.074, half - 0.085], [0.07, half - 0.05], [0.05, half - 0.04], [0.036, half - 0.04]].reverse() as [number, number][], side, 32));
  const nut = new THREE.CylinderGeometry(0.026, 0.036, 0.05, 6).rotateZ((-side * Math.PI) / 2);
  add(side > 0 ? materials.red : materials.navy, nut.translate(side * (half - 0.022), 0, 0));
  // Tire valve: one off-center detail that shows the wheel turning.
  add(materials.gold, new THREE.CylinderGeometry(0.004, 0.004, 0.03, 8).rotateZ(Math.PI / 2).translate(side * (half - 0.012), RIM_RADIUS - 0.024, 0));
  return group;
}

/** The part that steers with the wheel but doesn't roll: disc, caliper, drum, scoop. */
export function buildBrake(materials: CarMaterials, width: number, side: number): THREE.Group {
  const { group, add } = builder();
  const inner = width / 2 - 0.02; // the wheel's inboard face
  add(materials.brakeDisc, new THREE.CylinderGeometry(0.172, 0.172, 0.034, 48).rotateZ(Math.PI / 2));
  add(materials.black, new THREE.CylinderGeometry(0.085, 0.085, 0.04, 32).rotateZ(Math.PI / 2));
  const caliper = new THREE.TorusGeometry(0.158, 0.034, 10, 20, 1.25).rotateY(Math.PI / 2).rotateX(0.5);
  add(materials.gold, caliper);
  // Carbon drum closing the inboard side.
  add(materials.carbon, turned([[0.19, 0.02], [0.2, -inner], [0.17, -inner - 0.018], [0.06, -inner - 0.024], [0, -inner - 0.024]].reverse() as [number, number][], side, 40));
  add(materials.carbon, new THREE.BoxGeometry(0.06, 0.34, 0.075).translate(-side * (inner + 0.015), -0.005, 0));
  // Cooling scoop, open at the front.
  const scoop = new THREE.BoxGeometry(0.075, 0.19, 0.16).translate(-side * (inner + 0.045), 0.0, 0.13);
  add(materials.carbon, scoop);
  add(materials.black, new THREE.PlaneGeometry(0.06, 0.17).translate(-side * (inner + 0.045), 0.0, 0.2115));
  for (const y of [-0.045, 0, 0.045]) {
    add(materials.metal, new THREE.BoxGeometry(0.06, 0.004, 0.012).translate(-side * (inner + 0.045), y, 0.212));
  }
  return group;
}
