/**
 * Static list of courses available to select in the UI / via `?course=`.
 *
 * Design ref: 02_design.md section 6.9. Each `id` must match a
 * `CircuitConfig.id` on the Python side (tools/src/gradient_circuit/
 * circuits.py) and a `web/public/course/<id>.json` file. Kept as a static
 * list (not discovered dynamically) since course JSON is pre-generated and
 * committed, not produced at runtime.
 */

import { MONACO_CURBS, SUZUKA_VERGE, type CircuitVerge, type StreetCurb } from "./curbs";
import { MONACO_FACILITIES, SUZUKA_FACILITIES, type CircuitFacilities, type StreetFacilities } from "./facilities";

export type CourseKind = "street" | "circuit";

/**
 * A named section of a course: `tunnel` shapes the scenery and the light
 * (design 6.7.6/6.7.3). Only Monaco uses this so far.
 *
 * `sStart`/`sEnd` were derived by analyzing web/public/course/monaco.json's
 * actual elevation/curvature data against Monaco's well-known corner order
 * (design 6.12) -- not guessed, per the project's "no implementation from
 * speculation" rule. The exact meter boundaries carry medium confidence.
 */
export interface CourseFeature {
  type: "tunnel";
  sStart: number; // [m]
  sEnd: number; // [m]
}

export interface CourseOption {
  id: string;
  label: string;
  kind: CourseKind;
  features?: CourseFeature[];
  /** Curbs of a `kind: "street"` course (design 6.13.6), read by sim/surface.ts and the scenery alike. */
  curbs?: StreetCurb[];
  /** Curbs and ground beside the road for `kind: "circuit"` (design 6.13.7), shared in the same way. */
  verge?: CircuitVerge;
  /** Trackside facilities; `kind: "circuit"` only (design 6.7.5). */
  facilities?: CircuitFacilities;
  /** The same for `kind: "street"` (design 6.7.6). */
  street?: StreetFacilities;
  atmosphere: CourseAtmosphere;
}

/**
 * Per-course light (requirement 4.11, design 6.7.3), consumed by
 * render/atmosphere.ts. Chosen for looks, not a reconstruction of the sun's
 * position at race time.
 */
export interface CourseAtmosphere {
  sunElevationDeg: number; // above the horizon
  sunAzimuthDeg: number; // around world Y, 0 = +Z, 90 = +X
  sunColor: number;
  sunIntensity: number;
  zenithColor: number;
  horizonColor: number;
  glowColor: number; // extra warmth toward the sun
  cloudCover: number; // [0, 1]
  groundBounceColor: number; // light bounced up from the surroundings
  /** [m] where the haze starts and where it hides everything; by default this follows the size of the course. */
  haze?: { near: number; far: number };
}

export const COURSE_CATALOG: CourseOption[] = [
  {
    id: "monaco",
    label: "Monaco",
    kind: "street",
    // Mediterranean early summer: high contrast, deep blue, few clouds.
    atmosphere: {
      sunElevationDeg: 48,
      sunAzimuthDeg: 325, // from the harbor's side, so the town facing it is sunlit
      sunColor: 0xffedd2,
      sunIntensity: 4.2,
      zenithColor: 0x2f6fc4,
      horizonColor: 0xb4d0e6,
      glowColor: 0xffd9a0,
      cloudCover: 0.3,
      groundBounceColor: 0x8a8274,
      haze: { near: 350, far: 2600 },
    },
    features: [
      { type: "tunnel", sStart: 1450, sEnd: 1760 },
    ],
    curbs: MONACO_CURBS,
    street: MONACO_FACILITIES,
  },
  {
    id: "suzuka",
    label: "Suzuka",
    kind: "circuit",
    // Japanese spring: softer sun, paler sky, more cloud.
    atmosphere: {
      sunElevationDeg: 38,
      sunAzimuthDeg: 130,
      sunColor: 0xfff0dc,
      sunIntensity: 3.8,
      zenithColor: 0x4481c8,
      horizonColor: 0xc3d5e2,
      glowColor: 0xffe0b0,
      cloudCover: 0.6,
      groundBounceColor: 0x5b5c4e,
    },
    verge: SUZUKA_VERGE,
    facilities: SUZUKA_FACILITIES,
  },
];

export const DEFAULT_COURSE_ID = "monaco";
