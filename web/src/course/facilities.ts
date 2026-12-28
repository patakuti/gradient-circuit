/**
 * What stands beside each course, and where (plain data).
 *
 * Design ref: 02_design.md sections 6.7.5 (Suzuka) / 6.7.6 (Monaco). Inspired
 * by the real places, not a reconstruction. Corner ranges were read off the
 * curvature in web/public/course/*.json. Ranges with `sStart > sEnd` wrap past the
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
  /** [m] from the barrier line to the front of the stand. */
  setback?: number;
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

export interface StreetFacilities {
  /** The left side faces the sea here. */
  coast: { sStart: number; sEnd: number; seaLevel: number };
  /** Part of the coast lined with moored yachts. */
  moorings: { sStart: number; sEnd: number };
  /** No buildings: the view stays open, over a promenade. */
  openSides: SideRange[];
  grandstands: GrandstandSpec[];
  /** Plastic energy-absorbing barriers: the outside of the corners. */
  softBarriers: SideRange[];
  signboards: SideRange[];
  casino: SideRange;
  pool: SideRange;
  chapel: { s: number; side: Side };
  /** The rocky headland across the harbor, with the old town on top (world x/z). */
  headland: { x: number; z: number; halfLength: number; halfDepth: number; top: number };
}

export const MONACO_FACILITIES: StreetFacilities = {
  // From Portier, past the tunnel and around the harbor, to La Rascasse. The
  // harbor road's lowest point is 47.6 m.
  coast: { sStart: 1385, sEnd: 2885, seaLevel: 45.9 },
  moorings: { sStart: 2090, sEnd: 2850 },
  openSides: [
    // No buildings on the right from Anthony Noghes to Massenet (design
    // 6.12.3, P30, direct user request).
    { sStart: 2922, sEnd: 486, side: "right" },
    { sStart: 1126, sEnd: 1184, side: "left" }, // down to the hairpin, overlooking its exit
    { sStart: 1276, sEnd: 1350, side: "left" }, // Mirabeau Bas to Portier, toward the sea
    { sStart: 2085, sEnd: 2300, side: "right" }, // below the Beau Rivage climb, whose view is to stay open
    { sStart: 2300, sEnd: 2922, side: "right" }, // between the harbor and the start straight
  ],
  grandstands: [
    { sStart: 75, sEnd: 150, side: "left", rows: 9, roof: false, setback: 2.6 }, // before Sainte Devote
    { sStart: 2350, sEnd: 2445, side: "right", rows: 11, roof: false, setback: 2.6 }, // after Tabac
    { sStart: 2695, sEnd: 2790, side: "right", rows: 10, roof: false, setback: 2.6 }, // after the swimming pool
  ],
  softBarriers: [
    { sStart: 180, sEnd: 216, side: "left" }, // Sainte Devote
    { sStart: 845, sEnd: 895, side: "left" }, // Casino
    { sStart: 1080, sEnd: 1126, side: "left" }, // Mirabeau Haute
    { sStart: 1204, sEnd: 1248, side: "right" }, // hairpin
    { sStart: 1364, sEnd: 1410, side: "left" }, // Portier
    { sStart: 2026, sEnd: 2050, side: "right" }, // chicane
    { sStart: 2058, sEnd: 2095, side: "left" },
    { sStart: 2295, sEnd: 2335, side: "right" }, // Tabac
    { sStart: 2466, sEnd: 2492, side: "right" }, // swimming pool
    { sStart: 2494, sEnd: 2520, side: "left" },
    { sStart: 2634, sEnd: 2648, side: "left" },
    { sStart: 2658, sEnd: 2690, side: "right" },
    { sStart: 2836, sEnd: 2885, side: "left" }, // La Rascasse
    { sStart: 2926, sEnd: 2950, side: "left" }, // Anthony Noghes
  ],
  signboards: [
    { sStart: 3040, sEnd: 60, side: "left" },
    { sStart: 3060, sEnd: 130, side: "right" },
    { sStart: 270, sEnd: 420, side: "left" },
    { sStart: 660, sEnd: 760, side: "left" },
    { sStart: 930, sEnd: 1040, side: "right" },
    { sStart: 1800, sEnd: 1960, side: "right" },
    { sStart: 2154, sEnd: 2280, side: "right" },
    { sStart: 2350, sEnd: 2440, side: "left" },
    { sStart: 2540, sEnd: 2614, side: "right" },
    { sStart: 2700, sEnd: 2800, side: "left" },
  ],
  casino: { sStart: 735, sEnd: 800, side: "right" },
  pool: { sStart: 2530, sEnd: 2625, side: "right" },
  chapel: { s: 285, side: "left" },
  headland: { x: -560, z: 1125, halfLength: 270, halfDepth: 88, top: 104 },
};
