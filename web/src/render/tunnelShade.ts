/**
 * How dark a tunnel is along the course.
 *
 * Design ref: 02_design.md section 6.7.3. Image-based light ignores
 * occlusion, so without this a tunnel's inside would be lit by the open sky
 * even though the shadow maps correctly block the sun.
 */

import * as THREE from "three";
import type { Track } from "../sim/track";
import type { CourseFeature } from "../course/catalog";

const MOUTH_FADE_M = 22; // daylight reaches this far in from each end
const INSIDE_LIGHT = 0.3; // remaining brightness deep inside (the ceiling lamps)

/** 0 outside, rising smoothly to 1 deep inside a tunnel. */
export function tunnelDepthAt(s: number, features: CourseFeature[]): number {
  let depth = 0;
  for (const feature of features) {
    if (feature.type !== "tunnel") continue;
    const inside = Math.min(s - feature.sStart, feature.sEnd - s);
    depth = Math.max(depth, THREE.MathUtils.smoothstep(inside, 0, MOUTH_FADE_M));
  }
  return depth;
}

/** Brightness multiplier for surfaces at `s`: 1 outside, INSIDE_LIGHT deep inside. */
export function tunnelLightAt(s: number, features: CourseFeature[]): number {
  return 1 - (1 - INSIDE_LIGHT) * tunnelDepthAt(s, features);
}

/**
 * Bakes the tunnel darkness into a strip's vertex colors. Works on any
 * geometry laid out as two vertices per track sample (render/scenery.ts's
 * buildStrip(), render/trackMesh.ts), starting at `sStart`. The material
 * needs `vertexColors: true`.
 */
export function shadeStrip(
  geometry: THREE.BufferGeometry,
  track: Track,
  features: CourseFeature[],
  sStart = 0,
): THREE.BufferGeometry {
  const count = geometry.getAttribute("position").count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    colors.fill(tunnelLightAt(sStart + Math.floor(i / 2) * track.ds, features), i * 3, i * 3 + 3);
  }
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return geometry;
}
