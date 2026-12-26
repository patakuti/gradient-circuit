/**
 * Where a permanent circuit's trackside facilities stand (plain data).
 *
 * Design ref: 02_design.md section 6.7.5. Inspired by the real Suzuka, not a
 * reconstruction. Corner ranges were read off the curvature in
 * web/public/course/suzuka.json. Ranges with `sStart > sEnd` wrap past the
 * start line.
 */

export type Side = "left" | "right";

export interface SideRange {
  sStart: number; // [m]
  sEnd: number; // [m]
  side: Side;
}

export interface GrandstandSpec extends SideRange {
  rows: number;
  roof: boolean;
}

export interface CircuitFacilities {
  /** All stand on the outside of the course, where there is room. */
  grandstands: GrandstandSpec[];
  /** Garages, with the pit lane running past them from laneStart to laneEnd. */
  pit: SideRange & { laneStart: number; laneEnd: number };
  /** Barriers faced with tires: the outside of the corners. */
  tireBarriers: SideRange[];
  /** Extra signboards, besides the ones in front of every grandstand. */
  signboards: SideRange[];
  /** Turn-in points that get 150/100/50 m boards. */
  brakingPoints: number[];
  /** Cherry trees line these stretches. */
  cherryTrees: SideRange[];
  ferrisWheel: { s: number; side: Side; distance: number };
}

export const SUZUKA_FACILITIES: CircuitFacilities = {
  grandstands: [
    { sStart: 5650, sEnd: 420, side: "left", rows: 24, roof: true }, // main straight
    { sStart: 640, sEnd: 740, side: "left", rows: 16, roof: false }, // turn 1
    { sStart: 790, sEnd: 910, side: "left", rows: 18, roof: false }, // turn 2
    { sStart: 1160, sEnd: 1290, side: "left", rows: 14, roof: false }, // esses
    { sStart: 1450, sEnd: 1600, side: "left", rows: 14, roof: false }, // foot of the Dunlop curve
    { sStart: 2230, sEnd: 2320, side: "left", rows: 10, roof: false }, // Degner
    { sStart: 2820, sEnd: 2950, side: "right", rows: 16, roof: false }, // hairpin
    { sStart: 3730, sEnd: 3960, side: "right", rows: 12, roof: false }, // Spoon
    { sStart: 5210, sEnd: 5345, side: "left", rows: 20, roof: false }, // chicane entry
    { sStart: 5420, sEnd: 5560, side: "left", rows: 20, roof: false }, // final corner
  ],
  pit: { sStart: 5690, sEnd: 330, side: "right", laneStart: 5560, laneEnd: 520 },
  tireBarriers: [
    { sStart: 625, sEnd: 930, side: "left" },
    { sStart: 1000, sEnd: 1140, side: "right" },
    { sStart: 1150, sEnd: 1290, side: "left" },
    { sStart: 1300, sEnd: 1440, side: "right" },
    { sStart: 1450, sEnd: 1625, side: "left" },
    { sStart: 1660, sEnd: 1800, side: "right" },
    { sStart: 2235, sEnd: 2330, side: "left" },
    { sStart: 2395, sEnd: 2470, side: "left" },
    { sStart: 2835, sEnd: 2960, side: "right" },
    { sStart: 3715, sEnd: 3800, side: "right" },
    { sStart: 3850, sEnd: 4020, side: "right" },
    { sStart: 4935, sEnd: 5030, side: "right" },
    { sStart: 5335, sEnd: 5385, side: "left" },
    { sStart: 5385, sEnd: 5445, side: "right" },
    { sStart: 5450, sEnd: 5560, side: "left" },
  ],
  signboards: [
    { sStart: 930, sEnd: 1060, side: "left" },
    { sStart: 1310, sEnd: 1420, side: "right" },
    { sStart: 1680, sEnd: 1800, side: "right" },
    { sStart: 2400, sEnd: 2465, side: "left" },
    { sStart: 2690, sEnd: 2810, side: "left" },
    { sStart: 3080, sEnd: 3200, side: "left" },
    { sStart: 4020, sEnd: 4180, side: "right" },
    { sStart: 4400, sEnd: 4700, side: "left" },
    { sStart: 4950, sEnd: 5060, side: "right" },
    { sStart: 5100, sEnd: 5200, side: "right" },
  ],
  brakingPoints: [640, 2235, 2395, 2840, 3710, 5335],
  cherryTrees: [
    { sStart: 440, sEnd: 620, side: "left" },
    { sStart: 1810, sEnd: 2050, side: "right" },
    { sStart: 3000, sEnd: 3300, side: "right" },
    { sStart: 4560, sEnd: 4800, side: "right" },
    { sStart: 5060, sEnd: 5200, side: "left" },
  ],
  ferrisWheel: { s: 5600, side: "left", distance: 125 },
};
