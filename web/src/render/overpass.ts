/**
 * The bridge where a figure-eight course crosses over itself.
 *
 * Design ref: 02_design.md section 6.7.5. The crossing is found from the
 * course data; the land around it is shaped by render/landscape.ts.
 */

import * as THREE from "three";
import type { SideRange } from "../course/facilities";
import { PartList, sweepMesh, type Roadside } from "./placement";
import { createConcreteTexture } from "./circuitTextures";

const NEAR_S_M = 150; // points closer than this along the lap are the same stretch of road
const WALL_OUT_M = 1.3; // the abutments stand this far outside the lower road's barriers
const DECK_OUT_M = 0.9; // the deck's edges are this far outside the upper road's barriers
const DECK_OVERLAP_M = 14; // the deck reaches this far past the abutments, over the climbing land
const DECK_DEPTH_M = 1;
const WING_M = 16; // retaining walls continue past the deck
const CONCRETE_TILE_M = 6;

export interface Overpass {
  upperS: number;
  lowerS: number;
  /** The upper road's stretch on the bridge. */
  deck: { sStart: number; sEnd: number };
  /** The lower road's stretch beneath it. */
  under: { sStart: number; sEnd: number };
}

export function findOverpass(track: Roadside): Overpass | null {
  const step = 2;
  const points: { s: number; x: number; y: number; z: number }[] = [];
  for (let s = 0; s < track.length; s += step) points.push({ s, ...track.sampleAt(s).position });
  let best = { distance: 4, a: points[0], b: points[0] };
  for (const [i, a] of points.entries()) {
    for (let j = i + NEAR_S_M / step; j < points.length - Math.max(0, NEAR_S_M / step - i); j++) {
      const b = points[j];
      const distance = Math.hypot(a.x - b.x, a.z - b.z);
      if (distance < best.distance) best = { distance, a, b };
    }
  }
  const { a, b } = best;
  if (a === b) return null;
  const [upper, lower] = a.y > b.y ? [a, b] : [b, a];
  return {
    upperS: upper.s,
    lowerS: lower.s,
    deck: overlap(track, upper.s, DECK_OUT_M, lower.s, WALL_OUT_M),
    under: overlap(track, lower.s, WALL_OUT_M, upper.s, DECK_OUT_M),
  };
}

/** The part of the road at `s` lying over or under the road at `otherS`, each reaching `out` past its barriers. */
function overlap(
  track: Roadside,
  s: number,
  out: number,
  otherS: number,
  otherOut: number,
): { sStart: number; sEnd: number } {
  const other = track.sampleAt(otherS);
  const [otherLeft, otherRight] = [track.barrierAt(other, "left") + otherOut, track.barrierAt(other, "right") + otherOut];
  const inside = (at: number): boolean => {
    const sample = track.sampleAt(at);
    return [-track.barrierAt(sample, "right") - out, 0, track.barrierAt(sample, "left") + out].some((d) => {
      const p = track.positionAt(at, d);
      const across = (p.x - other.position.x) * other.normal.x + (p.z - other.position.z) * other.normal.z;
      return across < otherLeft && across > -otherRight;
    });
  };
  let sStart = s;
  let sEnd = s;
  while (s - sStart < 60 && inside(sStart - 1)) sStart--;
  while (sEnd - s < 60 && inside(sEnd + 1)) sEnd++;
  return { sStart, sEnd };
}

/** The stretches where the upper road's edge is the bridge instead of a grassy shoulder. */
export function bridgeEdges(overpass: Overpass | null): SideRange[] {
  if (!overpass) return [];
  const { sStart, sEnd } = overpass.deck;
  return (["left", "right"] as const).map((side) => ({
    sStart: sStart - DECK_OVERLAP_M,
    sEnd: sEnd + DECK_OVERLAP_M,
    side,
  }));
}

/** The parapet itself is one of render/trackside.ts's concrete walls. */
export function buildOverpass(track: Roadside, overpass: Overpass): THREE.Group {
  const group = new THREE.Group();
  group.name = "overpass";
  const concrete = new THREE.MeshStandardMaterial({ map: createConcreteTexture(), roughness: 0.92 });
  const edges = bridgeEdges(overpass);
  const deckHalf = track.sampleAt(overpass.upperS);
  const width = deckHalf.widthLeft + deckHalf.widthRight + 14;

  // Deck: the visible edge beams and the underside.
  group.add(
    sweepMesh(
      track,
      edges,
      () => [
        [{ out: 0.45, up: 0.35, u: 0 }, { out: 0.45, up: -DECK_DEPTH_M, u: 1.35 / CONCRETE_TILE_M }],
        [{ out: 0.45, up: -DECK_DEPTH_M, u: 0 }, { out: -width / 2, up: -DECK_DEPTH_M, u: width / 2 / CONCRETE_TILE_M }],
      ],
      concrete,
      { vTile: CONCRETE_TILE_M },
    ),
  );

  // Abutments, stepping down into the banks past the deck.
  const upperY = track.sampleAt(overpass.upperS).position.y;
  const { sStart, sEnd } = overpass.under;
  const walls = (["left", "right"] as const).map((side) => ({ sStart: sStart - WING_M, sEnd: sEnd + WING_M, side }));
  group.add(
    sweepMesh(
      track,
      walls,
      (sample, fromStart, toEnd) => {
        const top = upperY - DECK_DEPTH_M + 0.05 - sample.position.y;
        const up = THREE.MathUtils.lerp(0.4, top, THREE.MathUtils.clamp(Math.min(fromStart, toEnd) / (WING_M - 3), 0, 1));
        return [
          [{ out: WALL_OUT_M, up: -0.5, u: 0 }, { out: WALL_OUT_M, up, u: up / CONCRETE_TILE_M }],
          [{ out: WALL_OUT_M, up, u: 0 }, { out: WALL_OUT_M + 0.5, up, u: 0.1 }],
        ];
      },
      concrete,
      { vTile: CONCRETE_TILE_M },
    ),
  );

  // Girders under the deck, along the upper road.
  const girders = new PartList();
  const deckLength = overpass.deck.sEnd - overpass.deck.sStart + 6;
  const middle = (overpass.deck.sStart + overpass.deck.sEnd) / 2;
  const at = track.sampleAt(middle);
  const frame = new THREE.Matrix4()
    .lookAt(new THREE.Vector3(), new THREE.Vector3(at.tangent.x, at.tangent.y, at.tangent.z), new THREE.Vector3(0, 1, 0))
    .setPosition(at.position.x, at.position.y, at.position.z);
  // +X to the right of the road
  const [girderLeft, girderRight] = [-track.barrierAt(at, "left") + 1.6, track.barrierAt(at, "right") - 1.6];
  for (let i = 0; i <= 5; i++) {
    const x = THREE.MathUtils.lerp(girderLeft, girderRight, i / 5);
    girders.box(frame, [x, -DECK_DEPTH_M - 0.25, 0], [0.5, 0.55, deckLength], 0x8d8d87);
  }
  group.add(girders.build("girders", { roughness: 0.9 }));
  return group;
}
