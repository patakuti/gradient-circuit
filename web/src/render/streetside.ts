/**
 * What lines a street course: guardrails with a catch fence on top all the way
 * around, plastic barriers on the outside of corners, signboards and lamps.
 *
 * Design ref: 02_design.md section 6.7.6. As on a permanent circuit
 * (render/trackside.ts), the visible face of every barrier stands exactly on
 * sim/surface.ts's barrierOffsetAt(), where the car stops.
 */

import * as THREE from "three";
import type { Side, SideRange } from "../course/facilities";
import type { CityLand } from "./cityLand";
import { createSoftBarrierTexture } from "./cityTextures";
import { frameAt, inRange, PartList, sweepMesh, type Roadside } from "./placement";
import { along, buildFences, buildGuardrails, buildSignboards, railOffsetAt } from "./trackside";

const SIDES = ["left", "right"] as const;

const SOFT_DEPTH_M = 0.9;
const SOFT_HEIGHT_M = 1.05;
const SOFT_TILE_M = 12;
const FENCE_BEHIND_M = 0.3; // behind the rail
const CHUNK_M = 210;
const LAMP_SPACING_M = 27;

export function buildStreetside(
  track: Roadside,
  land: CityLand,
  street: { softBarriers: SideRange[]; signboards: SideRange[]; openSides: SideRange[] },
  tunnel: { sStart: number; sEnd: number } | undefined,
  lightAt: (s: number) => number,
): THREE.Group {
  const group = new THREE.Group();
  group.name = "streetside";
  const { softBarriers } = street;
  const railOffset = (side: Side, s: number): number => railOffsetAt(track, softBarriers, side, s, SOFT_DEPTH_M);

  // In pieces, so the ones out of view cost nothing.
  const pieces = (from: number, length: number): SideRange[] => {
    const n = Math.ceil(length / CHUNK_M);
    return SIDES.flatMap((side) =>
      Array.from({ length: n }, (_, i) => {
        const sStart = (from + (i / n) * length) % track.length;
        return { sStart, sEnd: sStart + length / n, side };
      }),
    );
  };
  group.add(buildGuardrails(track, pieces(0, track.length), railOffset, { step: 1, lightAt }));
  const fenced = tunnel ? pieces(tunnel.sEnd + 3, track.length - (tunnel.sEnd - tunnel.sStart) - 6) : pieces(0, track.length);
  group.add(buildFences(track, fenced, (side, s) => railOffset(side, s) + FENCE_BEHIND_M));
  group.add(buildSoftBarriers(track, softBarriers));
  group.add(
    buildSignboards(
      track,
      street.signboards,
      (side, s) => railOffset(side, s) + FENCE_BEHIND_M - 0.12,
      (s) => !(tunnel && inRange(s, tunnel)),
    ),
  );
  group.add(buildLamps(track, land, street.openSides));
  return group;
}

function buildSoftBarriers(track: Roadside, ranges: SideRange[]): THREE.Mesh {
  const mesh = sweepMesh(
    track,
    ranges,
    (_sample, fromStart, toEnd) => {
      // Close the ends by pinching the last row onto the front.
      const depth = Math.min(fromStart, toEnd) < 0.01 ? 0.02 : SOFT_DEPTH_M;
      return [
        [{ out: 0, up: -0.02, u: 0 }, { out: 0, up: SOFT_HEIGHT_M, u: 1 }],
        [{ out: 0, up: SOFT_HEIGHT_M, u: 0 }, { out: depth, up: SOFT_HEIGHT_M, u: 0.34 }],
        [{ out: depth, up: SOFT_HEIGHT_M, u: 1 }, { out: depth, up: -0.02, u: 0 }],
      ];
    },
    new THREE.MeshStandardMaterial({ map: createSoftBarrierTexture(), roughness: 0.55 }),
    { step: 1, vTile: SOFT_TILE_M },
  );
  mesh.name = "softBarriers";
  return mesh;
}

/** Street lamps with a globe on each arm, along the promenades. */
function buildLamps(track: Roadside, land: CityLand, openSides: SideRange[]): THREE.Mesh {
  const parts = new PartList();
  const iron = 0x2f3a38;
  const coast: SideRange = { sStart: 1790, sEnd: 2870, side: "left" };
  for (const range of [...openSides, coast]) {
    for (const s of along(track, range, LAMP_SPACING_M).slice(1, -1)) {
      const width = land.terraceAt(s, range.side);
      if (width < 3) continue;
      const frame = frameAt(track, s, range.side, Math.min(width - 0.8, 3.4));
      parts.bar(frame, [0, -0.2, 0], [0, 0.8, 0], 0.3, iron, 8);
      parts.bar(frame, [0, 0.8, 0], [0, 5.2, 0], 0.13, iron, 6);
      for (const x of [-0.65, 0.65]) {
        parts.bar(frame, [0, 4.7, 0], [x, 5.1, 0], 0.06, iron, 4);
        const globe = new THREE.Matrix4().makeTranslation(x, 5.35, 0);
        parts.add(new THREE.IcosahedronGeometry(0.24, 1), 0xf4f1e6, frame.clone().multiply(globe));
      }
    }
  }
  return parts.build("streetLamps", { roughness: 0.45 });
}
