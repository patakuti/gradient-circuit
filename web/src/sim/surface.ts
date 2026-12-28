/**
 * Off-course surface model: which road-edge band the vehicle's current
 * lateral offset falls in, and the grip/rolling multipliers + wall
 * boundary that follow from it (design 6.13). Three.js-independent, like
 * sim/vehicle.ts and sim/track.ts.
 *
 * render/placement.ts and render/circuitScenery.ts read `barrierOffsetAt()`/
 * `bandWidth()` from here too, so the visible edge (curb/grass/wall) and
 * the physical one stepVehicle() stops the car at can never drift apart
 * (design 6.13.3, acceptance criterion #19).
 */

import type { CourseKind } from "../course/catalog";
import type { StreetCurb } from "../course/curbs";
import type { TrackSample } from "./track";
import type { SurfaceState } from "./vehicle";

export type SurfaceKind = "asphalt" | "curb" | "grass" | "wall";

/** A band of off-road surface, from the paved edge outward. */
export interface SurfaceBand {
  kind: Exclude<SurfaceKind, "wall">;
  width: number; // [m]
  height: number; // [m] above the road
  gripFactor: number; // [-] 1.0 = asphalt
  rollingFactor: number; // [-] 1.0 = asphalt
}

/** The curb all the way around a permanent circuit (design 6.13.2). Shared with render/curb.ts. */
export const CURB_BAND: SurfaceBand = { kind: "curb", width: 0.6, height: 0.05, gripFactor: 0.85, rollingFactor: 1.5 };

/** A sausage curb unsettles the car more than a normal one. */
const HUMP_GRIP = { gripFactor: 0.75, rollingFactor: 2 };

/**
 * Band layout per course kind (design 6.13.2, requirement 4.7.2/4.7.3).
 * `street` (Monaco) has no runoff by default -- the wall sits right at the
 * paved edge, matching the real circuit -- except around the curbs of
 * single corners, handled by `bandsAt()` below (design 6.13.6, P37). `circuit`
 * (Suzuka) reuses the widths P11's render/circuitScenery.ts originally
 * hardcoded (design 6.13.2). Grip/rolling values are tuning constants
 * pending real-play confirmation (same status as sim/vehicleParams.ts's
 * steering constants, design 6.3.7).
 */
export const SURFACE_LAYOUT: Record<CourseKind, SurfaceBand[]> = {
  street: [],
  circuit: [CURB_BAND, { kind: "grass", width: 6.0, height: 0, gripFactor: 0.35, rollingFactor: 4.0 }],
};

function totalBandWidth(bands: SurfaceBand[]): number {
  return bands.reduce((sum, band) => sum + band.width, 0);
}

const TAPER_M = 4; // a street curb narrows to a point and sinks into the road over this length
const FLARE_M = 12; // the barrier swings out over this length before a street curb, and back after it
const HUMP_END_M = 1.2; // rounded ends of a sausage curb

function smooth01(x: number): number {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
}

/** Cross-section of a street curb at `s` (design 6.13.6): what the car feels and what render/streetCurbs.ts draws. */
export interface CurbShape {
  width: number; // [m]
  height: number; // [m] of its flat top and of the ground behind it
  humpWidth: number; // [m] sausage curb behind the flat top; 0 where there is none
  humpHeight: number; // [m] above the flat top
}

export function curbShapeAt(curb: StreetCurb, s: number): CurbShape {
  const taper = smooth01(Math.min(s - curb.sStart, curb.sEnd - s) / TAPER_M);
  let hump = 0;
  if (curb.hump) {
    const fromEnd = Math.min(1, Math.max(0, Math.min(s - curb.hump.sStart, curb.hump.sEnd - s) / HUMP_END_M));
    hump = Math.sqrt(1 - (1 - fromEnd) ** 2);
  }
  return {
    width: curb.width * taper,
    height: curb.height * taper,
    humpWidth: (curb.hump?.width ?? 0) * hump,
    humpHeight: (curb.hump?.height ?? 0) * hump,
  };
}

/**
 * How far the barrier stands back from the paved edge for the sake of the
 * curbs on `side`: the full depth alongside a curb, easing in and out around
 * it. Neighbors' flares add up, so the barrier doesn't pinch in between them.
 */
function flareAt(s: number, side: "left" | "right", curbs: StreetCurb[]): number {
  let sum = 0;
  let deepest = 0;
  for (const curb of curbs) {
    if (curb.side !== side) continue;
    const share = smooth01(1 - Math.max(curb.sStart - s, s - curb.sEnd, 0) / FLARE_M);
    if (share === 0) continue;
    const depth = (curb.gap ?? 0) + curb.width + (curb.hump?.width ?? 0) + curb.room;
    sum += share * depth;
    deepest = Math.max(deepest, depth);
  }
  return Math.min(sum, deepest);
}

/**
 * The band layout to use at this specific point. `circuit` always uses its
 * fixed layout. `street` has none, except around `curbs` (course/curbs.ts):
 * there it is the curb (after a gap, if it is set back), its hump if any, and
 * plain ground up to the barrier.
 */
