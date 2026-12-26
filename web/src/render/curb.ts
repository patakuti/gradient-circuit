/**
 * Curbs with a real cross-section: a ramp up from the road, a flat top and a
 * back face, so there is no gap to see through at the road's edge.
 *
 * Design ref: 02_design.md section 6.7.4. Shared by render/circuitScenery.ts
 * (all the way around) and render/cityScenery.ts (single corners).
 */

import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { CURB_BAND } from "../sim/surface";
import type { TrackSample } from "../sim/track";
import type { Vec3 } from "../sim/vec";
import type { TrackLine } from "./placement";
import { buildStrip } from "./scenery";
import { createCurbTexture } from "./textures";

const HEIGHT_M = 0.05;
const RAMP_M = 0.14; // width of the slope up from the road
const BURIED_M = 0.02; // the back face reaches this far below the road (more would show under the crossover bridge)
const OVERLAP_M = 0.03; // the ramp starts slightly under the road's edge
const TILE_M = 16; // texture length: four red and four white blocks
const END_TAPER_M = 2.5; // a partial curb sinks into the road at its ends

/** (distance out from the road's edge, height as a fraction of HEIGHT_M, texture u) */
const PROFILE = [
  { out: -OVERLAP_M, y: -OVERLAP_M / RAMP_M, u: 0 },
  { out: RAMP_M, y: 1, u: 0.28 },
  { out: CURB_BAND.width, y: 1, u: 0.97 },
  { out: CURB_BAND.width, y: -BURIED_M / HEIGHT_M, u: 1 },
];

export function createCurbMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ map: createCurbTexture(), roughness: 0.75, side: THREE.DoubleSide });
}

export function buildCurbGeometry(
  track: TrackLine,
  side: "left" | "right",
  range?: { sStart: number; sEnd: number },
): THREE.BufferGeometry {
  const sign = side === "left" ? 1 : -1;
  const pointAt = (sample: TrackSample, { out, y }: { out: number; y: number }): Vec3 => {
    const d = ((side === "left" ? sample.widthLeft : sample.widthRight) + out) * sign;
    const taper = range
      ? THREE.MathUtils.smoothstep(Math.min(sample.s - range.sStart, range.sEnd - sample.s), 0, END_TAPER_M)
      : 1;
    return {
      x: sample.position.x + sample.normal.x * d,
      y: sample.position.y + (y > 0 ? y * taper : y) * HEIGHT_M,
      z: sample.position.z + sample.normal.z * d,
    };
  };

  // One strip per face keeps the edges between them crisp.
  const faces = PROFILE.slice(1).map((outer, i) => {
    const inner = PROFILE[i];
    const strip = buildStrip(track, (s) => pointAt(s, inner), (s) => pointAt(s, outer), range, TILE_M);
    const uv = strip.getAttribute("uv");
    for (let v = 0; v < uv.count; v++) uv.setX(v, v % 2 === 0 ? inner.u : outer.u);
    return strip;
  });
  return mergeGeometries(faces);
}
