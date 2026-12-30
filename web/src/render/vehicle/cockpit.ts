/**
 * The driver and the steering wheel (design 6.8.3).
 */

import * as THREE from "three";
import { strut } from "./loft";
import type { CarMaterials } from "./materials";
import { mergeGroup } from "./merge";

/** Steering wheel turn for full lock [rad]. */
const WHEEL_LOCK_RAD = 1.0;
const HAND_X = 0.158; // on the grips
const HEAD_TURN_RAD = 0.45;
const SHIFT_LIGHTS = 12;
/** The first shift light comes on at this share of the redline. */
const FIRST_LIGHT = 0.6;
const DISPLAY_INTERVAL_S = 0.1;

export interface CockpitState {
  steer: number; // -1..1, positive = left
  rpmFraction: number; // engine speed / redline
  gear: number;
  speed: number; // [m/s]
  dt: number; // [s]
}

export interface Cockpit {
  /** Head and helmet; hidden in the cockpit view, where the camera is inside. */
  head: THREE.Group;
  group: THREE.Group;
  update(state: CockpitState): void;
}

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

function buildHead(materials: CarMaterials): THREE.Group {
  const head = new THREE.Group();
  const add = (material: THREE.Material, geometry: THREE.BufferGeometry) => head.add(new THREE.Mesh(geometry, material));
  // Shell: a sphere stretched rearward, with a chin.
  const shape = (geometry: THREE.BufferGeometry) => {
    const position = geometry.getAttribute("position");
    for (let i = 0; i < position.count; i++) {
      const [x, y, z] = [position.getX(i), position.getY(i), position.getZ(i)];
      const chin = Math.max(0, -y) * Math.max(0, z) * 2.2;
      position.setXYZ(i, x * (y < 0 ? 0.92 : 0.95), Math.max(y, -0.115) * 1.02, z * (z < 0 ? 1.14 : 1.05) + chin);
    }
    geometry.computeVertexNormals();
    return geometry;
  };
  add(materials.helmet, shape(new THREE.SphereGeometry(0.15, 48, 32)));
  // SphereGeometry's +z is at a quarter turn.
  add(materials.visor, shape(new THREE.SphereGeometry(0.1535, 40, 10, Math.PI * 0.1, Math.PI * 0.8, Math.PI * 0.39, Math.PI * 0.17)));
  add(materials.gold, new THREE.CylinderGeometry(0.012, 0.012, 0.31, 12).rotateZ(Math.PI / 2).translate(0, 0.005, 0.01));
  // Small spoiler at the back, and the neck.
  add(materials.carbon, new THREE.BoxGeometry(0.15, 0.008, 0.05).rotateX(0.25).translate(0, 0.085, -0.15));
  add(materials.suit, new THREE.CylinderGeometry(0.075, 0.09, 0.12, 20).translate(0, -0.15, -0.01));
  mergeGroup(head);
  head.position.set(0, 0.885, -0.25);
  return head;
}

/** A gloved hand closed around an upright grip at the origin, seen from the driver's side (-z). */
function addHand(add: (material: THREE.Material, geometry: THREE.BufferGeometry) => void, materials: CarMaterials, side: number): void {
  const at = (x: number, y: number, z: number) => v(side * (HAND_X + x), y, z);
  // Back of the hand, outside the grip.
  add(materials.glove, new THREE.SphereGeometry(1, 20, 14).scale(0.024, 0.05, 0.036).translate(side * (HAND_X + 0.022), 0.002, -0.012));
  for (let i = 0; i < 4; i++) {
    // Each finger bends around the front of the grip and back toward the center.
    const y = 0.034 - i * 0.021;
    const finger = new THREE.CatmullRomCurve3([at(0.026, y, 0.008), at(0.012, y, 0.032), at(-0.014, y - 0.002, 0.03), at(-0.028, y - 0.003, 0.01)]);
    add(materials.glove, new THREE.TubeGeometry(finger, 12, 0.0105, 8));
    add(materials.glove, new THREE.SphereGeometry(0.0105, 8, 8).translate(side * (HAND_X - 0.028), y - 0.003, 0.01));
  }
  const thumb = new THREE.CatmullRomCurve3([at(0.018, 0.012, -0.034), at(-0.006, 0.03, -0.036), at(-0.03, 0.042, -0.026)]);
  add(materials.glove, new THREE.TubeGeometry(thumb, 10, 0.012, 8));
  add(materials.glove, new THREE.SphereGeometry(0.012, 8, 8).translate(side * (HAND_X - 0.03), 0.042, -0.026));
  // Knuckle pad and cuff.
  add(materials.belt, new THREE.SphereGeometry(1, 14, 10).scale(0.012, 0.034, 0.024).translate(side * (HAND_X + 0.038), 0.004, -0.012));
  add(materials.belt, strut(at(0.02, -0.03, -0.035), at(0.026, -0.055, -0.06), 0.031));
}

