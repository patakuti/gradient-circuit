/**
 * Where Monaco's curbs are and what each one looks like.
 *
 * Design ref: 02_design.md section 6.13.6. Which corners have a curb, their
 * kinds, colors and stripes follow photos of the track taken in May 2022, plus
 * the FIA's 2026 race director's notes. The meters are estimates: the photos matched by eye
 * to the curvature in monaco.json, not a survey.
 */

import type { SideRange } from "./facilities";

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
