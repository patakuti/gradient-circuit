/**
 * The seafront tunnel: lit inside, faced with stone at both mouths, with a
 * promenade on its roof.
 *
 * Design ref: 02_design.md section 6.7.6.
 */

import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import type { CourseFeature } from "../course/catalog";
import type { Side, SideRange } from "../course/facilities";
import type { CityLand } from "./cityLand";
import { createPavingTexture, createStoneWallTextures } from "./cityTextures";
import { frameAt, PartList, sweepMesh, type Profile, type Roadside, type SweepOptions } from "./placement";

const WALL_OUT_M = 0.9;
const CEILING_M = 4.7;
/** Above the road; the land around it (render/cityLand.ts) and the buildings on top build on this. */
export const TUNNEL_ROOF_M = 5.6;
const LANDWARD_ROOF_M = 11; // the roof slab reaches this far over the land
const PANEL_BOTTOM_M = 1.1;
const PANEL_TOP_M = 3.3;
const LAMP_OUT_M = -1.5; // over each lane, inside the barrier line
const SEA_WALL_OUT_M = 1.9;
const RIB_SPACING_M = 9;
const STONE_TILE_M = 5;

export function buildTunnel(track: Roadside, land: CityLand, feature: CourseFeature, lightAt: (s: number) => number): THREE.Group {
  const group = new THREE.Group();
  group.name = "tunnel";
  const { sStart, sEnd } = feature;
  const sides: SideRange[] = (["left", "right"] as const).map((side) => ({ sStart, sEnd, side }));
  const inside: SweepOptions = { step: 2, lightAt };
  const add = (ranges: SideRange[], profile: Profile, material: THREE.Material, options: SweepOptions): THREE.Mesh => {
    const mesh = sweepMesh(track, ranges, profile, material, options);
    group.add(mesh);
    return mesh;
  };
  const lit = (color: number, roughness: number): THREE.MeshStandardMaterial =>
    new THREE.MeshStandardMaterial({ color, roughness, vertexColors: true });

  // Kerb, dark dado, glazed panels and the vaulted corner up to the ceiling.
  add(sides, () => [
    [{ out: -0.1, up: 0, u: 0 }, { out: WALL_OUT_M, up: 0, u: 1 }],
    [{ out: WALL_OUT_M, up: 0, u: 0 }, { out: WALL_OUT_M, up: PANEL_BOTTOM_M, u: 1 }],
  ], lit(0x55585a, 0.9), inside);
  add(sides, () => [[{ out: WALL_OUT_M, up: PANEL_BOTTOM_M, u: 0 }, { out: WALL_OUT_M, up: PANEL_TOP_M, u: 1 }]], lit(0xd8d5c8, 0.32), inside);
  add(sides, (sample) => {
    // Both halves of the ceiling meet over the middle of the road.
    const middle = -track.barrierAt(sample, "left") / 2 - track.barrierAt(sample, "right") / 2;
    return [
      [{ out: WALL_OUT_M, up: PANEL_TOP_M, u: 0 }, { out: WALL_OUT_M - 1, up: CEILING_M - 0.25, u: 0.3 }],
      [{ out: WALL_OUT_M - 1, up: CEILING_M - 0.25, u: 0.3 }, { out: WALL_OUT_M - 1.9, up: CEILING_M, u: 0.5 }],
      [{ out: WALL_OUT_M - 1.9, up: CEILING_M, u: 0.5 }, { out: middle, up: CEILING_M, u: 1 }],
    ];
  }, lit(0x77797a, 0.9), inside);

  // Two unbroken rows of lamps.
  const lamps = add(sides, () => [
    [{ out: LAMP_OUT_M, up: CEILING_M - 0.12, u: 0 }, { out: LAMP_OUT_M - 0.34, up: CEILING_M - 0.12, u: 1 }],
  ], new THREE.MeshStandardMaterial({ color: 0x8a8560, emissive: 0xffe9bd, emissiveIntensity: 3.2 }), { step: 2 });
  lamps.name = "tunnelLamps";
  lamps.userData.noShadow = true;
  add(sides, () => [
    [{ out: LAMP_OUT_M + 0.08, up: CEILING_M, u: 0 }, { out: LAMP_OUT_M + 0.08, up: CEILING_M - 0.16, u: 0 }],
    [{ out: LAMP_OUT_M - 0.42, up: CEILING_M, u: 0 }, { out: LAMP_OUT_M - 0.42, up: CEILING_M - 0.16, u: 0 }],
  ], lit(0x2c2e30, 0.7), inside);

  const ribs = new PartList();
  const signs: THREE.BufferGeometry[] = [];
  // Ribs, extinguisher niches and signs break up the walls at speed.
  for (let s = sStart + RIB_SPACING_M; s < sEnd - 2; s += RIB_SPACING_M) {
    const light = lightAt(s);
    const shade = (hex: number): THREE.Color => new THREE.Color(hex).multiplyScalar(light);
    for (const side of ["left", "right"] as const) {
      const frame = frameAt(track, s, side, WALL_OUT_M);
      ribs.box(frame, [0, CEILING_M / 2 - 0.4, 0], [0.28, CEILING_M - 0.8, 0.14], shade(0x6d7072));
      const index = Math.round((s - sStart) / RIB_SPACING_M);
      if (index % 6 === 3) {
        ribs.box(frame, [2.5, 1.9, 0], [1.1, 1.5, 0.08], shade(0xb3261f));
        signs.push(new THREE.PlaneGeometry(1, 0.42).rotateY(Math.PI).applyMatrix4(frame.clone().multiply(new THREE.Matrix4().makeTranslation(2.5, 3, -0.06))));
      }
    }
  }
  const ribMesh = ribs.build("tunnelRibs", { roughness: 0.85 });
  ribMesh.userData.noShadow = true;
  group.add(ribMesh);
  group.add(new THREE.Mesh(mergeGeometries(signs), new THREE.MeshStandardMaterial({ color: 0x06200f, emissive: 0x1fd46a, emissiveIntensity: 1.2 })));

  group.add(...buildOutside(track, land, sides));
  for (const [s, outward] of [[sStart, 1], [sEnd, -1]] as const) group.add(buildPortal(track, s, outward));
  return group;
}

