/**
 * Off-course surface model: which road-edge band the vehicle's current
 * lateral offset falls in, and the grip/rolling multipliers + wall
 * boundary that follow from it (design 6.13). Three.js-independent, like
 * sim/vehicle.ts and sim/track.ts.
 *
 * What is drawn beside the road reads its shapes from here too, so the visible edge (curb/grass/wall) and
 * the physical one stepVehicle() stops the car at can never drift apart
 * (design 6.13.3, acceptance criterion #19).
 */

import type { CourseOption } from "../course/catalog";
import type { CircuitCurb, CircuitVerge, GroundStrip, StreetCurb } from "../course/curbs";
import type { Side } from "../course/facilities";
import type { TrackSample } from "./track";
import type { SurfaceState } from "./vehicle";

export type SurfaceKind = "asphalt" | "curb" | "grass" | "gravel" | "wall";

/** What a course has beside its road. */
export type RoadsideSpec = Pick<CourseOption, "kind" | "curbs" | "verge">;

/** Ground the tires dig into. */
export function isLoose(kind: SurfaceKind): boolean {
  return kind === "grass" || kind === "gravel";
}

/** A band of off-road surface, from the paved edge outward. */
export interface SurfaceBand {
  kind: Exclude<SurfaceKind, "wall">;
  width: number; // [m]
  height: number; // [m] above the road
  gripFactor: number; // [-] 1.0 = asphalt
  rollingFactor: number; // [-] 1.0 = asphalt
}

// Grip/rolling values are tuning constants pending real-play confirmation
// (same status as sim/vehicleParams.ts's steering constants, design 6.3.7).
const ROAD = { gripFactor: 1, rollingFactor: 1 };
const CURB = { gripFactor: 0.85, rollingFactor: 1.5 };
const TEETH = { gripFactor: 0.8, rollingFactor: 2 }; // the outer row of a circuit's double curb
const HUMP = { gripFactor: 0.75, rollingFactor: 2 }; // a sausage curb unsettles the car more still
const GRASS = { gripFactor: 0.35, rollingFactor: 4 };
const GROUND: Record<GroundStrip["kind"], Omit<SurfaceBand, "width">> = {
  paint: { kind: "asphalt", height: 0, gripFactor: 0.9, rollingFactor: 1 },
  asphalt: { kind: "asphalt", height: 0, ...ROAD },
  gravel: { kind: "gravel", height: 0, gripFactor: 0.35, rollingFactor: 20 },
};

