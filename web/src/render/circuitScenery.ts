/**
 * Everything beside a permanent circuit's road: verges, land, barriers,
 * facilities and trees.
 *
 * Design ref: 02_design.md sections 6.12 / 6.7.5.
 */

import * as THREE from "three";
import type { CourseOption } from "../course/catalog";
import type { SideRange } from "../course/facilities";
import { buildCurbs, buildGroundStrips, buildVerges } from "./circuitVerge";
import { buildFoliage } from "./foliage";
import { buildGrandstands, grandstandDepth } from "./grandstand";
import { Landscape } from "./landscape";
import { buildFerrisWheel, buildStartGantry } from "./landmarks";
import { bridgeEdges, buildOverpass, findOverpass } from "./overpass";
import { buildPit, PIT_DEPTH_M } from "./pitBuilding";
import { uncovered, type Roadside } from "./placement";
import { buildTrackside } from "./trackside";

const SIDES = ["left", "right"] as const;

export function buildCircuitScenery(renderer: THREE.WebGLRenderer, track: Roadside, course: CourseOption): THREE.Group {
  const { facilities, verge } = course;
  if (!facilities || !verge) throw new Error(`Course "${course.id}" needs facilities and a verge`);
  const group = new THREE.Group();
  group.name = "circuitScenery";

  const overpass = findOverpass(track);
  const bridges = bridgeEdges(overpass);
  const { pit } = facilities;
  const pitArea: SideRange = { sStart: pit.laneStart, sEnd: pit.laneEnd, side: pit.side };
  const landscape = new Landscape(
    track,
    [
      { ...pitArea, depth: PIT_DEPTH_M },
      ...facilities.grandstands.map((spec) => ({ ...spec, depth: grandstandDepth(spec) })),
    ],
    overpass,
  );

  group.add(buildVerges(track), buildGroundStrips(track, verge.ground), buildCurbs(track, verge.curbs));
  group.add(landscape.build(bridges, course.atmosphere.horizonColor));
  if (overpass) group.add(buildOverpass(track, overpass));
  group.add(buildTrackside(track, facilities, bridges, overpass?.under ?? null));
  group.add(buildGrandstands(track, facilities.grandstands));
  group.add(buildPit(track, pit));
  group.add(buildStartGantry(track), buildFerrisWheel(track, landscape, facilities.ferrisWheel));
  const paved = [...bridges, pitArea, ...facilities.tireBarriers];
  group.add(buildFoliage(renderer, track, landscape, facilities, SIDES.flatMap((side) => uncovered(track, side, paved))));
  return group;
}