function bandsAt(courseKind: CourseKind, sample: TrackSample, side: "left" | "right", curbs: StreetCurb[]): SurfaceBand[] {
  if (courseKind !== "street") return SURFACE_LAYOUT[courseKind];
  const { s } = sample;
  const flare = flareAt(s, side, curbs);
  if (flare === 0) return SURFACE_LAYOUT.street;
  const curb = curbs.find((c) => c.side === side && s >= c.sStart && s < c.sEnd);
  if (!curb) return [{ kind: "asphalt", width: flare, height: 0, gripFactor: 1, rollingFactor: 1 }];
  const { width, height, humpWidth, humpHeight } = curbShapeAt(curb, s);
  const { gap = 0 } = curb;
  return [
    { kind: "asphalt", width: gap, height: 0, gripFactor: 1, rollingFactor: 1 },
    { ...CURB_BAND, width, height },
    { kind: "curb", width: humpWidth, height: height + humpHeight, ...HUMP_GRIP },
    { kind: "asphalt", width: flare - gap - width - humpWidth, height, gripFactor: 1, rollingFactor: 1 },
  ];
}

/**
 * Width of one named band for a course kind (0 if that course has none,
 * e.g. "curb" on a `street` course). Lets render/circuitScenery.ts share
 * the exact widths sim/vehicle.ts's grip model uses instead of keeping a
 * second hardcoded copy.
 */
export function bandWidth(courseKind: CourseKind, kind: Exclude<SurfaceKind, "wall">): number {
  return SURFACE_LAYOUT[courseKind].find((band) => band.kind === kind)?.width ?? 0;
}

export interface SurfaceQuery extends SurfaceState {
  kind: SurfaceKind;
  height: number; // [m] above the road
}

/**
 * The offset from centerline, on `side`, where the wall sits: the paved
 * half-width plus every band's width. Every visible barrier's
 * face stands at exactly this value. `curbs`: course/curbs.ts's street curbs,
 * around which the wall steps outward -- see bandsAt() above.
 */
export function barrierOffsetAt(
  courseKind: CourseKind,
  sample: TrackSample,
  side: "left" | "right",
  curbs: StreetCurb[] = [],
): number {
  const half = side === "left" ? sample.widthLeft : sample.widthRight;
  return half + totalBandWidth(bandsAt(courseKind, sample, side, curbs));
}

/**
 * The surface under a single point at `lateralOffset` on `sample`
 * (design 6.13.1). wheelSurfaceAt() below calls this once per wheel side.
 * `curbs`: see barrierOffsetAt() above.
 */
export function surfaceAt(
  courseKind: CourseKind,
  sample: TrackSample,
  lateralOffset: number,
  curbs: StreetCurb[] = [],
): SurfaceQuery {
  const side: "left" | "right" = lateralOffset >= 0 ? "left" : "right";
  const half = side === "left" ? sample.widthLeft : sample.widthRight;
  const bands = bandsAt(courseKind, sample, side, curbs);
  const maxLateralOffset = half + totalBandWidth(bands);
  let excess = Math.abs(lateralOffset) - half;

  if (excess <= 0) {
    return { kind: "asphalt", height: 0, gripFactor: 1, rollingFactor: 1, maxLateralOffset };
  }
  for (const band of bands) {
    if (excess <= band.width) {
      const { kind, height, gripFactor, rollingFactor } = band;
      return { kind, height, gripFactor, rollingFactor, maxLateralOffset };
    }
    excess -= band.width;
  }
  // Past every band (or immediately, where no band applies): pinned at the
  // wall. gripFactor/rollingFactor mirror asphalt -- stepVehicle's own
  // wall-contact physics (design 6.3.5), not this multiplier, is what
  // actually stops and slows the car, so there's no separate "wall grip"
  // to tune here.
  return { kind: "wall", height: 0, gripFactor: 1, rollingFactor: 1, maxLateralOffset };
}

/** Both sides' surfaces plus the combined values stepVehicle needs (design 6.13.1, P23). */
export interface WheelSurfaceQuery extends SurfaceState {
  kind: SurfaceKind; // the worse of the two wheels (wall > grass > curb > asphalt), for the HUD
  leftKind: SurfaceKind; // surface under the left-hand wheels (+d side)
  rightKind: SurfaceKind; // surface under the right-hand wheels (-d side)
  leftHeight: number; // [m] how far each side's wheels are lifted above the road
  rightHeight: number;
}

const SURFACE_SEVERITY: Record<SurfaceKind, number> = { asphalt: 0, curb: 1, grass: 2, wall: 3 };

/**
 * The surface under each side's wheels, judged separately (design 6.13.1,
 * P23): a car straddling the road edge has one side on the curb/grass and
 * the other still on asphalt. Grip/rolling are the mean of the two sides
 * (each side carries half the load); the wall boundary stays the center
 * point's own `maxLateralOffset`, since stepVehicle already offsets the
 * wall stop by vehicleHalfWidth (design 6.3.5).
 */
export function wheelSurfaceAt(
  courseKind: CourseKind,
  sample: TrackSample,
  lateralOffset: number,
  wheelTrackHalf: number,
  curbs: StreetCurb[] = [],
): WheelSurfaceQuery {
  const left = surfaceAt(courseKind, sample, lateralOffset + wheelTrackHalf, curbs);
  const right = surfaceAt(courseKind, sample, lateralOffset - wheelTrackHalf, curbs);
  const center = surfaceAt(courseKind, sample, lateralOffset, curbs);
  return {
    kind: SURFACE_SEVERITY[left.kind] >= SURFACE_SEVERITY[right.kind] ? left.kind : right.kind,
    leftKind: left.kind,
    rightKind: right.kind,
    leftHeight: left.height,
    rightHeight: right.height,
    gripFactor: (left.gripFactor + right.gripFactor) / 2,
    rollingFactor: (left.rollingFactor + right.rollingFactor) / 2,
    maxLateralOffset: center.maxLateralOffset,
  };
}
