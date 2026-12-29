/**
 * Sense of speed: a wider field of view and a slight camera shake, layered
 * on top of whatever the active rig decided.
 *
 * Design ref: 02_design.md section 6.6.1. Deliberately subtle -- earlier
 * camera changes caused motion sickness -- and it never alters the relation
 * between the camera's heading and the car's. Switched off, the camera is
 * exactly what the rig produced.
 */

import * as THREE from "three";

export const BASE_FOV_DEG = 70;
const FOV_GAIN_DEG = 9;
export const MAX_FOV_DEG = BASE_FOV_DEG + FOV_GAIN_DEG;
const REF_SPEED = 85; // [m/s] ~306 km/h: full effect
const FOV_TIME_CONSTANT_S = 0.4;
const SHAKE_TIME_CONSTANT_S = 0.08;

const DEG = Math.PI / 180;
// Peak-ish amplitudes at shake level 1.
const SHAKE_ANGLE = 0.22 * DEG;
const SHAKE_HEIGHT_M = 0.012;
const LEVEL_ROAD = 0.22; // at REF_SPEED
const LEVEL_CURB = 1.0;
const LEVEL_GRASS = 0.8;
const LEVEL_WALL = 1.2;
const SURFACE_REF_SPEED = 25; // [m/s] curb/grass/wall shake reaches full strength here

export interface SpeedEffectsState {
  speed: number; // [m/s]
  onCurb: boolean;
  onLoose: boolean; // grass or gravel
  wallContact: boolean;
}

/** Smooth pseudo-random wave in about [-1, 1]: incommensurate sines never visibly repeat. */
function wave(t: number, seed: number): number {
  return (
    0.5 * Math.sin(2 * Math.PI * 7.3 * t + seed) +
    0.3 * Math.sin(2 * Math.PI * 11.9 * t + seed * 2.7) +
    0.2 * Math.sin(2 * Math.PI * 17.1 * t + seed * 5.1)
  );
}

export class SpeedEffects {
  enabled = true;
  private fov = BASE_FOV_DEG;
  private shake = 0;
  private time = 0;

  /** Call right after the rig has placed the camera. `dt` = 0 freezes the effect (paused). */
  apply(camera: THREE.PerspectiveCamera, state: SpeedEffectsState, dt: number): void {
    const speedFrac = Math.min(1, state.speed / REF_SPEED);
    this.fov += (BASE_FOV_DEG + FOV_GAIN_DEG * speedFrac ** 2 - this.fov) * (1 - Math.exp(-dt / FOV_TIME_CONSTANT_S));

    const surface = Math.max(
      state.onCurb ? LEVEL_CURB : 0,
      state.onLoose ? LEVEL_GRASS : 0,
      state.wallContact ? LEVEL_WALL : 0,
    );
    const target = Math.max(LEVEL_ROAD * speedFrac ** 2, surface * Math.min(1, state.speed / SURFACE_REF_SPEED));
    this.shake += (target - this.shake) * (1 - Math.exp(-dt / SHAKE_TIME_CONSTANT_S));
    this.time += dt;

    const fov = this.enabled ? this.fov : BASE_FOV_DEG;
    if (camera.fov !== fov) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    if (!this.enabled) return;
    camera.position.y += SHAKE_HEIGHT_M * this.shake * wave(this.time, 1.3);
    camera.rotateX(SHAKE_ANGLE * this.shake * wave(this.time, 4.1));
    camera.rotateZ(SHAKE_ANGLE * 0.7 * this.shake * wave(this.time, 8.6));
  }
}
