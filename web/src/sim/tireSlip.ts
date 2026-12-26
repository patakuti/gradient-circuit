/**
 * How much the tires slide, for smoke and marks only -- never fed back into
 * sim/vehicle.ts, which has no notion of a locked or spinning wheel.
 *
 * Design ref: 02_design.md section 6.7.4. Compares the acceleration the
 * pedals ask for with the grip available at the current speed.
 */

import { lateralGripAt, type VehicleParams } from "./vehicle";

export interface TireSlip {
  front: number; // [0, 1]
  rear: number; // [0, 1]
}

/** Below this a tire merely works hard: no smoke, no marks. */
export const MIN_VISIBLE_SLIP = 0.06;

// Demand / grip ratios over which a tire goes from gripping to fully sliding.
const LOCKING = { start: 1.05, full: 1.7 };
const SPINNING = { start: 1.15, full: 2.0 };
const REAR_LOAD_SHARE = 0.6; // only the rear tires drive
const REAR_LOCKING = 0.45; // brake balance is to the front, so those lock first
const CORNERING_SLIP = 0.4; // understeer: the front tires scrub
const FULL_SLIP_SPEED = 4; // [m/s] a (nearly) stopped car slides nowhere

function ramp(value: number, { start, full }: { start: number; full: number }): number {
  return Math.min(1, Math.max(0, (value - start) / (full - start)));
}

/** @param cornering [0, 1] how far the car is beyond its cornering grip */
export function tireSlip(
  speed: number,
  throttle: number,
  brake: number,
  cornering: number,
  params: VehicleParams,
): TireSlip {
  const grip = lateralGripAt(speed, params);
  const moving = Math.min(1, speed / FULL_SLIP_SPEED);
  const locking = moving * ramp((brake * params.maxBrakeForce) / params.mass / grip, LOCKING);
  const driveForce = throttle * Math.min(params.maxTractionForce, params.maxPower / Math.max(speed, 1));
  const spinning = brake > 0 ? 0 : ramp(driveForce / params.mass / (grip * REAR_LOAD_SHARE), SPINNING);
  return {
    front: Math.max(locking, moving * cornering * CORNERING_SLIP),
    rear: Math.max(locking * REAR_LOCKING, spinning),
  };
}
