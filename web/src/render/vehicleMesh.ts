/**
 * The car: assembles the parts in render/vehicle/ (design 6.8, 6.8.3) and
 * exposes what main.ts animates. An original open-wheeler, not modeled on
 * any real team (requirement 2.2).
 *
 * Unlike `Camera.lookAt`, `Object3D.lookAt` -- what `main.ts` calls -- points
 * local **+Z** at the target, so the nose is at +Z and the rear wing at -Z.
 */

import * as THREE from "three";
import { createContactShadowTexture } from "./textures";
import { enableShadows } from "./scenery";
import { addBody } from "./vehicle/body";
import { bakeOcclusion } from "./vehicle/occlusion";
import { buildCockpit } from "./vehicle/cockpit";
import { createCarMaterials } from "./vehicle/materials";
import { Mirrors } from "./vehicle/mirrors";
import { mergeGroup, PartCollector } from "./vehicle/merge";
import { buildBrake, buildSpinning, FRONT_TIRE_WIDTH, REAR_TIRE_WIDTH, WHEEL_RADIUS } from "./vehicle/wheels";

export { WHEEL_RADIUS };

const ROLL_CENTER_HEIGHT = WHEEL_RADIUS; // chassis roll axis at axle height, display-only choice (design 6.8.2)
// Wheel centers; matches sim/'s wheelTrackHalf (kept in sync by hand, design 6.1).
const WHEEL_X = 0.94;
const WHEEL_Z = 1.75;

/** Car-local box around everything visible of the car, excluding the road under it (design 6.6.1's motion blur). */
export const VEHICLE_BOUNDS = new THREE.Box3(new THREE.Vector3(-1.16, 0.03, -2.8), new THREE.Vector3(1.16, 1.28, 2.85));

/** Where the tires touch the road, car-local: +x = left, +z = forward (render/tireMarks.ts, smoke). */
export const WHEEL_POSITIONS = [
  { x: WHEEL_X, z: WHEEL_Z, front: true, width: FRONT_TIRE_WIDTH },
  { x: -WHEEL_X, z: WHEEL_Z, front: true, width: FRONT_TIRE_WIDTH },
  { x: WHEEL_X, z: -WHEEL_Z, front: false, width: REAR_TIRE_WIDTH },
  { x: -WHEEL_X, z: -WHEEL_Z, front: false, width: REAR_TIRE_WIDTH },
];

/** What the car's moving parts show each frame. */
export interface VehicleDisplayState {
  steer: number; // -1..1, positive = left
  brake: number; // 0..1, as applied to the car
  rpmFraction: number; // engine speed / redline
  gear: number;
  speed: number; // [m/s]
  cockpitView: boolean;
  dt: number; // [s], 0 while paused
}

/** Handles returned by {@link buildVehicleMesh} for the parts `main.ts` animates per frame (design 6.8.1). */
export interface VehicleMeshHandles {
  group: THREE.Group;
  /** Parent of every non-wheel part, at the roll center. Rotate `.rotation.z` for the lateral-G body roll (design 6.8.2). */
  chassisRollPivot: THREE.Group;
  /** [left, right] front wheels. Rotate `.rotation.y` to the current steer angle. */
  frontSteerPivots: [THREE.Group, THREE.Group];
  /** [frontLeft, frontRight, rearLeft, rearRight]. Rotate `.rotation.x` for the rolling animation. */
  wheelAxles: [THREE.Group, THREE.Group, THREE.Group, THREE.Group];
  /** Scales how strongly the sky lights and reflects in the car (1 = open air, lower in tunnels, design 6.7.3). */
  setSkyLight(intensity: number): void;
  mirrors: Mirrors;
  /** Steering wheel, driver, brake glow and rear light (design 6.8.3). */
  update(state: VehicleDisplayState): void;
}

// Brakes heat up fast and cool slowly.
const BRAKE_HEAT_RATE = 3; // 1/s
const BRAKE_COOL_RATE = 0.8; // 1/s

// Wheel speed over which lettering and spokes turn into a blur.
const SPIN_BLUR_RAD_S = [12, 60] as const;

// Contact shadow (design 6.7.3): shadow maps only block the sun, so without
// this the ground right under the floor would still get full sky light.
const CONTACT_SHADOW_WIDTH = 2.5;
const CONTACT_SHADOW_LENGTH = 6;
const CONTACT_SHADOW_OPACITY = 0.7;
const CONTACT_SHADOW_HEIGHT = 0.02; // above the road, avoids z-fighting
// A tighter, darker one under each tire, which is what plants the car on
// the road where there is no sun shadow (shade, tunnels, Low quality).
const TIRE_SHADOW_MARGIN = 0.18;
const TIRE_SHADOW_LENGTH = 0.75;
const TIRE_SHADOW_OPACITY = 0.9;

