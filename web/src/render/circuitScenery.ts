/**
 * Everything beside a permanent circuit's road: verges, land, barriers,
 * facilities and trees.
 *
 * Design ref: 02_design.md sections 6.12 / 6.7.5.
 */

import * as THREE from "three";
import type { CourseOption } from "../course/catalog";
import type { SideRange } from "../course/facilities";
import { bandWidth, barrierOffsetAt } from "../sim/surface";
import type { Track } from "../sim/track";
import { buildCurbGeometry, createCurbMaterial } from "./curb";
import { buildFoliage } from "./foliage";
import { buildGrandstands, grandstandDepth } from "./grandstand";
import { createGroundMaterial, setGroundCover } from "./groundSurface";
import { Landscape } from "./landscape";
import { buildFerrisWheel, buildStartGantry } from "./landmarks";
import { bridgeEdges, buildOverpass, findOverpass } from "./overpass";
import { buildPit, PIT_DEPTH_M } from "./pitBuilding";
import { sweepMesh, uncovered } from "./placement";
import { markGround } from "./scenery";
import { buildTrackside } from "./trackside";

const SIDES = ["left", "right"] as const;

const GRASS_WIDTH_M = bandWidth("circuit", "grass");

export function buildCircuitScenery(renderer: THREE.WebGLRenderer, track: Track, course: CourseOption): THREE.Group {
  const { facilities } = course;
  if (!facilities) throw new Error(`Course "${course.id}" needs facilities`);
  const group = new THREE.Group();
  group.name = "circuitScenery";

  const overpass = findOverpass(track);
  const bridges = bridgeEdges(overpass);
  const half = barrierOffsetAt("circuit", track.sampleAt(0), "left"); // the same all the way around
  const { pit } = facilities;
  const pitArea: SideRange = { sStart: pit.laneStart, sEnd: pit.laneEnd, side: pit.side };
  const landscape = new Landscape(
    track,
    [
      { ...pitArea, depth: half + PIT_DEPTH_M },
      ...facilities.grandstands.map((spec) => ({ ...spec, depth: half + grandstandDepth(spec) })),
    ],
    overpass,
  );

  group.add(buildCurbs(track), buildVerges(track));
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

function buildCurbs(track: Track): THREE.Group {
  const group = new THREE.Group();
  group.name = "curbs";
  const material = createCurbMaterial();
  for (const side of SIDES) group.add(markGround(new THREE.Mesh(buildCurbGeometry(track, side), material)));
  return group;
}

/** The mown strip between the curb and the barrier, worn bare next to the curb. */
function buildVerges(track: Track): THREE.Group {
  const group = new THREE.Group();
  group.name = "grassVerge";
  const material = createGroundMaterial();
  const columns = [0, 0.35, 1.2, GRASS_WIDTH_M - 0.8, GRASS_WIDTH_M].map((u) => ({ out: u - GRASS_WIDTH_M, up: 0, u }));
  for (const side of SIDES) {
    const mesh = sweepMesh(
      track,
      [{ sStart: 0, sEnd: track.length, side }],
      () => columns.slice(1).map((outer, i) => [columns[i], outer]),
      material,
      { step: 1 },
    );
    setGroundCover(mesh.geometry, (u) => {
      const worn = Math.max(1 - u / 1.2, 0.8 * Math.max(0, (u - GRASS_WIDTH_M + 0.8) / 0.8));
      return [0.15 * worn, 0, 0.12 + 0.72 * worn];
    });
    group.add(markGround(mesh));
  }
  return group;
}