/** [m] from the road's edge to the barrier, all the way around a permanent circuit. */
export const VERGE_M = 6.6;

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
function flareAt(s: number, side: Side, curbs: StreetCurb[]): number {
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

/** Street courses have the wall right at the paved edge, except around a
 * curb: there it is the curb (after a gap, if it is set back), its hump if
 * any, and plain ground up to the barrier. */
function streetBandsAt(s: number, side: Side, curbs: StreetCurb[]): SurfaceBand[] {
  const flare = flareAt(s, side, curbs);
  if (flare === 0) return [];
  const curb = curbs.find((c) => c.side === side && s >= c.sStart && s < c.sEnd);
  if (!curb) return [{ kind: "asphalt", width: flare, height: 0, ...ROAD }];
  const { width, height, humpWidth, humpHeight } = curbShapeAt(curb, s);
  const { gap = 0 } = curb;
  return [
    { kind: "asphalt", width: gap, height: 0, ...ROAD },
    { kind: "curb", width, height, ...CURB },
    { kind: "curb", width: humpWidth, height: height + humpHeight, ...HUMP },
    { kind: "asphalt", width: flare - gap - width - humpWidth, height, ...ROAD },
  ];
}

const CIRCUIT_CURB_M = 0.05; // height of a circuit's curbs
export const TOOTH_M = 0.05; // how far the teeth of the outer row stand above that
const TOOTH_RIDE = 0.6; // tires ride near the tops of the teeth, not in between

/** Cross-section of a circuit's curb at `s` (design 6.13.7). */
export interface CircuitCurbShape {
  width: number; // [m] of the inner row or the white slope leading to it
  outerWidth: number; // [m] of the outer row
  height: number; // [m] of both, without the teeth
}

export function circuitCurbShapeAt(curb: CircuitCurb, s: number): CircuitCurbShape {
  const share = Math.min(1, Math.max(0, 1 - Math.max((curb.sStart - s) / curb.leadIn, (s - curb.sEnd) / curb.leadOut)));
  return {
    width: curb.width * share,
    outerWidth: s >= curb.sStart && s < curb.sEnd ? (curb.outerWidth ?? 0) : 0,
    height: CIRCUIT_CURB_M * share,
  };
}

/** [m] from the road's edge to the inner side of gravel or asphalt, or the outer side of paint; null past its ends. */
export function stripEdgeAt({ edge }: GroundStrip, s: number): number | null {
  const next = edge.findIndex(([at]) => at > s);
  if (next <= 0) return null;
  const [[s0, d0], [s1, d1]] = [edge[next - 1], edge[next]];
  return d0 + ((d1 - d0) * (s - s0)) / (s1 - s0);
}

/** A permanent circuit: curbs over strips of paint, asphalt and gravel, with grass everywhere else. */
function circuitBandsAt(s: number, side: Side, { curbs, ground }: CircuitVerge): SurfaceBand[] {
  const bands: SurfaceBand[] = [];
  let reached = 0;
  const add = (from: number, to: number, band: Omit<SurfaceBand, "width">): void => {
    if (from > reached) add(reached, from, { kind: "grass", height: 0, ...GRASS });
    if (to <= reached) return;
    bands.push({ ...band, width: to - reached });
    reached = to;
  };
  // Leads of neighboring curbs may overlap; the wider one counts.
  let shape: CircuitCurbShape | null = null;
  for (const curb of curbs) {
    if (curb.side !== side || s < curb.sStart - curb.leadIn || s >= curb.sEnd + curb.leadOut) continue;
    const candidate = circuitCurbShapeAt(curb, s);
    if (!shape || candidate.width > shape.width) shape = candidate;
  }
  if (shape) {
    add(0, shape.width, { kind: "curb", height: shape.height, ...CURB });
    add(reached, reached + shape.outerWidth, { kind: "curb", height: shape.height + TOOTH_RIDE * TOOTH_M, ...TEETH });
  }
  // Each covers the one before: paint, asphalt, gravel (render/circuitVerge.ts lays them in this order).
  const edgeOf = (kind: GroundStrip["kind"], pick: (...edges: number[]) => number, none: number): number =>
    ground.reduce((edge, strip) => {
      const at = strip.kind === kind && strip.side === side ? stripEdgeAt(strip, s) : null;
      return at === null ? edge : pick(edge, at);
    }, none);
  const gravel = edgeOf("gravel", Math.min, VERGE_M);
  const asphalt = Math.min(gravel, edgeOf("asphalt", Math.min, VERGE_M));
  const paint = Math.min(asphalt, edgeOf("paint", Math.max, 0));
  add(0, paint, GROUND.paint);
  add(asphalt, gravel, GROUND.asphalt);
  add(gravel, VERGE_M, GROUND.gravel);
  add(reached, VERGE_M, { kind: "grass", height: 0, ...GRASS });
  return bands;
}

function bandsAt({ kind, curbs = [], verge }: RoadsideSpec, { s }: TrackSample, side: Side): SurfaceBand[] {
  return kind === "street" ? streetBandsAt(s, side, curbs) : circuitBandsAt(s, side, verge ?? { curbs: [], ground: [] });
}

export interface SurfaceQuery extends SurfaceState {
  kind: SurfaceKind;
  height: number; // [m] above the road
}

/**
 * The offset from centerline, on `side`, where the wall sits: the paved
 * half-width plus every band's width. Every visible barrier's
 * face stands at exactly this value.
 */
export function barrierOffsetAt(course: RoadsideSpec, sample: TrackSample, side: Side): number {
  const half = side === "left" ? sample.widthLeft : sample.widthRight;
  // Always the sum of the bands; a permanent circuit's come to the same everywhere.
  return half + (course.kind === "circuit" ? VERGE_M : totalBandWidth(bandsAt(course, sample, side)));
}

/**
 * The surface under a single point at `lateralOffset` on `sample`
 * (design 6.13.1). wheelSurfaceAt() below calls this once per wheel side.
 */
export function surfaceAt(course: RoadsideSpec, sample: TrackSample, lateralOffset: number): SurfaceQuery {
  const side: Side = lateralOffset >= 0 ? "left" : "right";
  const half = side === "left" ? sample.widthLeft : sample.widthRight;
  const bands = bandsAt(course, sample, side);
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
  kind: SurfaceKind; // the worse of the two wheels (wall > gravel > grass > curb > asphalt), for the HUD
  leftKind: SurfaceKind; // surface under the left-hand wheels (+d side)
  rightKind: SurfaceKind; // surface under the right-hand wheels (-d side)
  leftHeight: number; // [m] how far each side's wheels are lifted above the road
  rightHeight: number;
}

const SURFACE_SEVERITY: Record<SurfaceKind, number> = { asphalt: 0, curb: 1, grass: 2, gravel: 3, wall: 4 };

/**
 * The surface under each side's wheels, judged separately (design 6.13.1,
 * P23): a car straddling the road edge has one side on the curb/grass and
 * the other still on asphalt. Grip/rolling are the mean of the two sides
 * (each side carries half the load); the wall boundary stays the center
 * point's own `maxLateralOffset`, since stepVehicle already offsets the
 * wall stop by vehicleHalfWidth (design 6.3.5).
 */
export function wheelSurfaceAt(
  course: RoadsideSpec,
  sample: TrackSample,
  lateralOffset: number,
  wheelTrackHalf: number,
): WheelSurfaceQuery {
  const left = surfaceAt(course, sample, lateralOffset + wheelTrackHalf);
  const right = surfaceAt(course, sample, lateralOffset - wheelTrackHalf);
  const center = surfaceAt(course, sample, lateralOffset);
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
