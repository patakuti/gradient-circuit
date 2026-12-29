/**
 * Where each course's curbs are and what each one looks like, and the ground
 * beside Suzuka's road.
 *
 * Design ref: 02_design.md sections 6.13.6 (Monaco) / 6.13.7 (Suzuka).
 *
 * Monaco: which corners have a curb, their
 * kinds, colors and stripes follow photos of the track taken in May 2022, plus
 * the FIA's 2026 race director's notes. The meters are estimates: the photos matched by eye
 * to the curvature in monaco.json, not a survey.
 *
 * Suzuka: read off the aerial photograph the road's edges were measured on
 * (tools/src/gradient_circuit/road_edges/suzuka.json), to about a meter. The
 * photograph predates February 2025, when the second Degner's exit got a
 * double curb and gravel replaced the green strips outside five corners;
 * those follow the circuit's own notice of that work.
 */

import type { Side, SideRange } from "./facilities";

export interface StreetCurb extends SideRange {
  /** [m] of asphalt between the road's edge and the curb (default none). */
  gap?: number;
  width: number; // [m]
  height: number; // [m] of its flat top
  /** [m] between the curb (or its hump) and the barrier. */
  room: number;
  /** [m] lengths of one red and one white block. */
  stripes: { red: number; white: number };
  /** The ground between the curb and the barrier. */
  surround: "asphalt" | "terracotta";
  /** A sausage curb along the outer edge. */
  hump?: { sStart: number; sEnd: number; width: number; height: number; color: "yellow" | "red" };
}

const PAINTED_M = 0.02; // little more than paint on the road
const RAISED_M = 0.05;
const EVEN = { red: 1, white: 1 };

export const MONACO_CURBS: StreetCurb[] = [
  // Sainte Devote: the apex, then up the hill at the foot of the guardrail.
  { side: "right", sStart: 180, sEnd: 206, width: 1.0, height: PAINTED_M, room: 0.9, stripes: EVEN, surround: "asphalt" },
  { side: "left", sStart: 205, sEnd: 252, width: 1.2, height: RAISED_M, room: 0.8, stripes: { red: 1.2, white: 1.2 }, surround: "asphalt" },
  // Mirabeau Haute: a narrow one at the foot of the guardrail, set back from the road's white line.
  { side: "right", sStart: 1076, sEnd: 1124, gap: 0.7, width: 0.55, height: RAISED_M, room: 0.4, stripes: EVEN, surround: "asphalt" },
  // Fairmont hairpin: a wide band of paint around the inside, mostly white.
  { side: "left", sStart: 1200, sEnd: 1238, width: 1.35, height: PAINTED_M, room: 0.75, stripes: { red: 1.5, white: 3 }, surround: "terracotta" },
  { side: "right", sStart: 1186, sEnd: 1258, width: 0.95, height: RAISED_M, room: 0.75, stripes: { red: 1.2, white: 1.2 }, surround: "asphalt" },
  // Mirabeau Bas: swept past on the left on the way in and out.
  { side: "right", sStart: 1270, sEnd: 1310, width: 1.1, height: RAISED_M, room: 0.85, stripes: EVEN, surround: "terracotta" },
  { side: "left", sStart: 1250, sEnd: 1338, width: 1.0, height: RAISED_M, room: 0.8, stripes: { red: 1.2, white: 1.2 }, surround: "asphalt" },
  // Portier
  { side: "right", sStart: 1350, sEnd: 1390, width: 1.0, height: RAISED_M, room: 0.8, stripes: EVEN, surround: "asphalt" },
  { side: "left", sStart: 1378, sEnd: 1430, width: 1.2, height: RAISED_M, room: 0.8, stripes: { red: 1.2, white: 1.2 }, surround: "asphalt" },
  // Nouvelle Chicane: right side only. Along the guardrail under braking, the
  // apex with its red hump, then the way out.
  { side: "right", sStart: 1975, sEnd: 2032, width: 0.95, height: RAISED_M, room: 0.75, stripes: EVEN, surround: "asphalt" },
  {
    side: "right", sStart: 2044, sEnd: 2084, width: 1.1, height: PAINTED_M, room: 0.5, stripes: { red: 1.6, white: 1.6 }, surround: "asphalt",
    hump: { sStart: 2058, sEnd: 2070, width: 1.0, height: 0.08, color: "red" },
  },
  { side: "right", sStart: 2096, sEnd: 2140, width: 1.1, height: RAISED_M, room: 0.8, stripes: EVEN, surround: "asphalt" },
  // Swimming Pool, first S: wide curbs right up to the guardrail.
  { side: "left", sStart: 2456, sEnd: 2488, width: 1.6, height: RAISED_M, room: 0.5, stripes: EVEN, surround: "asphalt" },
  { side: "right", sStart: 2486, sEnd: 2514, width: 1.5, height: RAISED_M, room: 0.5, stripes: EVEN, surround: "asphalt" },
  { side: "left", sStart: 2500, sEnd: 2545, width: 1.2, height: RAISED_M, room: 0.8, stripes: EVEN, surround: "asphalt" },
  // Swimming Pool, second S: the inside of each turn (T15, T16).
  { side: "right", sStart: 2630, sEnd: 2655, width: 1.5, height: RAISED_M, room: 0.5, stripes: EVEN, surround: "asphalt" },
  {
    side: "left", sStart: 2648, sEnd: 2676, width: 1.2, height: PAINTED_M, room: 0.5, stripes: { red: 2, white: 2 }, surround: "asphalt",
    hump: { sStart: 2654, sEnd: 2670, width: 0.6, height: 0.1, color: "yellow" },
  },
  // Anthony Noghes
  { side: "right", sStart: 2926, sEnd: 2960, width: 1.0, height: RAISED_M, room: 0.8, stripes: EVEN, surround: "asphalt" },
  { side: "left", sStart: 2948, sEnd: 3012, width: 1.5, height: RAISED_M, room: 0.6, stripes: EVEN, surround: "asphalt" },
];

