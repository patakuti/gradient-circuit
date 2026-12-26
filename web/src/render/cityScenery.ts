/**
 * Everything beside a street course's road: land and sea, barriers, tunnel,
 * town and harbor.
 *
 * Design ref: 02_design.md sections 6.12 / 6.7.6.
 */

import * as THREE from "three";
import type { CourseFeature, CourseOption } from "../course/catalog";
import { Town } from "./buildings";
import { CityLand } from "./cityLand";
import { buildCurbGeometry, createCurbMaterial } from "./curb";
import { buildGrandstands, grandstandDepth } from "./grandstand";
import { buildHarbor } from "./harbor";
import { buildStartGantry } from "./landmarks";
import { buildMountains } from "./landscape";
import { buildLandmarks } from "./monacoLandmarks";
import { frameAt, rangeLength, type Roadside } from "./placement";
import { buildPlanting } from "./planting";
import { markGround } from "./scenery";
import { buildStreetside } from "./streetside";
import { buildTunnel } from "./tunnel";
import { tunnelLightAt } from "./tunnelShade";

export function buildCityScenery(renderer: THREE.WebGLRenderer, track: Roadside, course: CourseOption): THREE.Group {
  const { street, features = [] } = course;
  if (!street) throw new Error(`Course "${course.id}" needs street facilities`);
  const group = new THREE.Group();
  group.name = "cityScenery";
  const tunnel = features.find((feature) => feature.type === "tunnel");
  const lightAt = (s: number): number => tunnelLightAt(s, features);

  const land = new CityLand(track, features, street);
  group.add(land.build(), buildCurbs(track, features));
  // Mountains stand behind the town only; the other half of the horizon is sea.
  group.add(
    buildMountains(track, course.atmosphere.horizonColor, (x, z, ridge) => {
      const inland = THREE.MathUtils.smoothstep(-0.72 * x - 0.69 * z, -0.1, 0.55);
      return THREE.MathUtils.lerp(-120, 220 + 760 * ridge, inland);
    }),
  );
  group.add(buildStreetside(track, land, street, tunnel, lightAt));
  if (tunnel) group.add(buildTunnel(track, land, tunnel, lightAt));
  const town = new Town(track, land);
  for (const stand of street.grandstands) {
    const middle = stand.sStart + rangeLength(track, stand) / 2;
    town.reserve(frameAt(track, middle, stand.side, 2), rangeLength(track, stand) + 14, grandstandDepth(stand), -1);
  }
  group.add(buildLandmarks(track, land, town, street)); // first: the rows of houses leave room for them
  town.buildStreets(street, tunnel);
  town.buildHillside(street.openSides);
  group.add(town.group, buildHarbor(track, land, street));
  group.add(buildPlanting(renderer, track, land, town, street));
  group.add(buildGrandstands(track, street.grandstands));
  group.add(buildStartGantry(track, track.barrierAt(track.sampleAt(4), "left") + 1));
  return group;
}

/** Curbs at the corners that have one in reality (design 6.13.5, P27). */
function buildCurbs(track: Roadside, features: CourseFeature[]): THREE.Group {
  const group = new THREE.Group();
  group.name = "curbs";
  const material = createCurbMaterial();
  for (const { type, side, ...range } of features) {
    if (type !== "curb") continue;
    for (const each of side ? [side] : (["left", "right"] as const)) {
      group.add(markGround(new THREE.Mesh(buildCurbGeometry(track, each, range), material)));
    }
  }
  return group;
}