/** The sea wall, and the roof with its balustrade. */
function buildOutside(track: Roadside, land: CityLand, sides: SideRange[]): THREE.Mesh[] {
  const stone = new THREE.MeshStandardMaterial({ ...createStoneWallTextures(), roughness: 0.95 });
  const [left, right] = sides;
  const u = (up: number): number => up / STONE_TILE_M;
  const seaWall = sweepMesh(track, [left], (sample) => {
    const bottom = land.seaLevel - 2 - sample.position.y;
    const top = TUNNEL_ROOF_M + 0.9;
    return [
      [{ out: SEA_WALL_OUT_M, up: top, u: u(top) }, { out: SEA_WALL_OUT_M + 0.5, up: bottom, u: u(bottom) }],
      [{ out: SEA_WALL_OUT_M - 0.4, up: top, u: 0 }, { out: SEA_WALL_OUT_M, up: top, u: 0.08 }],
      [{ out: SEA_WALL_OUT_M - 0.4, up: TUNNEL_ROOF_M, u: 0 }, { out: SEA_WALL_OUT_M - 0.4, up: top, u: 0.2 }],
    ];
  }, stone, { vTile: STONE_TILE_M });
  const reach = (side: Side): number => (side === "left" ? SEA_WALL_OUT_M - 0.3 : LANDWARD_ROOF_M);
  const roof = [left, right].map((range) =>
    sweepMesh(track, [range], (sample) => {
      const middle = -(track.barrierAt(sample, "left") + track.barrierAt(sample, "right")) / 2;
      return [
        [{ out: middle, up: TUNNEL_ROOF_M, u: 0 }, { out: reach(range.side), up: TUNNEL_ROOF_M, u: (reach(range.side) - middle) / 4 }],
        [{ out: reach(range.side), up: TUNNEL_ROOF_M, u: 0 }, { out: reach(range.side), up: TUNNEL_ROOF_M - 1.2, u: 0.3 }],
      ];
    }, new THREE.MeshStandardMaterial({ map: createPavingTexture(), roughness: 0.92 }), { vTile: 4 }),
  );
  return [seaWall, ...roof];
}

/** A stone front around the opening. `outward`: 1 at the entrance, -1 at the exit. */
function buildPortal(track: Roadside, s: number, outward: 1 | -1): THREE.Mesh {
  const at = track.sampleAt(s);
  // +X to the right of the road, -Z along the lap.
  const frame = new THREE.Matrix4()
    .lookAt(new THREE.Vector3(), new THREE.Vector3(at.tangent.x, 0, at.tangent.z), new THREE.Vector3(0, 1, 0))
    .setPosition(at.position.x, at.position.y, at.position.z);
  const left = -(track.barrierAt(at, "left") + WALL_OUT_M);
  const right = track.barrierAt(at, "right") + WALL_OUT_M;
  const outer = [left - 1.3, right + 10] as const;
  const stone = 0xd8ccb2;
  const trim = 0xeee6d3;
  const parts = new PartList();
  const slab = (x0: number, x1: number, y0: number, y1: number, depth: number, color: number): void =>
    parts.box(frame, [(x0 + x1) / 2, (y0 + y1) / 2, (outward * depth) / 4], [x1 - x0, y1 - y0, depth], color);
  slab(outer[0], left, -9, TUNNEL_ROOF_M + 1.2, 1.2, stone);
  slab(right, outer[1], -1, TUNNEL_ROOF_M + 1.2, 1.2, stone);
  slab(left, right, CEILING_M, TUNNEL_ROOF_M + 1.2, 1.2, stone);
  slab(outer[0] - 0.2, outer[1] + 0.2, TUNNEL_ROOF_M + 1.2, TUNNEL_ROOF_M + 1.55, 1.8, trim); // coping
  slab(outer[0] - 0.1, outer[1] + 0.1, TUNNEL_ROOF_M - 0.35, TUNNEL_ROOF_M - 0.1, 1.5, trim); // string course
  slab(left - 0.5, left, 0, CEILING_M + 0.45, 1.6, trim);
  slab(right, right + 0.5, 0, CEILING_M + 0.45, 1.6, trim);
  slab(left, right, CEILING_M, CEILING_M + 0.45, 1.6, trim);
  // Joints between the courses of stone.
  for (let y = 0.7; y < TUNNEL_ROOF_M + 1; y += 0.62) {
    if (y < CEILING_M) slab(outer[0], left - 0.5, y, y + 0.035, 1.23, 0xa99c82);
    slab(y < CEILING_M + 0.45 ? right + 0.5 : left, outer[1], y, y + 0.035, 1.23, 0xa99c82);
  }
  // Height limit bar.
  for (let i = 0; i < 8; i++) {
    const w = (right - left) / 8;
    slab(left + i * w, left + (i + 1) * w, CEILING_M + 0.05, CEILING_M + 0.4, 1.7, i % 2 ? 0xc4262e : 0xf0efe9);
  }
  return parts.build("tunnelPortal", { roughness: 0.9 });
}
