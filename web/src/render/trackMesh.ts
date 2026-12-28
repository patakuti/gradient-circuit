/**
 * Road-surface mesh generation from a Track.
 *
 * Design ref: 02_design.md sections 6.7 / 6.7.4. A triangle strip: for each
 * sample, a left/right edge point offset from the centerline by widthLeft/
 * widthRight along the (horizontal) normal; two triangles connect each pair
 * of adjacent samples. The loop is closed by a second row at sample 0's
 * position, so along-track coordinates run to the full length instead of
 * jumping back to 0 within the last segment.
 */

import * as THREE from "three";
import type { Track } from "../sim/track";
import type { CourseOption } from "../course/catalog";
import { curbShapeAt } from "../sim/surface";
import { ASPHALT_TILE_M, createRoadMaterial } from "./roadSurface";
import type { RoadWear } from "./roadWear";
import { weldLoopNormals } from "./scenery";
import { shadeStrip } from "./tunnelShade";

export function buildTrackMesh(
  track: Track,
  { kind, features = [], curbs = [] }: CourseOption,
  wear: RoadWear,
): THREE.Mesh {
  const rows = track.count + 1;
  const positions = new Float32Array(rows * 2 * 3);
  const uvs = new Float32Array(rows * 2 * 2);
  const roadPositions = new Float32Array(rows * 2 * 2); // (d, s)
  const roadProfiles = new Float32Array(rows * 2 * 3); // (widthLeft, widthRight, rubber), same on both edges

  const edgeLines = new Float32Array(rows * 2 * 2); // white line at the (left, right) edge: 1, or 0 where a street curb takes its place
  /** Fades out within the first few centimeters of a curb's width. */
  const edgeLineAt = (s: number, side: "left" | "right"): number => {
    const curb = curbs.find((c) => c.side === side && s >= c.sStart && s < c.sEnd);
    return curb && !curb.gap ? Math.max(0, 1 - curbShapeAt(curb, s).width / 0.3) : 1;
  };

  for (let i = 0; i < rows; i++) {
    const s = i * track.ds;
    const lines = [edgeLineAt(s, "left"), edgeLineAt(s, "right")];
    const { position, normal, widthLeft, widthRight } = track.sampleAt(s);
    for (const [side, d] of [widthLeft, -widthRight].entries()) {
      const vertex = i * 2 + side;
      positions.set([position.x + normal.x * d, position.y + normal.y * d, position.z + normal.z * d], vertex * 3);
      uvs.set([d / ASPHALT_TILE_M, s / ASPHALT_TILE_M], vertex * 2);
      roadPositions.set([d, s], vertex * 2);
      roadProfiles.set([widthLeft, widthRight, wear.rubber[i % track.count]], vertex * 3);
      edgeLines.set(lines, vertex * 2);
    }
  }

  const indices: number[] = [];
  for (let i = 0; i < track.count; i++) {
    const l0 = i * 2, r0 = i * 2 + 1;
    const l1 = l0 + 2, r1 = r0 + 2;
    // two triangles per segment, both wound so the normal faces "up"
    // given left/right vertex order and increasing s direction.
    indices.push(l0, r0, l1);
    indices.push(r0, r1, l1);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  geometry.setAttribute("roadPosition", new THREE.BufferAttribute(roadPositions, 2));
  geometry.setAttribute("roadProfile", new THREE.BufferAttribute(roadProfiles, 3));
  geometry.setAttribute("roadEdgeLine", new THREE.BufferAttribute(edgeLines, 2));
  geometry.setIndex(indices);
  shadeStrip(geometry, track, features);
  geometry.computeVertexNormals(); // area-weighted average, per design 6.7
  weldLoopNormals(geometry);

  const mesh = new THREE.Mesh(geometry, createRoadMaterial(kind, track.length));
  mesh.castShadow = true; // the crossover bridge shades the road beneath it
  mesh.receiveShadow = true;
  mesh.name = "trackSurface";
  return mesh;
}
