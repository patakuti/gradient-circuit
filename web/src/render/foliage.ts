/**
 * Trees and long grass.
 *
 * Design ref: 02_design.md section 6.7.5. Where they grow; the trees themselves are
 * render/treeModels.ts, drawn by render/forest.ts.
 */

import * as THREE from "three";
import type { CircuitFacilities, SideRange } from "../course/facilities";
import { trackBounds } from "./environment";
import { Forest, shuffle } from "./forest";
import { forestAt, type Landscape } from "./landscape";
import { besideTrack, frameAt, rangeLength, type Roadside } from "./placement";
import { createRng } from "./scenery";
import { broadleaf, conifer, TreeShape, type Species } from "./treeModels";

const MODEL_REACH_M = 18; // beyond the level ground: closer trees are models, farther ones pictures
const NEAR_SPACING_M = 7.5;
const FAR_SPACING_M = 11;
const FAR_REACH_M = 620; // past the course; the haze and the ground's own color take over from there
const CHERRY_SPACING_M = 9;
const GRASS_SPACING_M = 0.5;

const WOODLAND: Species[] = [
  { height: 10, gaps: 0x36481f, share: 0.3, build: (rng) => broadleaf(rng, "broad", { height: 10, trunk: 3.2, crown: [4, 3.7], clumps: 7, cards: 13, card: 2.5 }) },
  { height: 8, gaps: 0x36481f, share: 0.22, build: (rng) => broadleaf(rng, "broad", { height: 8, trunk: 2, crown: [3.7, 3.1], clumps: 6, cards: 13, card: 2.4 }) },
  { height: 9, gaps: 0x36481f, share: 0.2, build: (rng) => broadleaf(rng, "young", { height: 9, trunk: 2.8, crown: [3.3, 3.4], clumps: 6, cards: 12, card: 2.2 }) },
  { height: 13, gaps: 0x36481f, share: 0.23, build: (rng) => conifer(rng, 13, 2.7) },
  { height: 6.5, gaps: 0xc9a3ae, share: 0.05, build: (rng) => broadleaf(rng, "blossom", { height: 6.5, trunk: 1.8, crown: [3.8, 2.3], clumps: 7, cards: 11, card: 2.1 }) },
];
const CHERRY = WOODLAND.length - 1;

export function buildFoliage(
  renderer: THREE.WebGLRenderer,
  track: Roadside,
  landscape: Landscape,
  facilities: CircuitFacilities,
  /** Barriers standing in grass, where some of it escapes the mower. */
  unmown: SideRange[],
): THREE.Group {
  const group = new THREE.Group();
  group.name = "foliage";
  const rng = createRng(3);
  const forest = new Forest(renderer, WOODLAND, rng);
  const plant = (x: number, z: number, species: number, isNear: boolean): void =>
    forest.plant(x, landscape.heightAt(x, z), z, species, isNear);
  const pickSpecies = (x: number, z: number): number => {
    // Conifers gather in stands instead of being sprinkled evenly.
    let roll = rng();
    const conifers = forestAt(x + 900, z - 700, 50) > 0.5 ? 3 : 0.35;
    const weights = WOODLAND.map((species, i) => species.share * (i === 3 ? conifers : 1));
    roll *= weights.reduce((a, b) => a + b);
    return Math.max(0, weights.findIndex((w) => (roll -= w) < 0));
  };

  plantCherries(track, landscape, facilities, (x, z) => plant(x, z, CHERRY, true));
  const bounds = trackBounds(track);
  const wander = (at: number, spacing: number): number => at + (rng() - 0.5) * spacing * 0.9;
  for (const [spacing, isNear] of [[NEAR_SPACING_M, true], [FAR_SPACING_M, false]] as const) {
    const reach = isNear ? 80 : FAR_REACH_M;
    for (let gx = bounds.minX - reach; gx < bounds.maxX + reach; gx += spacing) {
      for (let gz = bounds.minZ - reach; gz < bounds.maxZ + reach; gz += spacing) {
        const x = wander(gx, spacing);
        const z = wander(gz, spacing);
        const clearance = landscape.clearance(x, z);
        if (clearance < MODEL_REACH_M !== isNear) continue;
        if (rng() > forestAt(x, z, clearance) * 0.92 + (clearance > 5 ? 0.012 : 0)) continue;
        plant(x, z, pickSpecies(x, z), isNear);
      }
    }
  }

  group.add(...forest.build());
  group.add(...buildLongGrass(track, unmown, forest.leafMaterial));
  return group;
}

/** A loose row of cherry trees behind the barrier. */
function plantCherries(
  track: Roadside,
  landscape: Landscape,
  facilities: CircuitFacilities,
  plant: (x: number, z: number) => void,
): void {
  const rng = createRng(17);
  for (const range of facilities.cherryTrees) {
    for (let along = 0; along < rangeLength(track, range); along += CHERRY_SPACING_M) {
      for (const row of [0, 1]) {
        if (rng() < 0.2 + 0.25 * row) continue;
        const sample = track.sampleAt(range.sStart + along + (rng() - 0.5) * 4);
        const at = besideTrack(track, sample, range.side, 10 + row * 8 + rng() * 3, 0);
        if (landscape.clearance(at.x, at.z) > 1) plant(at.x, at.z);
      }
    }
  }
}

/** Grass the mower can't reach, along the foot of the barriers and behind them. */
function buildLongGrass(
  track: Roadside,
  ranges: SideRange[],
  material: THREE.Material,
): THREE.InstancedMesh[] {
  const rng = createRng(41);
  const tuft = new TreeShape();
  for (const angle of [0.3, 1.9]) {
    const right = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle));
    tuft.card(new THREE.Vector3(0, 0.42, 0), right, new THREE.Vector3(0, 0.9, 0), "grass", 0.6, new THREE.Vector3(0, 1, 0));
  }
  const geometry = tuft.build();
  const chunks = new Map<number, THREE.Matrix4[]>();
  for (const range of ranges) {
    for (let along = 0; along < rangeLength(track, range); along += GRASS_SPACING_M) {
      if (rng() < 0.3) continue;
      const s = range.sStart + along + rng() * GRASS_SPACING_M;
      const behind = rng();
      const frame = frameAt(track, s, range.side, 0.2 + 3.4 * behind * behind);
      const scale = 0.35 + 0.5 * rng();
      frame.multiply(new THREE.Matrix4().makeRotationY(rng() * Math.PI)).scale(new THREE.Vector3(scale * 1.2, scale, scale * 1.2));
      const chunk = Math.floor((((s % track.length) + track.length) % track.length) / 120) * 2 + (range.side === "left" ? 0 : 1);
      const list = chunks.get(chunk);
      if (list) list.push(frame);
      else chunks.set(chunk, [frame]);
    }
  }
  return [...chunks.values()].map((matrices) => {
    const mesh = new THREE.InstancedMesh(geometry, material, matrices.length);
    shuffle(matrices, rng).forEach((matrix, i) => mesh.setMatrixAt(i, matrix));
    mesh.name = "longGrass";
    mesh.userData.noShadow = true;
    mesh.userData.fullCount = matrices.length;
    return mesh;
  });
}
