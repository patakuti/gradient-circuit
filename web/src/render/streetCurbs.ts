/**
 * Street curbs: a painted band or a raised curb at the road's edge, the
 * ground behind it level with its top up to the foot of the barrier, and
 * sausage curbs.
 *
 * Design ref: 02_design.md section 6.13.6. Where they are comes from
 * course/curbs.ts; their cross-section from sim/surface.ts, which the car
 * drives on.
 */

import * as THREE from "three";
import type { StreetCurb } from "../course/curbs";
import { curbShapeAt, type CurbShape } from "../sim/surface";
import type { TrackSample } from "../sim/track";
import { sweepMesh, type ProfilePoint, type Roadside } from "./placement";
import { markGround } from "./scenery";
import { createCurbGroundTexture, createHumpTexture, createStreetCurbTexture, STREET_CURB_PAIRS } from "./textures";

const STEP_M = 0.5;
const RAMP_M = 0.22; // width of the slope up from the road
const OVERLAP_M = 0.03; // starts slightly under the road's edge
const UNDER_BARRIER_M = 0.12; // the ground reaches past the barrier's face
export const GROUND_TILE_M = 3;
const HUMP_TILE_M = 4;
const HUMP_FACES = 9;

const GROUND_COLOR = { asphalt: 0x6c6a67, terracotta: 0x8b6455 };

/** Between the road and the barrier; render/cityLand.ts paves the parts away from curbs with the same. */
export function createCurbGroundMaterial(surround: StreetCurb["surround"]): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ map: createCurbGroundTexture(), color: GROUND_COLOR[surround], roughness: 0.95 });
}

export function buildStreetCurbs(road: Roadside, curbs: StreetCurb[]): THREE.Group {
  const group = new THREE.Group();
  group.name = "curbs";
  const paint = new Map<number, THREE.MeshStandardMaterial>();
  const paintFor = ({ stripes: { red, white } }: StreetCurb): THREE.MeshStandardMaterial => {
    const share = red / (red + white);
    let material = paint.get(share);
    if (!material) paint.set(share, (material = new THREE.MeshStandardMaterial({ map: createStreetCurbTexture(share), roughness: 0.72 })));
    return material;
  };
  const ground = { asphalt: createCurbGroundMaterial("asphalt"), terracotta: createCurbGroundMaterial("terracotta") };
  const humps = {
    yellow: new THREE.MeshStandardMaterial({ map: createHumpTexture("#d99a12"), roughness: 0.55 }),
    red: new THREE.MeshStandardMaterial({ map: createHumpTexture("#b5202a"), roughness: 0.55 }),
  };

  for (const curb of curbs) {
    /** A cross-section point `out` meters from the curb's inner edge (sweep() measures from the barrier). */
    const sweepCurb = (
      range: { sStart: number; sEnd: number },
      faces: (point: (out: number, up: number, u: number) => ProfilePoint, shape: CurbShape, toBarrier: number) => [ProfilePoint, ProfilePoint][],
      material: THREE.Material,
      vTile: number,
    ): THREE.Mesh =>
      sweepMesh(
        road,
        [{ ...range, side: curb.side }],
        (sample: TrackSample) => {
          const toBarrier = road.barrierAt(sample, curb.side) - (curb.side === "left" ? sample.widthLeft : sample.widthRight) - (curb.gap ?? 0);
          return faces((out, up, u) => ({ out: out - toBarrier, up, u }), curbShapeAt(curb, sample.s), toBarrier);
        },
        material,
        { step: STEP_M, vTile },
      );

    group.add(
      markGround(
        sweepCurb(
          curb,
          (point, { width, height }) => {
            const ramp = Math.min(RAMP_M, width * 0.4);
            // u counts real meters, so the paint is cut off where the curb narrows, not squeezed.
            const u = (out: number): number => out / curb.width;
            const top = point(ramp, height, u(ramp));
            return [
              [point(-OVERLAP_M, -0.004, 0), top],
              [top, point(width, height, u(width))],
            ];
          },
          paintFor(curb),
          STREET_CURB_PAIRS * (curb.stripes.red + curb.stripes.white),
        ),
      ),
      markGround(
        sweepCurb(
          curb,
          (point, { width, height }, toBarrier) => {
            const edge = toBarrier + UNDER_BARRIER_M;
            return [[point(width, height, width / GROUND_TILE_M), point(edge, height, edge / GROUND_TILE_M)]];
          },
          ground[curb.surround],
          GROUND_TILE_M,
        ),
      ),
    );
    if (!curb.hump) continue;
    group.add(
      sweepCurb(
        curb.hump,
        (point, { width, height, humpWidth, humpHeight }) => {
          const at = (i: number): ProfilePoint => {
            const angle = (i / HUMP_FACES) * Math.PI;
            const across = (1 - Math.cos(angle)) / 2;
            return point(width + across * humpWidth, height + Math.sin(angle) * humpHeight, across);
          };
          return Array.from({ length: HUMP_FACES }, (_, i) => [at(i), at(i + 1)]);
        },
        humps[curb.hump.color],
        HUMP_TILE_M,
      ),
    );
  }
  return group;
}
