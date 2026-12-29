/**
 * Between a permanent circuit's road and its barriers: grass, strips of
 * paint, asphalt and gravel, and curbs.
 *
 * Design ref: 02_design.md section 6.13.7. Where they are comes from
 * course/curbs.ts; their shapes from sim/surface.ts, which the car drives on.
 * Grass lies under everything. The rest is laid over it, each a little higher
 * than the one it covers.
 */

import * as THREE from "three";
import type { CircuitCurb, GroundStrip } from "../course/curbs";
import { circuitCurbShapeAt, stripEdgeAt, TOOTH_M, VERGE_M } from "../sim/surface";
import { createGroundMaterial, setGroundCover } from "./groundSurface";
import { besideTrack, sweepMesh, valueNoise, type ProfilePoint, type Roadside } from "./placement";
import { markGround } from "./scenery";
import { createCurbGroundTexture, createCurbTexture, createGravelTextures, createPaintedGroundTexture, CURB_PAIRS } from "./textures";

const STEP_M = 0.5;
const RAMP_M = 0.14; // width of the slope up from the road
const OVERLAP_M = 0.03; // curbs start slightly under the road's edge
const BURIED_M = 0.02; // back faces reach this far below the road (more would show under the crossover bridge)
const BLOCK_M = 0.81; // length of one red or white block
const GREEN = 0x1f8f60;
const GRAVEL_TILE_M = 1.5;

/** Strips from the lowest to the topmost: how high, and pulled how far toward the viewer against flicker. */
const LAYERS: Record<GroundStrip["kind"], { up: number; pull: number }> = {
  paint: { up: 0.004, pull: 1 },
  asphalt: { up: 0.006, pull: 2 },
  gravel: { up: 0.008, pull: 3 },
};
const CURB_LAYER = { up: 0.01, pull: 4 };

function pulled<T extends THREE.Material>(material: T, pull: number): T {
  material.polygonOffset = true;
  material.polygonOffsetFactor = -pull;
  material.polygonOffsetUnits = -4 * pull;
  return material;
}

/** The mown strip, worn bare next to the road and the barrier. */
export function buildVerges(track: Roadside): THREE.Group {
  const group = new THREE.Group();
  group.name = "grassVerge";
  const material = createGroundMaterial();
  const columns = [0, 0.35, 1.2, VERGE_M - 0.8, VERGE_M].map((u) => ({ out: u - VERGE_M, up: 0, u }));
  for (const side of ["left", "right"] as const) {
    const mesh = sweepMesh(
      track,
      [{ sStart: 0, sEnd: track.length, side }],
      () => columns.slice(1).map((outer, i) => [columns[i], outer]),
      material,
      { step: 1 },
    );
    setGroundCover(mesh.geometry, (u) => {
      const worn = Math.max(1 - u / 1.2, 0.8 * Math.max(0, (u - VERGE_M + 0.8) / 0.8));
      return [0.15 * worn, 0, 0.12 + 0.72 * worn];
    });
    group.add(markGround(mesh));
  }
  return group;
}

export function buildGroundStrips(track: Roadside, strips: GroundStrip[]): THREE.Group {
  const group = new THREE.Group();
  group.name = "groundStrips";
  const standard = (kind: GroundStrip["kind"], parameters: THREE.MeshStandardMaterialParameters): THREE.MeshStandardMaterial =>
    pulled(new THREE.MeshStandardMaterial({ vertexColors: true, ...parameters }), LAYERS[kind].pull);
  const materials = {
    paint: standard("paint", { map: createPaintedGroundTexture(), color: GREEN, roughness: 0.85 }),
    asphalt: standard("asphalt", { map: createCurbGroundTexture(), color: 0x5f6063, roughness: 0.95 }),
    gravel: standard("gravel", { ...createGravelTextures(), color: 0xcdbfa9, roughness: 1 }),
  };
  const tiles = { paint: 5, asphalt: 3, gravel: GRAVEL_TILE_M };

  for (const strip of strips) {
    const { side, kind, edge } = strip;
    const tile = tiles[kind];
    const { up } = LAYERS[kind];
    const mesh = sweepMesh(
      track,
      [{ side, sStart: edge[0][0], sEnd: edge[edge.length - 1][0] }],
      ({ s }) => {
        const at = stripEdgeAt(strip, s);
        // Stones get kicked about, so gravel has no sharp edge.
        const ragged = kind === "gravel" ? 0.24 * (valueNoise(s / 0.9, 3) - 0.5) : 0;
        const [from, to] = kind === "paint" ? [0, at ?? 0] : [Math.min(VERGE_M, (at ?? VERGE_M) + ragged), VERGE_M];
        const point = (out: number): ProfilePoint => ({ out: out - VERGE_M, up, u: out / tile });
        return [[point(from), point(to)]];
      },
      materials[kind],
      { step: STEP_M, vTile: tile, lightAt: (s) => 0.86 + 0.2 * valueNoise(s / 11, 9) },
    );
    group.add(markGround(mesh));
  }
  return group;
}