function buildSteeringWheel(materials: CarMaterials): { wheel: THREE.Group; lights: THREE.Mesh[]; display: Display } {
  const wheel = new THREE.Group();
  const add = (material: THREE.Material, geometry: THREE.BufferGeometry) => wheel.add(new THREE.Mesh(geometry, material));

  // Center body: wide at the top, waisted below, with cut-outs left for the hands.
  const body = new THREE.Shape();
  body.moveTo(-0.115, 0.068);
  body.lineTo(0.115, 0.068);
  body.quadraticCurveTo(0.142, 0.066, 0.146, 0.05);
  body.lineTo(0.118, 0.034);
  body.lineTo(0.11, -0.03);
  body.lineTo(0.135, -0.055);
  body.quadraticCurveTo(0.12, -0.08, 0.08, -0.082);
  body.lineTo(-0.08, -0.082);
  body.quadraticCurveTo(-0.12, -0.08, -0.135, -0.055);
  body.lineTo(-0.11, -0.03);
  body.lineTo(-0.118, 0.034);
  body.lineTo(-0.146, 0.05);
  body.quadraticCurveTo(-0.142, 0.066, -0.115, 0.068);
  add(materials.carbon, new THREE.ExtrudeGeometry(body, { depth: 0.018, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 2 }).translate(0, 0, -0.009));
  for (const side of [-1, 1]) {
    const grip = new THREE.CatmullRomCurve3([v(side * 0.135, 0.054, 0), v(side * 0.156, 0.045, 0), v(side * HAND_X, 0, 0), v(side * 0.154, -0.045, 0), v(side * 0.128, -0.062, 0)]);
    add(materials.black, new THREE.TubeGeometry(grip, 28, 0.0165, 12));
    addHand(add, materials, side);
    // Shift paddle behind the wheel.
    add(materials.metal, new THREE.BoxGeometry(0.06, 0.05, 0.004).translate(side * 0.1, 0.005, 0.035));
  }

  // Everything below sits on the face toward the driver (-z).
  const FACE = -0.0135;
  add(materials.black, new THREE.BoxGeometry(0.122, 0.07, 0.004).translate(0, 0.012, FACE));
  const button = (x: number, y: number, r: number, material: THREE.Material) => {
    add(materials.black, new THREE.CylinderGeometry(r * 1.35, r * 1.35, 0.004, 16).rotateX(Math.PI / 2).translate(x, y, FACE));
    add(material, new THREE.CylinderGeometry(r * 0.85, r, 0.01, 16).rotateX(Math.PI / 2).translate(x, y, FACE - 0.004));
  };
  const face: [number, number, number, THREE.Material][] = [
    [0.083, 0.045, 0.0075, materials.red],
    [-0.083, 0.045, 0.0075, materials.white],
    [0.083, 0.02, 0.0065, materials.navy],
    [-0.083, 0.02, 0.0065, materials.gold],
    [0.083, -0.005, 0.0065, materials.white],
    [-0.083, -0.005, 0.0065, materials.belt],
    [0.105, 0.052, 0.006, materials.gold],
    [-0.105, 0.052, 0.006, materials.navy],
  ];
  for (const args of face) button(...args);
  for (const [x, y, r, material] of [[-0.055, -0.052, 0.014, materials.red], [0, -0.056, 0.014, materials.gold], [0.055, -0.052, 0.014, materials.white]] as const) {
    // Rotary switches, with a pointer.
    button(x, y, r, materials.metal);
    add(material, new THREE.BoxGeometry(0.004, r * 1.5, 0.004).rotateZ(x * 9).translate(x, y, FACE - 0.011));
  }
  add(materials.metal, strut(v(0, -0.01, 0.01), v(0, -0.01, 0.22), 0.022)); // column
  mergeGroup(wheel);

  const display = new Display();
  display.mesh.position.set(0, 0.008, FACE - 0.003);
  wheel.add(display.mesh);

  const lights: THREE.Mesh[] = []; // switched one by one, so not merged
  for (let i = 0; i < SHIFT_LIGHTS; i++) {
    const color = i < 4 ? 0x22ff55 : i < 8 ? 0xff2a1a : 0x3a6bff;
    const light = new THREE.Mesh(new THREE.CircleGeometry(0.0036, 10).rotateY(Math.PI), new THREE.MeshBasicMaterial({ color }));
    // +x is the driver's left: the row fills from left to right.
    light.position.set(((SHIFT_LIGHTS - 1) / 2 - i) * 0.0096, 0.056, FACE - 0.003);
    wheel.add(light);
    lights.push(light);
  }
  return { wheel, lights, display };
}

/** The screen on the steering wheel: gear, speed and a revs bar. */
class Display {
  readonly mesh: THREE.Mesh;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly map: THREE.CanvasTexture;
  private shown = "";