/** A curb of a permanent circuit; its striped part runs from sStart to sEnd. */
export interface CircuitCurb extends SideRange {
  /** [m] of white slope before and after the stripes, narrowing to a point. */
  leadIn: number;
  leadOut: number;
  width: number; // [m] of the red and white row
  /** [m] of a second row behind it: green, with white teeth (default none). */
  outerWidth?: number;
}

/** Ground other than grass between the road and the barrier. */
export interface GroundStrip {
  side: Side;
  /** Painted asphalt reaches from the road out to `edge`; the others from `edge` out to the barrier. */
  kind: "paint" | "asphalt" | "gravel";
  /** (s, meters from the road's edge), joined by straight lines. */
  edge: [number, number][];
}

export interface CircuitVerge {
  curbs: CircuitCurb[];
  ground: GroundStrip[];
}

const SINGLE = { leadIn: 4, leadOut: 5, width: 1 };
const DOUBLE = { width: 1, outerWidth: 1 };
const BARRIER = 6.6; // [m] from the road's edge: sim/surface.ts's VERGE_M

export const SUZUKA_VERGE: CircuitVerge = {
  curbs: [
    // Turns 1 and 2
    { side: "right", sStart: 650, sEnd: 698, ...SINGLE },
    { side: "left", sStart: 723, sEnd: 770, leadIn: 12, leadOut: 9, ...DOUBLE },
    { side: "right", sStart: 796, sEnd: 856, ...SINGLE },
    { side: "left", sStart: 884, sEnd: 946, leadIn: 14, leadOut: 10, ...DOUBLE },
    // Esses
    { side: "left", sStart: 1078, sEnd: 1116, ...SINGLE },
    { side: "right", sStart: 1163, sEnd: 1213, ...SINGLE },
    { side: "left", sStart: 1248, sEnd: 1275, ...SINGLE },
    { side: "left", sStart: 1308, sEnd: 1405, ...SINGLE },
    { side: "right", sStart: 1451, sEnd: 1603, ...SINGLE },
    // Dunlop
    { side: "left", sStart: 1603, sEnd: 1637, ...SINGLE },
    { side: "left", sStart: 1710, sEnd: 1769, ...SINGLE },
    { side: "right", sStart: 1793, sEnd: 1834, ...SINGLE },
    // Degner
    { side: "right", sStart: 2251, sEnd: 2270, ...SINGLE },
    { side: "left", sStart: 2285, sEnd: 2384, leadIn: 12, leadOut: 12, ...DOUBLE },
    { side: "right", sStart: 2407, sEnd: 2444, ...SINGLE },
    { side: "left", sStart: 2445, sEnd: 2508, leadIn: 4, leadOut: 4, ...DOUBLE },
    // Hairpin
    { side: "right", sStart: 2731, sEnd: 2774, ...SINGLE },
    { side: "left", sStart: 2856, sEnd: 2915, ...SINGLE },
    { side: "right", sStart: 2920, sEnd: 2988, ...SINGLE },
    // Turn 12
    { side: "right", sStart: 3496, sEnd: 3585, ...SINGLE },
    // Spoon
    { side: "left", sStart: 3747, sEnd: 3791, ...SINGLE },
    { side: "right", sStart: 3810, sEnd: 3874, leadIn: 12, leadOut: 12, ...DOUBLE },
    { side: "left", sStart: 3901, sEnd: 3972, ...SINGLE },
    { side: "right", sStart: 4050, sEnd: 4131, leadIn: 14, leadOut: 12, ...DOUBLE },
    // 130R
    { side: "left", sStart: 4896, sEnd: 4945, ...SINGLE },
    { side: "right", sStart: 5021, sEnd: 5151, leadIn: 12, leadOut: 13, ...DOUBLE },
    // Chicane
    { side: "right", sStart: 5341, sEnd: 5359, ...SINGLE, leadIn: 3, leadOut: 3 },
    { side: "left", sStart: 5388, sEnd: 5411, ...SINGLE },
    { side: "right", sStart: 5421, sEnd: 5484, ...SINGLE, width: 0.8 },
  ],
  ground: [
    // Turns 1 and 2: a green band with asphalt behind it, then gravel.
    { side: "left", kind: "paint", edge: [[686, 0], [690, 3.2], [899, 3.2], [900, 0]] },
    { side: "left", kind: "asphalt", edge: [[722, BARRIER], [738, 3.2], [900, 3.2], [901, BARRIER]] },
    { side: "left", kind: "gravel", edge: [[899, BARRIER], [900, 2], [946, 2], [958, BARRIER]] },
    // Esses and Dunlop
    { side: "right", kind: "gravel", edge: [[1066, BARRIER], [1080, 3], [1110, 2], [1216, 2], [1224, BARRIER]] },
    { side: "left", kind: "gravel", edge: [[1158, BARRIER], [1170, 4.8], [1300, 4.7], [1303, BARRIER]] },
    { side: "right", kind: "gravel", edge: [[1325, BARRIER], [1345, 3.4], [1498, 3.4], [1508, BARRIER]] },
    { side: "left", kind: "gravel", edge: [[1478, BARRIER], [1484, 3.9], [1640, 3.6], [1652, BARRIER]] },
    { side: "right", kind: "gravel", edge: [[1700, BARRIER], [1708, 2.7], [1834, 2.7], [1842, BARRIER]] },
    { side: "right", kind: "gravel", edge: [[1862, BARRIER], [1868, 4], [1940, 4], [1946, BARRIER]] },
    { side: "right", kind: "gravel", edge: [[1966, BARRIER], [1985, 3], [2062, 2.6], [2070, BARRIER]] },
    // Degner: straight behind both exit curbs.
    { side: "left", kind: "gravel", edge: [[2268, BARRIER], [2278, 2.6], [2290, 2], [2384, 2], [2398, 2.6], [2442, 2.6], [2446, 2], [2507, 2], [2511, BARRIER]] },
    // Hairpin
    { side: "left", kind: "gravel", edge: [[2753, BARRIER], [2756, 2.4], [2850, 2.4], [2853, BARRIER]] },
    { side: "right", kind: "gravel", edge: [[2862, BARRIER], [2874, 5], [2915, 5], [2919, BARRIER]] },
    { side: "left", kind: "gravel", edge: [[3452, BARRIER], [3454, 4.3], [3612, 4.3], [3616, BARRIER]] },
    // Spoon
    { side: "right", kind: "paint", edge: [[3680, 0], [3686, 1.6], [3714, 1.6], [3718, 0]] },
    { side: "right", kind: "paint", edge: [[3742, 0], [3746, 3.6], [3960, 3.6], [4030, 2.6], [4049, 2.1], [4051, 0]] },
    { side: "right", kind: "asphalt", edge: [[3745, BARRIER], [3750, 3.6], [3962, 3.6], [3972, BARRIER]] },
    { side: "right", kind: "gravel", edge: [[3962, BARRIER], [3974, 3.6], [4030, 2.6], [4050, 2], [4131, 2], [4140, BARRIER]] },
    // 130R
    { side: "right", kind: "paint", edge: [[4925, 0], [4931, 3.1], [5150, 3.1], [5152, 0]] },
    { side: "right", kind: "asphalt", edge: [[4930, BARRIER], [4942, 3.1], [5200, 3.1], [5204, BARRIER]] },
    { side: "left", kind: "gravel", edge: [[5106, BARRIER], [5116, 2.4], [5262, 2.6], [5268, BARRIER]] },
    // Chicane: green all over between it and the motorcycles' one.
    { side: "right", kind: "paint", edge: [[5286, 0], [5294, 2.4], [5318, 3], [5326, 0]] },
    { side: "left", kind: "paint", edge: [[5357, 0], [5361, BARRIER], [5427, BARRIER], [5429, 0]] },
    { side: "right", kind: "asphalt", edge: [[5414, BARRIER], [5419, 0], [5486, 0], [5492, BARRIER]] },
    { side: "right", kind: "gravel", edge: [[5396, BARRIER], [5410, 2.6], [5420, 1.8], [5484, 1.8], [5512, BARRIER]] },
    { side: "left", kind: "gravel", edge: [[5439, BARRIER], [5444, 3], [5480, 3.6], [5640, 3.6], [5680, BARRIER]] },
  ],
};