export function buildCurbs(track: Roadside, curbs: CircuitCurb[]): THREE.Group {
  const group = new THREE.Group();
  group.name = "curbs";
  const paint = (redShare: number): THREE.MeshStandardMaterial =>
    pulled(new THREE.MeshStandardMaterial({ map: createCurbTexture(redShare), roughness: 0.72 }), CURB_LAYER.pull);
  const stripes = paint(0.5);
  const white = paint(0);
  const teeth = white.clone();
  teeth.vertexColors = true;
  teeth.side = THREE.DoubleSide;

  for (const curb of curbs) {
    const { side, sStart, sEnd, leadIn, leadOut, width } = curb;
    // Whole pairs, so the stripes end with a block and not within one.
    const pairs = Math.round((sEnd - sStart) / (2 * BLOCK_M));
    const pairM = (sEnd - sStart) / pairs;
    const addRow = (from: number, to: number, material: THREE.Material): void => {
      const mesh = sweepMesh(
        track,
        [{ side, sStart: from, sEnd: to }],
        ({ s }) => {
          const shape = circuitCurbShapeAt(curb, s);
          const point = (out: number, up: number): ProfilePoint => ({ out: out - VERGE_M, up, u: Math.max(0, out) / width });
          const top = Math.max(CURB_LAYER.up, shape.height);
          const ramp = Math.min(RAMP_M, shape.width * 0.4);
          return [
            [point(-OVERLAP_M, -0.004), point(ramp, top)],
            [point(ramp, top), point(shape.width, top)],
            [point(shape.width, top), point(shape.width, -BURIED_M)],
          ];
        },
        material,
        { step: pairM / 4, vTile: pairM * CURB_PAIRS },
      );
      group.add(markGround(mesh));
    };
    addRow(sStart, sEnd, stripes);
    addRow(sStart - leadIn, sStart, white);
    addRow(sEnd, sEnd + leadOut, white);
    if (curb.outerWidth) group.add(markGround(new THREE.Mesh(buildTeeth(track, curb, pairs, pairM), teeth)));
  }
  return group;
}

/**
 * The outer row: green blocks beside the white ones of the inner row, and
 * beside the red ones teeth, rising in driving direction to their far outer
 * corner, with a white face toward the approaching car.
 */
function buildTeeth(track: Roadside, curb: CircuitCurb, pairs: number, pairM: number): THREE.BufferGeometry {
  const { side, sStart, width } = curb;
  const outer = width + (curb.outerWidth ?? 0);
  const top = circuitCurbShapeAt(curb, sStart).height;
  const paint = { green: new THREE.Color(GREEN), white: new THREE.Color(0xffffff) };
  const positions: number[] = [];
  const colors: number[] = [];
  const uvs: number[] = [];
  type Corner = [s: number, out: number, up: number];
  const triangle = (color: THREE.Color, ...corners: [Corner, Corner, Corner]): void => {
    for (const [s, out, up] of corners) {
      besideTrack(track, track.sampleAt(s), side, out - VERGE_M, up).toArray(positions, positions.length);
      color.toArray(colors, colors.length);
      uvs.push((out - width) / (outer - width), (s - sStart) / (pairM * CURB_PAIRS));
    }
  };
  const quad = (color: THREE.Color, a: Corner, b: Corner, c: Corner, d: Corner): void => {
    triangle(color, a, b, c);
    triangle(color, a, c, d);
  };
  for (let i = 0; i < pairs; i++) {
    const start = sStart + i * pairM;
    const near = start + pairM / 2;
    const far = start + pairM;
    quad(paint.green, [start, width, top], [start, outer, top], [near, outer, top], [near, width, top]);
    const peak: Corner = [far, outer, top + TOOTH_M];
    triangle(paint.white, [near, width, top], [near, outer, top], peak);
    triangle(paint.green, [near, width, top], peak, [far, width, top]);
    triangle(paint.green, [far, width, top], peak, [far, outer, top]);
    triangle(paint.green, [near, outer, top], [far, outer, top], peak);
    quad(paint.green, [start, outer, top], [start, outer, -BURIED_M], [far, outer, -BURIED_M], [far, outer, top]);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.computeVertexNormals(); // unshared corners: every face stays flat
  return geometry;
}
