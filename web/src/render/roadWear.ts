/**
 * How heavily each part of the course is used: where cars brake, corner and
 * accelerate. Drives how dark the rubbered line is (render/trackMesh.ts) and
 * where old tire marks lie (render/tireMarks.ts).
 *
 * Design ref: 02_design.md section 6.7.4. Plain computation, no `three`.
 */

import type { Track } from "../sim/track";
import type { VehicleParams } from "../sim/vehicle";
import { cornerGripSpeed } from "../sim/autopilot";

const SLOPE_HALF_WINDOW = 5; // [samples] for the speed profile's derivative
const SMOOTH_HALF_WINDOW = 12; // [samples] rubber builds up gradually along the track
const FALLBACK_TOP_SPEED = 85; // [m/s] where the course has no reference lap
const BASE_RUBBER = 0.3; // even straights carry some
const FULL_RUBBER_ACCEL = 38; // [m/s^2] combined tire load that counts as fully rubbered in
const BRAKING_ZONE_ACCEL = 7; // [m/s^2] beyond what drag alone does
const TRACTION_ZONE_ACCEL = 6; // [m/s^2]
const TRACTION_ZONE_MAX_SPEED = 45; // [m/s]
const MIN_ZONE_M = 15;

export interface Zone {
  sStart: number; // [m]
  sEnd: number; // [m]
}

export interface RoadWear {
  /** [0, 1] per track sample. */
  rubber: Float32Array;
  brakingZones: Zone[];
  /** Exits of slow corners, where the rear tires spin up. */
  tractionZones: Zone[];
}

function zonesWhere(track: Track, inside: (i: number) => boolean): Zone[] {
  const zones: Zone[] = [];
  let start = -1;
  for (let i = 0; i <= track.count; i++) {
    const on = i < track.count && inside(i);
    if (on && start < 0) start = i;
    if (!on && start >= 0) {
      if ((i - start) * track.ds >= MIN_ZONE_M) zones.push({ sStart: start * track.ds, sEnd: i * track.ds });
      start = -1;
    }
  }
  return zones;
}

export function computeRoadWear(track: Track, params: VehicleParams): RoadWear {
  const n = track.count;
  const speed = new Float32Array(n);
  const lateral = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const sample = track.sampleAt(i * track.ds);
    speed[i] = Math.min(sample.referenceSpeed, cornerGripSpeed(sample.curvature, 1, params), FALLBACK_TOP_SPEED);
    lateral[i] = speed[i] ** 2 * Math.abs(sample.curvature);
  }

  // Tire force only: slowing down by drag leaves no rubber.
  const longitudinal = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const ahead = speed[(i + SLOPE_HALF_WINDOW) % n];
    const behind = speed[(i - SLOPE_HALF_WINDOW + n) % n];
    const accel = (ahead ** 2 - behind ** 2) / (4 * SLOPE_HALF_WINDOW * track.ds);
    longitudinal[i] = accel + (params.dragFactor / params.mass) * speed[i] ** 2;
  }

  const rubber = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    for (let k = -SMOOTH_HALF_WINDOW; k <= SMOOTH_HALF_WINDOW; k++) {
      const j = (i + k + n) % n;
      sum += Math.min(1, Math.hypot(longitudinal[j], lateral[j]) / FULL_RUBBER_ACCEL);
    }
    rubber[i] = BASE_RUBBER + (1 - BASE_RUBBER) * (sum / (2 * SMOOTH_HALF_WINDOW + 1));
  }

  return {
    rubber,
    brakingZones: zonesWhere(track, (i) => longitudinal[i] < -BRAKING_ZONE_ACCEL),
    tractionZones: zonesWhere(
      track,
      (i) => longitudinal[i] > TRACTION_ZONE_ACCEL && speed[i] < TRACTION_ZONE_MAX_SPEED,
    ),
  };
}
