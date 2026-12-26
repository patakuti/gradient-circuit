/**
 * Pit lane, garages and race control.
 *
 * Design ref: 02_design.md section 6.7.5.
 */

import * as THREE from "three";
import type { CircuitFacilities } from "../course/facilities";
import type { Track } from "../sim/track";
import { createPitFacadeTextures } from "./circuitTextures";
import { frameAt, PartList, rangeLength, sweepMesh, type Profile } from "./placement";
import { markGround } from "./scenery";

const LANE_OUT_M = 0.5; // the lane starts behind the pit wall
const FACADE_OUT_M = 15.5;
const BUILDING_DEPTH_M = 14;
const APRON_WIDTH_M = 34;
const APRON_END_TAPER_M = 110;
const HEIGHT_M = 10.4;
const BAY_TILE_M = 24;

/** How much level ground the pit area needs, from the barrier line. */
export const PIT_DEPTH_M = APRON_WIDTH_M + 3;

export function buildPit(track: Track, pit: CircuitFacilities["pit"]): THREE.Group {
  const group = new THREE.Group();
  group.name = "pit";

  const apron = sweepMesh(
    track,
    [{ sStart: pit.laneStart, sEnd: pit.laneEnd, side: pit.side }],
    (_sample, fromStart, toEnd) => {
      const width = APRON_WIDTH_M * THREE.MathUtils.smoothstep(Math.min(fromStart, toEnd), 0, APRON_END_TAPER_M);
      return [[{ out: LANE_OUT_M, up: 0.04, u: 0 }, { out: LANE_OUT_M + width, up: 0.04, u: 1 }]];
    },
    new THREE.MeshStandardMaterial({ color: 0x4b4c4f, roughness: 0.95 }),
    { step: 4 },
  );
  group.add(markGround(apron));

  // White lines: the fast lane's edges and the line in front of the garages.
  const lines = sweepMesh(
    track,
    [pit],
    () => [4.2, 8.4, 11.6].map((out) => [{ out, up: 0.06, u: 0 }, { out: out + 0.12, up: 0.06, u: 1 }]),
    new THREE.MeshStandardMaterial({ color: 0xcfcfca, roughness: 0.7 }),
    { step: 4 },
  );
  group.add(markGround(lines));

  const { map, surfaceMap } = createPitFacadeTextures();
  const facade = new THREE.MeshStandardMaterial({ map, roughnessMap: surfaceMap, metalnessMap: surfaceMap, roughness: 1, metalness: 1 });
  group.add(
    sweepMesh(
      track,
      [pit],
      () => [[{ out: FACADE_OUT_M, up: 0, u: 0 }, { out: FACADE_OUT_M, up: HEIGHT_M, u: 1 }]],
      facade,
      { step: 4, vTile: BAY_TILE_M },
    ),
  );
  const back = FACADE_OUT_M + BUILDING_DEPTH_M;
  const shell = new THREE.MeshStandardMaterial({ color: 0xd9dadb, roughness: 0.8 });
  group.add(
    sweepMesh(
      track,
      [pit],
      () => {
        const slab = (from: number, to: number, bottom: number, thickness: number): ReturnType<Profile> => [
          [{ out: from, up: bottom, u: 0 }, { out: from, up: bottom + thickness, u: 0 }],
          [{ out: from, up: bottom + thickness, u: 0 }, { out: to, up: bottom + thickness, u: 0 }],
          [{ out: from, up: bottom, u: 0 }, { out: to, up: bottom, u: 0 }],
        ];
        return [
          ...slab(FACADE_OUT_M - 1.6, FACADE_OUT_M, HEIGHT_M * 0.46, 0.35), // balcony
          ...slab(FACADE_OUT_M - 3.2, back + 1, HEIGHT_M, 0.55), // roof
          [{ out: back, up: -1, u: 0 }, { out: back, up: HEIGHT_M, u: 0 }],
        ];
      },
      shell,
      { step: 4 },
    ),
  );

  const parts = new PartList();
  const length = rangeLength(track, pit);
  // Stair towers close the ends; the one at the pit exit is race control.
  for (const [s, height, control] of [[pit.sStart, 13, false], [pit.sStart + length, 21, true]] as const) {
    const frame = frameAt(track, s, pit.side, FACADE_OUT_M + BUILDING_DEPTH_M / 2 - 0.5);
    parts.box(frame, [0, height / 2 - 1, 0], [9, height + 2, BUILDING_DEPTH_M + 2.4], 0xe3e4e5);
    parts.box(frame, [0, height + 0.2, 0], [9.8, 0.5, BUILDING_DEPTH_M + 3.4], 0xc4262e);
    if (!control) continue;
    for (const y of [height - 2.4, height - 6.2, height - 10]) {
      parts.box(frame, [0, y, 0], [9.2, 2.1, BUILDING_DEPTH_M + 2.6], 0x27323a);
    }
  }
  // Timing stands along the pit wall, balcony rails, and flags on the roof.
  for (let along = 24; along < length - 12; along += 24) {
    const frame = frameAt(track, pit.sStart + along, pit.side, 0);
    parts.box(frame, [0, 2.75, 1.6], [6, 0.12, 2], 0x2a2d31);
    parts.box(frame, [0, 1.75, 0.75], [5.4, 0.7, 0.25], 0x1c1e21);
    for (const x of [-2.8, 2.8]) parts.box(frame, [x, 1.35, 2.3], [0.1, 2.7, 0.1], 0x8f9498);
    parts.bar(frame, [12, HEIGHT_M, FACADE_OUT_M - 2], [12, HEIGHT_M + 5, FACADE_OUT_M - 2], 0.09, 0xdfe2e3);
    parts.box(frame, [12.9, HEIGHT_M + 4.4, FACADE_OUT_M - 2], [1.8, 1.1, 0.03], [0xc4262e, 0xf0f0ec, 0x1f4fa8][(along / 24) % 3]);
    for (const up of [0.5, 0.95]) {
      parts.box(frame, [0, HEIGHT_M * 0.46 + 0.35 + up, FACADE_OUT_M - 1.55], [23.6, 0.05, 0.05], 0xa7abae);
    }
  }
  group.add(parts.build("pitDetails"));
  return group;
}
