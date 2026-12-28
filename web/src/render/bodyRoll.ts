/**
 * Display-only body roll (design 6.8.2). Pure functions, no `three` or
 * `sim/` imports -- main.ts computes every value passed in (design 6.1).
 *
 * Two separate rolls, since they move different parts of the car (P25):
 * - chassis roll (lateral G): only the sprung body leans, around the roll
 *   center; the wheels stay planted and upright.
 * - curb roll: the whole car, wheels included, tilts around the contact
 *   line of the wheels that are *not* on the curb, so those stay on the road.
 *
 * Sign convention: positive roll = the car's left side rises (leans right).
 * With `Object3D.lookAt` (+Z forward, +Y up, so +X is the car's left),
 * that is exactly `rotateZ(+roll)`.
 */

const DEG = Math.PI / 180;

// Feel-tuned placeholders, adjusted by real-play confirmation (design 6.8.2).
const ROLL_PER_G = 0.7 * DEG; // [rad/g] lean toward the outside of the turn
const MAX_CHASSIS_ROLL = 5 * DEG; // [rad] cap on the lateral-G lean
const CURB_ROLL_PER_M = (3 * DEG) / 0.05; // [rad/m] lift on the side that's on a curb this much higher (exaggerated: it has to show)
const MAX_CURB_ROLL = 4.5 * DEG; // [rad] sausage curbs
const CURB_ROLL_TIME_CONSTANT_S = 0.1; // [s] keeps the angle from jumping on curb entry/exit
// [s] slower than the curb roll, like a real suspension: filters the few-Hz
// lateral-G ripple the autopilot picks up from ~5 mm wiggles in the course
// centerline, while corners keep ~99% of their lean (P26, measured).
const CHASSIS_ROLL_TIME_CONSTANT_S = 0.2;
const GRAVITY = 9.81; // [m/s^2] only converts lateral acceleration into g

/**
 * Chassis-only lean from lateral G.
 * @param lateralAccel [m/s^2], positive = left turn (sim/vehicle.ts's `lateralAccel`)
 */
export function targetChassisRoll(lateralAccel: number): number {
  // Left turn (lateralAccel > 0) leans the body right = left side up = +roll.
  const roll = ROLL_PER_G * (lateralAccel / GRAVITY);
  return Math.min(MAX_CHASSIS_ROLL, Math.max(-MAX_CHASSIS_ROLL, roll));
}

/**
 * Whole-car tilt from riding a curb.
 * @param leftHeight [m] how far the left-hand wheels are lifted above the road
 * @param rightHeight [m] the same for the right-hand wheels
 */
export function targetCurbRoll(leftHeight: number, rightHeight: number): number {
  // Wheels riding up on a curb lift that side: left = +roll, right = -roll
  // (both sides equally high cancel out).
  const roll = (leftHeight - rightHeight) * CURB_ROLL_PER_M;
  return Math.min(MAX_CURB_ROLL, Math.max(-MAX_CURB_ROLL, roll));
}

/**
 * Local X of the curb roll's pivot: the contact line of the side that stays
 * down. Flips side only as `curbRoll` passes through 0, so the car's
 * position stays continuous while the angle is smoothed.
 * @param wheelTrackHalf [m] centerline-to-wheel distance (sim/vehicleParams.ts)
 */
export function curbRollPivotX(curbRoll: number, wheelTrackHalf: number): number {
  return curbRoll > 0 ? -wheelTrackHalf : wheelTrackHalf;
}

/** Frame-rate-independent smoothing of the chassis roll toward `target`. */
export function smoothChassisRoll(current: number, target: number, dt: number): number {
  return approach(current, target, dt, CHASSIS_ROLL_TIME_CONSTANT_S);
}

/** Frame-rate-independent smoothing of the curb roll toward `target`. */
export function smoothCurbRoll(current: number, target: number, dt: number): number {
  return approach(current, target, dt, CURB_ROLL_TIME_CONSTANT_S);
}

/** Exponential approach of `current` toward `target` with time constant `tau`. */
function approach(current: number, target: number, dt: number, tau: number): number {
  return current + (target - current) * (1 - Math.exp(-dt / tau));
}
