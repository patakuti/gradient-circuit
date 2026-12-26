/**
 * Ground-connecting "embankment" ribbon: closes the gap between the
 * trackside edge (barrier.ts's line) and the flat ground plane
 * (environment.ts), which otherwise sit at very different heights on a
 * course with real elevation change (Monaco) -- see 02_design.md 6.7.1 for
 * the symptoms this fixes (floating buildings, see-through ground beside
 * curbs, buildings viewed from underneath on a downhill) and the root
 * cause.
 *
 * Design ref: 02_design.md section 6.7.1.
 */

import * as THREE from "three";
import { add, scale } from "../sim/vec";
import type { CourseFeature } from "../course/catalog";
import type { Track, TrackSample } from "../sim/track";
import { buildStrip, enableShadows } from "./scenery";
import { EMBANKMENT_WALL_COLOR_STREET, groundShelfOffset } from "./cityScenery";
import { createTerrainSampler, TERRAIN_COLOR } from "./terrain";

/**
 * `[sStart, sEnd)`, split into 1-2 non-wrapping sub-ranges (`sStart > sEnd`
 * wraps past the loop's s=0 seam, same convention as `noBuilding`/
 * `embankment` CourseFeatures -- course/catalog.ts's doc comment).
 * `buildStrip`'s own `range` param has no wrap support, hence the split.
 */
function splitWrappingRange(sStart: number, sEnd: number, length: number): Array<{ sStart: number; sEnd: number }> {
  if (sStart <= sEnd) return [{ sStart, sEnd }];
  return [
    { sStart, sEnd: length },
    { sStart: 0, sEnd },
  ];
}

/**
 * The full loop `[0, length)` minus the given (possibly wrapping) ranges,
 * as non-wrapping remaining ranges -- design 6.7.1, P30 seventh follow-up:
 * used to build the "elsewhere" (terrain-following) segments of the
 * embankment separately from the fixed-floor zone segments, so the two
 * can use different materials (see
 * buildEmbankment() below) instead of one ribbon whose color would
 * otherwise have to be uniform end to end.
 */
function complementRanges(
  ranges: Array<{ sStart: number; sEnd: number }>,
  length: number,
): Array<{ sStart: number; sEnd: number }> {
  const intervals: Array<[number, number]> = [];
  for (const r of ranges) {
    for (const split of splitWrappingRange(r.sStart, r.sEnd, length)) intervals.push([split.sStart, split.sEnd]);
  }
  intervals.sort((a, b) => a[0] - b[0]);
  const merged: Array<[number, number]> = [];
  for (const [s, e] of intervals) {
    const last = merged[merged.length - 1];
    if (last && s <= last[1]) last[1] = Math.max(last[1], e);
    else merged.push([s, e]);
  }
  const remaining: Array<{ sStart: number; sEnd: number }> = [];
  let cursor = 0;
  for (const [s, e] of merged) {
    if (s > cursor) remaining.push({ sStart: cursor, sEnd: s });
    cursor = Math.max(cursor, e);
  }
  if (cursor < length) remaining.push({ sStart: cursor, sEnd: length });
  return remaining;
}

/**
 * The embankment's own horizontal position: the street ground shelf's outer
 * edge (design 6.7.1, P30 fifth follow-up). The visible ground, and the
 * buildings on it, continue past the barrier for up to `GROUND_SHELF_REACH_M`;
 * starting the cliff at the barrier would leave them floating. Reuses
 * cityScenery.ts's `groundShelfOffset()` so the two can't drift apart.
 */
function edgeAt(
  track: Track,
  sample: TrackSample,
  side: "left" | "right",
  features: CourseFeature[],
): { x: number; y: number; z: number } {
  const sign = side === "left" ? 1 : -1;
  return add(sample.position, scale(sample.normal, groundShelfOffset(track, sample, side, features) * sign));
}

/**
 * Two kinds of segments per side (design 6.7.1, P30 third/fourth/seventh
 * follow-ups):
 * 1. At each explicit `embankment` CourseFeature (Monaco's two hand-placed
 *    zones), an open strip at that feature's own fixed `floorY`, in
 *    `wallMaterial` (a pale stone tone matching the buildings above).
 * 2. Everywhere else, an open strip dropped to the terrain heightfield's
 *    own height at this exact (x, z), in `terrainMaterial`: the terrain's own
 *    color, so no seam shows where the two meshes meet.
 */
export function buildEmbankment(track: Track, features: CourseFeature[], groundY: number): THREE.Group {
  // A pale stone tone matching the buildings above (user: "壁面はビルの側面と同様の淡色系").
  const wallMaterial = new THREE.MeshStandardMaterial({
    color: EMBANKMENT_WALL_COLOR_STREET,
    roughness: 1.0,
    side: THREE.DoubleSide,
  });
  const terrainMaterial = new THREE.MeshStandardMaterial({ color: TERRAIN_COLOR, roughness: 1.0, side: THREE.DoubleSide });
  const embankmentFeatures = features.filter((f) => f.type === "embankment");
  const terrain = createTerrainSampler(track, groundY, features);

  const group = new THREE.Group();
  group.name = "embankment";
  for (const side of ["left", "right"] as const) {
    const topAt = (sample: TrackSample) => edgeAt(track, sample, side, features);
    const sideFeatures = embankmentFeatures.filter((f) => f.side === undefined || f.side === side);

    for (const feature of sideFeatures) {
      const floorY = feature.floorY as number; // required for type "embankment", see catalog.ts
      for (const range of splitWrappingRange(feature.sStart, feature.sEnd, track.length)) {
        const geometry = buildStrip(track, topAt, (sample) => ({ ...topAt(sample), y: floorY }), range);
        group.add(new THREE.Mesh(geometry, wallMaterial));
      }
    }

    const zoneRanges = sideFeatures.flatMap((f) => splitWrappingRange(f.sStart, f.sEnd, track.length));
    for (const range of complementRanges(zoneRanges, track.length)) {
      const geometry = buildStrip(
        track,
        topAt,
        (sample) => {
          const edge = topAt(sample);
          return { x: edge.x, y: terrain.heightAt(edge.x, edge.z), z: edge.z };
        },
        range,
      );
      group.add(new THREE.Mesh(geometry, terrainMaterial));
    }
  }
  enableShadows(group);
  return group;
}
