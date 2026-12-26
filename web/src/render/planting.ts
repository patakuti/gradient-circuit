/**
 * Trees of a Mediterranean town: palms along the promenades, umbrella pines
 * and cypresses on the slopes, flowering bushes in tubs.
 *
 * Design ref: 02_design.md section 6.7.6. The trees themselves are
 * render/treeModels.ts, drawn by render/forest.ts.
 */

import * as THREE from "three";
import type { StreetFacilities } from "../course/facilities";
import type { Town } from "./buildings";
import type { CityLand } from "./cityLand";
import { trackBounds } from "./environment";
import { Forest } from "./forest";
import { frameAt, inRange, PartList, rangeLength, valueNoise, type Roadside } from "./placement";
import { createRng } from "./scenery";
import { broadleaf, column, palm, type Species } from "./treeModels";

const LEAFY = 0x33451f;
const TREES: Species[] = [
  { height: 9, gaps: 0x43552b, share: 0.04, build: (rng) => palm(rng, 7.6, 3) },
  { height: 11, gaps: 0x2c3f22, share: 0.34, build: (rng) => broadleaf(rng, "needles", { height: 11, trunk: 7, crown: [4.6, 1.5], clumps: 9, cards: 11, card: 2.3 }) },
  { height: 11, gaps: 0x22331b, share: 0.2, build: (rng) => column(rng, 11, 1.25, "conifer") },
  { height: 7, gaps: LEAFY, share: 0.34, build: (rng) => broadleaf(rng, "broad", { height: 7, trunk: 2.2, crown: [3.1, 2.6], clumps: 6, cards: 12, card: 2.1 }) },
  { height: 2, gaps: 0x5b4a3c, share: 0.08, build: (rng) => broadleaf(rng, "flowers", { height: 2, trunk: 0.4, crown: [1.25, 0.95], clumps: 4, cards: 7, card: 1.15 }) },
];
const [PALM, , , SHADE_TREE, BUSH] = TREES.keys();

const PALM_SPACING_M = 12;
const NEAR_SPACING_M = 8;
const FAR_SPACING_M = 13;
const NEAR_REACH_M = 45; // [m] from the terraces: closer trees are models, farther ones pictures
const FAR_REACH_M = 900;

export function buildPlanting(renderer: THREE.WebGLRenderer, track: Roadside, land: CityLand, town: Town, street: StreetFacilities): THREE.Group {
  const group = new THREE.Group();
  group.name = "planting";
  const rng = createRng(19);
  const forest = new Forest(renderer, TREES, rng);
  const tubs = new PartList();

  // Palms and tubs of flowers in a row along every open side and the quays.
  const quay = { sStart: 1775, sEnd: 2875, side: "left" } as const;
  for (const range of [...street.openSides, quay]) {
    let index = 0;
    for (let along = 5; along < rangeLength(track, range) - 4; along += PALM_SPACING_M / 2, index++) {
      const s = (range.sStart + along) % track.length;
      const width = land.terraceAt(s, range.side);
      if (width < 4) continue;
      const out = Math.min(width - 1.2, 4.6);
      const frame = frameAt(track, s, range.side, out);
      if (!town.reserve(frame, 1.6, 1, 2)) continue; // a grandstand or the pool is here
      const at = new THREE.Vector3().setFromMatrixPosition(frame);
      if (index % 2 === 0) {
        forest.plant(at.x, at.y + 0.1, at.z, PALM, true, [0.85, 1.15]);
        tubs.add(new THREE.CylinderGeometry(0.75, 0.75, 0.3, 14, 1, true), 0xcfc6b2, frame.clone().multiply(new THREE.Matrix4().makeTranslation(0, 0.2, 0)));
      } else if (rng() < 0.75) {
        forest.plant(at.x, at.y + 0.55, at.z, BUSH, true, [0.7, 0.95]);
        tubs.box(frame, [0, 0.42, 0], [1.7, 0.62, 0.95], 0xe4dcc8);
      }
    }
  }
  // Shade trees in the casino's garden.
  for (const x of [-21, -7.5, 7.5, 21]) {
    const frame = frameAt(track, street.casino.sStart + rangeLength(track, street.casino) / 2, street.casino.side, 5.5);
    const at = new THREE.Vector3(x, 0, 0).applyMatrix4(frame);
    forest.plant(at.x, at.y, at.z, Math.abs(x) > 10 ? SHADE_TREE : PALM, true, [0.8, 1]);
  }
  group.add(tubs.build("planters", { roughness: 0.9 }));

  // Everywhere between the houses.
  const bounds = trackBounds(track);
  for (const [spacing, isNear] of [[NEAR_SPACING_M, true], [FAR_SPACING_M, false]] as const) {
    const reach = isNear ? 90 : FAR_REACH_M;
    for (let gx = bounds.minX - reach; gx < bounds.maxX + reach; gx += spacing) {
      for (let gz = bounds.minZ - reach; gz < bounds.maxZ + reach; gz += spacing) {
        const [r1, r2, r3, r4] = [rng(), rng(), rng(), rng()];
        const x = gx + (r1 - 0.5) * spacing;
        const z = gz + (r2 - 0.5) * spacing;
        const grove = THREE.MathUtils.smoothstep(valueNoise(x / 60 + 9, z / 60 + 4), 0.3, 0.7);
        if (r3 > 0.25 + 0.6 * grove) continue;
        const clearance = land.clearance(x, z);
        if (clearance < NEAR_REACH_M !== isNear || clearance < 2.5) continue;
        const y = land.heightAt(x, z);
        if (y < land.seaLevel + 1.5) continue;
        // Nothing grows on a cliff.
        if (Math.abs(land.heightAt(x + 2, z) - y) + Math.abs(land.heightAt(x, z + 2) - y) > 3.4) continue;
        const near = land.nearest(x, z);
        // Low growth where the view over the harbor is to stay open.
        const open = near.distance < 45 && street.openSides.some((range) => range.side === near.side && inRange(near.s, range));
        if (!town.reserve(new THREE.Matrix4().makeTranslation(x, 0, z), 2.6, 2.6, 4)) continue;
        let roll = r4;
        const species = open ? BUSH : Math.max(0, TREES.findIndex((tree) => (roll -= tree.share) < 0));
        forest.plant(x, y, z, species, isNear);
      }
    }
  }
  group.add(...forest.build());
  return group;
}