/** @param tires ground positions of the four wheels */
function buildContactShadows(tires: { x: number; z: number; width: number }[]): THREE.Group {
  const group = new THREE.Group();
  const map = createContactShadowTexture();
  const add = (width: number, length: number, opacity: number, x: number, y: number, z: number) => {
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(width, length).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ map, transparent: true, opacity, depthWrite: false }),
    );
    mesh.position.set(x, y, z);
    group.add(mesh);
  };
  add(CONTACT_SHADOW_WIDTH, CONTACT_SHADOW_LENGTH, CONTACT_SHADOW_OPACITY, 0, CONTACT_SHADOW_HEIGHT, 0);
  for (const { x, z, width } of tires) {
    add(width + TIRE_SHADOW_MARGIN, TIRE_SHADOW_LENGTH, TIRE_SHADOW_OPACITY, x, CONTACT_SHADOW_HEIGHT + 0.005, z);
  }
  return group;
}

/** @param envMap prefiltered sky; set per material so tunnels can dim it for the car alone */
export function buildVehicleMesh(envMap: THREE.Texture): VehicleMeshHandles {
  const materials = createCarMaterials();
  const group = new THREE.Group();
  // Every part except the wheels sits under the chassis roll pivot, so the
  // lateral-G lean moves only the body while the wheels stay planted
  // (design 6.8.2, P25). The pivot is raised to the roll center and the
  // inner group lowered back, so parts keep their ground-based coordinates.
  const chassisRollPivot = new THREE.Group();
  chassisRollPivot.position.y = ROLL_CENTER_HEIGHT;
  group.add(chassisRollPivot);
  const chassis = new THREE.Group();
  chassis.position.y = -ROLL_CENTER_HEIGHT;
  chassisRollPivot.add(chassis);

  const collector = new PartCollector();
  addBody(collector.add, materials);
  const bodyMeshes = collector.meshes();
  bakeOcclusion(bodyMeshes);
  chassis.add(...bodyMeshes);
  const cockpit = buildCockpit(materials);
  const mirrors = new Mirrors(materials);
  chassis.add(cockpit.group, mirrors.group);

  const frontSteerPivots: THREE.Group[] = [];
  const wheelAxles = WHEEL_POSITIONS.map(({ x, z, front, width }) => {
    const side = Math.sign(x);
    // The pivot holds what steers (front) but doesn't roll; the axle inside it rolls.
    const pivot = new THREE.Group();
    pivot.position.set(x, WHEEL_RADIUS, z);
    const axle = mergeGroup(buildSpinning(materials, width, side));
    pivot.add(axle, mergeGroup(buildBrake(materials, width, side)));
    group.add(pivot);
    if (front) frontSteerPivots.push(pivot);
    return axle;
  });

  enableShadows(group);
  const litMaterials = new Set<THREE.MeshStandardMaterial>();
  group.traverse((object) => {
    if (!(object instanceof THREE.Mesh) || !(object.material instanceof THREE.MeshStandardMaterial)) return;
    litMaterials.add(object.material);
    if (object.material.transparent) object.castShadow = false; // lettering
  });
  for (const material of litMaterials) material.envMap = envMap;
  group.add(buildContactShadows(WHEEL_POSITIONS)); // after enableShadows(): it neither casts nor receives

  let brakeHeat = 0;
  return {
    group,
    mirrors,
    setSkyLight(intensity: number) {
      for (const material of litMaterials) material.envMapIntensity = intensity;
    },
    update({ steer, brake, rpmFraction, gear, speed, cockpitView, dt }) {
      cockpit.update({ steer, rpmFraction, gear, speed, dt });
      const blur = THREE.MathUtils.smoothstep(speed / WHEEL_RADIUS, ...SPIN_BLUR_RAD_S);
      materials.sidewall.opacity = 1 - blur;
      materials.spunSidewall.opacity = blur;
      materials.spunSpokes.opacity = blur * 0.55;
      cockpit.head.visible = !cockpitView;
      mirrors.setActive(cockpitView);
      materials.rearLight.emissiveIntensity = brake > 0.1 ? 1.6 : 0.1;
      const rate = brake > brakeHeat ? BRAKE_HEAT_RATE : BRAKE_COOL_RATE;
      brakeHeat += (brake - brakeHeat) * Math.min(1, rate * dt);
      materials.brakeDisc.emissiveIntensity = brakeHeat * 2;
    },
    chassisRollPivot,
    frontSteerPivots: [frontSteerPivots[0], frontSteerPivots[1]],
    wheelAxles: [wheelAxles[0], wheelAxles[1], wheelAxles[2], wheelAxles[3]],
  };
}