  constructor() {
    const element = document.createElement("canvas");
    element.width = 256;
    element.height = 136;
    const ctx = element.getContext("2d");
    if (!ctx) throw new Error("2D canvas context unavailable");
    this.ctx = ctx;
    this.map = new THREE.CanvasTexture(element);
    this.map.colorSpace = THREE.SRGBColorSpace;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.113, 0.06).rotateY(Math.PI), new THREE.MeshBasicMaterial({ map: this.map }));
  }

  show(gear: number, kmh: number, rpmFraction: number): void {
    const bar = Math.round(THREE.MathUtils.clamp(rpmFraction, 0, 1) * 24);
    const key = `${gear} ${kmh} ${bar}`;
    if (key === this.shown) return;
    this.shown = key;
    const { ctx } = this;
    ctx.fillStyle = "#05080c";
    ctx.fillRect(0, 0, 256, 136);
    for (let i = 0; i < 24; i++) {
      ctx.fillStyle = i >= bar ? "#1a222c" : i < 15 ? "#2ee56b" : i < 20 ? "#ffb21c" : "#ff3b2a";
      ctx.fillRect(6 + i * 10.2, 6, 8, 14);
    }
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#ffffff";
    ctx.font = "900 92px sans-serif";
    ctx.fillText(String(gear), 128, 84);
    ctx.font = "700 36px sans-serif";
    ctx.fillText(String(kmh), 44, 62);
    ctx.fillStyle = "#7f8b99";
    ctx.font = "700 18px sans-serif";
    ctx.fillText("km/h", 44, 92);
    ctx.fillText("GRADIENT", 208, 116, 84);
    ctx.fillStyle = "#e3bd1c";
    ctx.font = "700 30px sans-serif";
    ctx.fillText("MAP 5", 210, 62, 80);
    this.map.needsUpdate = true;
  }
}

export function buildCockpit(materials: CarMaterials): Cockpit {
  const group = new THREE.Group();
  const head = buildHead(materials);

  const body = new THREE.Group();
  const add = (material: THREE.Material, geometry: THREE.BufferGeometry) => body.add(new THREE.Mesh(geometry, material));
  add(materials.suit, new THREE.SphereGeometry(1, 28, 18).scale(0.235, 0.12, 0.16).translate(0, 0.655, -0.28));
  add(materials.black, new THREE.TorusGeometry(0.115, 0.03, 10, 24, Math.PI).rotateX(Math.PI / 2).rotateY(Math.PI).translate(0, 0.76, -0.27)); // head restraint
  const forearms = [-1, 1].map((side) => {
    const elbow = v(side * 0.245, 0.62, 0.16);
    add(materials.suit, strut(v(side * 0.2, 0.67, -0.24), elbow, 0.056));
    add(materials.suit, new THREE.SphereGeometry(0.054, 16, 12).translate(elbow.x, elbow.y, elbow.z));
    // Shoulder belts.
    const belt = new THREE.CatmullRomCurve3([v(side * 0.08, 0.76, -0.4), v(side * 0.085, 0.785, -0.29), v(side * 0.075, 0.755, -0.17), v(side * 0.05, 0.66, -0.08)]);
    add(materials.belt, new THREE.TubeGeometry(belt, 20, 0.02, 8));

    // 1 m long from its origin along +z; update() aims and scales it to the wrist.
    const sleeve = new THREE.CylinderGeometry(0.031, 0.05, 1, 20, 6).rotateX(Math.PI / 2).translate(0, 0, 0.5);
    const mesh = new THREE.Mesh(sleeve, materials.suit);
    const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.0375, 0.0405, 0.12, 20, 1, true).rotateX(Math.PI / 2).translate(0, 0, 0.7), materials.belt);
    mesh.add(stripe);
    mesh.position.copy(elbow);
    group.add(mesh);
    return { mesh, wrist: v(side * (HAND_X + 0.026), -0.052, -0.058) };
  });
  group.add(mergeGroup(body), head);

  const { wheel, lights, display } = buildSteeringWheel(materials);
  const column = new THREE.Group(); // tilts the wheel's face up toward the eyes
  column.position.set(0, 0.75, 0.62);
  column.rotation.x = 0.42;
  column.add(wheel);
  group.add(column);

  const forward = v(0, 0, 1);
  const reach = v(0, 0, 0);
  let sinceDisplay = Infinity;
  return {
    head,
    group,
    update({ steer, rpmFraction, gear, speed, dt }) {
      wheel.rotation.z = -steer * WHEEL_LOCK_RAD;
      for (const { mesh, wrist } of forearms) {
        reach.copy(wrist).applyEuler(wheel.rotation).applyEuler(column.rotation).add(column.position).sub(mesh.position);
        mesh.scale.z = reach.length();
        mesh.quaternion.setFromUnitVectors(forward, reach.normalize());
      }
      head.rotation.y = steer * HEAD_TURN_RAD;
      const lit = Math.ceil(((rpmFraction - FIRST_LIGHT) / (1 - FIRST_LIGHT)) * SHIFT_LIGHTS);
      lights.forEach((light, i) => (light.visible = i < lit));
      sinceDisplay += dt;
      if (sinceDisplay >= DISPLAY_INTERVAL_S) {
        sinceDisplay = 0;
        display.show(gear, Math.round(speed * 3.6), rpmFraction);
      }
    },
  };
}
