/**
 * The town: rows of buildings facing the street, and simpler ones up the
 * hillside behind.
 *
 * Design ref: 02_design.md section 6.7.6. Walls are strips of
 * render/facadeTextures.ts's sheet, one per floor. Buildings on the street add
 * real balconies, cornices, awnings and roof clutter.
 */

import * as THREE from "three";
import type { CourseFeature } from "../course/catalog";
import type { Side, SideRange, StreetFacilities } from "../course/facilities";
import type { CityLand } from "./cityLand";
import { createRailingTexture } from "./cityTextures";
import { trackBounds } from "./environment";
import { FACADE_BAYS, facadeRow, createFacadeTextures, type FacadeFloor } from "./facadeTextures";
import { frameAt, inRange, PartList, valueNoise, type Roadside } from "./placement";
import { createRng, DRAW_LATER } from "./scenery";
import { TUNNEL_ROOF_M } from "./tunnel";

type Rng = () => number;

const BAY_M = 3.4;
const GROUND_FLOOR_M = 4.2;
const FLOOR_M = 3.3;
const SETBACK_M = 2.7; // from the barrier line to the front wall: a sidewalk
const ROAD_GAP_M = 1.4; // least distance from any other road's barrier

const HILL_SPACING_M = 21;
const HILL_REACH_M = 950;
const HILL_CHUNK_M = 260;

// Monaco's own look: near-white, cream and pale stone (design 6.12.1, user
// request), with a rare soft yellow or pink among them.
const WALLS = [0xfffbf2, 0xfcf6e8, 0xf8f0dc, 0xf6f1e4, 0xf3e8cf, 0xf5ead8, 0xefe3cc, 0xf9f7f2];
const WARM_WALLS = [0xf6dfae, 0xf3d2b8, 0xf0dcc0];
const AWNINGS = [0xb4342e, 0x2f5d50, 0xe9e2d0, 0x24406b, 0xd9a441, 0xf0ede4];
const TERRACOTTA = [0xb9744f, 0xc08059, 0xa9684a];
const ZINC = 0x858d92;

export type BuildingStyle = "classic" | "modern" | "villa";

export interface Building {
  /** At the middle of the front wall's foot; +Z runs back from the street. */
  frame: THREE.Matrix4;
  bays: number;
  depth: number;
  floors: number;
  style: BuildingStyle;
  /** Street buildings get balconies and the like. */
  detailed: boolean;
  /** How far the walls continue below the foot, to reach sloping ground. */
  foundation: number;
}

/** Collects textured quads, tinted per building. */
class Walls {
  private readonly positions: number[] = [];
  private readonly normals: number[] = [];
  private readonly uvs: number[] = [];
  private readonly colors: number[] = [];

  get empty(): boolean {
    return this.positions.length === 0;
  }

  /** Corners run bottom left, bottom right, top right, top left as seen from outside. */
  quad(frame: THREE.Matrix4, corners: THREE.Vector3[], [u0, v0, u1, v1]: [number, number, number, number], tint: THREE.Color, bottomShade = 1): void {
    const [a, b, c, d] = corners.map((corner) => corner.clone().applyMatrix4(frame));
    const normal = b.clone().sub(a).cross(d.clone().sub(a)).normalize();
    for (const [p, u, v, shade] of [[a, u0, v0, bottomShade], [b, u1, v0, bottomShade], [c, u1, v1, 1], [a, u0, v0, bottomShade], [c, u1, v1, 1], [d, u0, v1, 1]] as const) {
      this.positions.push(p.x, p.y, p.z);
      this.normals.push(normal.x, normal.y, normal.z);
      this.uvs.push(u, v);
      this.colors.push(tint.r * shade, tint.g * shade, tint.b * shade);
    }
  }

  build(material: THREE.Material, name: string): THREE.Mesh {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute("normal", new THREE.Float32BufferAttribute(this.normals, 3));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(this.uvs, 2));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(this.colors, 3));
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    return mesh;
  }
}

/** A group of buildings drawn together. */
interface Batch {
  walls: Walls;
  railings: Walls;
  parts: PartList;
}

const newBatch = (): Batch => ({ walls: new Walls(), railings: new Walls(), parts: new PartList() });

export class Town {
  readonly group = new THREE.Group();
  private readonly facade: THREE.MeshStandardMaterial;
  private readonly railing: THREE.MeshStandardMaterial;
  /** Footprints already taken, by coarse grid cell. */
  private readonly landmarks = newBatch();
  private readonly taken = new Map<string, THREE.Vector2[][]>();

  constructor(
    private readonly track: Roadside,
    private readonly land: CityLand,
  ) {
    this.group.name = "town";
    const { map, normalMap, surfaceMap } = createFacadeTextures();
    this.facade = new THREE.MeshStandardMaterial({
      ...{ map, normalMap, roughnessMap: surfaceMap, metalnessMap: surfaceMap },
      normalScale: new THREE.Vector2(0.7, 0.7),
      roughness: 1,
      metalness: 1,
      vertexColors: true,
    });
    this.railing = new THREE.MeshStandardMaterial({
      map: createRailingTexture(),
      transparent: true,
      alphaTest: 0.05,
      roughness: 0.6,
      side: THREE.DoubleSide,
      forceSinglePass: true,
      vertexColors: true,
    });
  }

  /** Whether a rectangle is clear of roads, sea and other buildings; reserves it if so. */
  reserve(frame: THREE.Matrix4, width: number, depth: number, roadGap = ROAD_GAP_M): boolean {
    const corner = (x: number, z: number): THREE.Vector2 => {
      const p = new THREE.Vector3(x, 0, z).applyMatrix4(frame);
      return new THREE.Vector2(p.x, p.z);
    };
    const nx = Math.ceil(width / 3);
    const nz = Math.ceil(depth / 3);
    for (let i = 0; i <= nx; i++) {
      for (let k = 0; k <= nz; k++) {
        if (i > 0 && i < nx && k > 0 && k < nz && (i + k) % 2) continue; // half the inner points are enough
        const p = corner((i / nx - 0.5) * width, (k / nz) * depth);
        if (this.land.offRoad(p.x, p.y) < roadGap) return false;
        if ((i % nx === 0 || k % nz === 0) && this.land.isSea(p.x, p.y)) return false;
      }
    }
    const footprint = [corner(-width / 2, 0), corner(width / 2, 0), corner(width / 2, depth), corner(-width / 2, depth)];
    const keys = new Set(footprint.flatMap((p) => [-1, 0, 1].flatMap((dx) => [-1, 0, 1].map((dz) => `${Math.floor(p.x / 40) + dx},${Math.floor(p.y / 40) + dz}`))));
    for (const key of keys) if (this.taken.get(key)?.some((other) => overlaps(footprint, other))) return false;
    for (const p of footprint) {
      const key = `${Math.floor(p.x / 40)},${Math.floor(p.y / 40)}`;
      const list = this.taken.get(key);
      if (!list) this.taken.set(key, [footprint]);
      else if (!list.includes(footprint)) list.push(footprint);
    }
    return true;
  }

  /** Rows along the street, wherever the terrace has room. */
  buildStreets(street: StreetFacilities, tunnel: CourseFeature | undefined): void {
    const { track, land } = this;
    const rng = createRng(5);
    const closed = (s: number, side: Side): boolean =>
      land.isCoast(s, side) ||
      [...street.openSides, street.casino].some((range) => range.side === side && inRange(s, range)) ||
      (tunnel !== undefined && inRange(s, tunnel));
    for (const side of ["left", "right"] as const) {
      const batches: Batch[] = [];
      for (let s = 0; s < track.length; ) {
        if (closed(s, side)) {
          s += 2;
          continue;
        }
        const placed = this.placeStreetBuilding(s, side, rng, closed);
        if (!placed) {
          s += 2.5;
          continue;
        }
        const index = Math.floor(s / 220);
        buildBuilding(placed.building, (batches[index] ??= newBatch()), rng);
        s += placed.advance;
      }
      for (const batch of batches) if (batch) this.add(batch);
    }
    if (tunnel) this.buildOverTunnel(tunnel, rng);
  }

  private placeStreetBuilding(
    s: number,
    side: Side,
    rng: Rng,
    closed: (s: number, side: Side) => boolean,
  ): { building: Building; advance: number } | null {
    const { track, land } = this;
    const style = styleAt(track, s, rng);
    for (const [bays, depth] of [[4 + Math.floor(rng() * 4), 12 + rng() * 3], [4, 10.5], [3, 8.5]]) {
      const width = bays * BAY_M;
      // The front is longer or shorter than the road beside it around a bend.
      const curvature = track.sampleAt(s + width / 2).curvature * (side === "left" ? 1 : -1);
      const barrier = track.barrierAt(track.sampleAt(s + width / 2), side) + SETBACK_M;
      const along = width / Math.max(0.35, 1 - curvature * barrier);
      const middle = s + along / 2;
      if (closed(middle, side) || closed(s + along, side)) continue;
      const frame = frameAt(track, middle, side, SETBACK_M);
      if (!this.reserve(frame, width, depth)) continue;
      const gap = rng() < 0.55 ? 0.15 : 1.5 + rng() * 3.5;
      const corners = [-1, 1].flatMap((x) => [0, 1].map((z) => new THREE.Vector3((x * width) / 2, 0, z * depth).applyMatrix4(frame)));
      const front = Math.min(...[s, s + along].map((at) => track.sampleAt(at).position.y));
      const lowest = Math.min(front, ...corners.map((c) => land.heightAt(c.x, c.z)));
      const foot = track.sampleAt(middle).position.y;
      const tall = style === "villa" ? 3 : style === "classic" ? 4 : 5;
      return {
        building: {
          ...{ frame, bays, depth, style, detailed: true },
          floors: tall + Math.floor(rng() * (style === "villa" ? 2 : 3)),
          foundation: foot - lowest + 1,
        },
        advance: along + gap,
      };
    }
    return null;
  }

  /** A terraced hotel on the tunnel's roof. */
  private buildOverTunnel(tunnel: CourseFeature, rng: Rng): void {
    const batch = newBatch();
    const bays = 7;
    const width = bays * BAY_M;
    for (let s = tunnel.sStart + 6; s + width < tunnel.sEnd; s += width + (rng() < 0.3 ? 9 : 0.4)) {
      const frame = frameAt(this.track, s + width / 2, "right", -3.5, TUNNEL_ROOF_M);
      if (!this.reserve(frame, width, 14, -Infinity)) continue;
      const middle = 1 - Math.abs((s - tunnel.sStart) / (tunnel.sEnd - tunnel.sStart) - 0.45) * 2;
      const floors = 3 + Math.round(3 * middle + rng());
      buildBuilding({ frame, bays, depth: 14, floors, style: "modern", detailed: true, foundation: 0.5 }, batch, rng);
    }
    this.add(batch);
  }

  /** The rest of the town, up the hills and between the roads. */
  buildHillside(openSides: SideRange[]): void {
    const { track, land } = this;
    const rng = createRng(23);
    const bounds = trackBounds(track);
    const batches = new Map<string, Batch>();
    for (let gx = bounds.minX - HILL_REACH_M; gx < bounds.maxX + HILL_REACH_M; gx += HILL_SPACING_M) {
      for (let gz = bounds.minZ - HILL_REACH_M; gz < bounds.maxZ + HILL_REACH_M; gz += HILL_SPACING_M) {
        const [r1, r2, r3, r4] = [rng(), rng(), rng(), rng()];
        const x = gx + (r1 - 0.5) * 9;
        const z = gz + (r2 - 0.5) * 9;
        const near = land.nearest(x, z);
        if (near.distance > HILL_REACH_M) continue;
        // Thinner with distance, with parks left open.
        const density = 0.95 - 0.75 * THREE.MathUtils.smoothstep(near.distance, 250, HILL_REACH_M);
        const park = valueNoise(x / 90 + 50, z / 90) > 0.68;
        if (r3 > density || park || land.headlandAt(x, z) > land.seaLevel - 3) continue;
        if (near.distance < 60 && openSides.some((range) => range.side === near.side && inRange(near.s, range))) continue;
        if (land.clearance(x, z) < 9 || land.isSea(x, z)) continue;
        // Face down the slope, toward the view.
        const [hx, hz] = [land.heightAt(x + 8, z) - land.heightAt(x - 8, z), land.heightAt(x, z + 8) - land.heightAt(x, z - 8)];
        const turn = Math.atan2(hx, hz) + (r4 - 0.5) * 0.5;
        const bays = 3 + Math.floor(rng() * 4);
        const depth = 10 + rng() * 4;
        const frame = new THREE.Matrix4().makeRotationY(turn).setPosition(x, 0, z);
        if (!this.reserve(frame, bays * BAY_M + 1, depth + 1, 6)) continue;
        const heights = [-1, 1].flatMap((sx) =>
          [0, 1].map((sz) => {
            const p = new THREE.Vector3((sx * bays * BAY_M) / 2, 0, sz * depth).applyMatrix4(frame);
            return land.heightAt(p.x, p.z);
          }),
        );
        const low = Math.min(...heights);
        const high = Math.max(...heights);
        if (high - low > 15) continue; // too steep
        const foot = THREE.MathUtils.lerp(low, high, 0.35);
        frame.setPosition(x, foot, z);
        const roll = rng();
        const style: BuildingStyle = roll < 0.5 ? "modern" : roll < 0.72 ? "classic" : "villa";
        // A few towers, as on the real skyline.
        const tower = style === "modern" && near.distance > 130 && rng() < 0.12;
        const floors = tower ? 11 + Math.floor(rng() * 8) : (style === "villa" ? 2 : 4) + Math.floor(rng() * 4);
        const key = `${Math.floor(x / HILL_CHUNK_M)},${Math.floor(z / HILL_CHUNK_M)}`;
        let batch = batches.get(key);
        if (!batch) batches.set(key, (batch = newBatch()));
        buildBuilding({ frame, bays, depth, floors, style, detailed: false, foundation: foot - low + 1 }, batch, rng);
      }
    }
    for (const batch of [...batches.values(), this.landmarks]) if (!batch.walls.empty) this.add(batch, DRAW_LATER.distantBuildings);
  }

  /** One building in a place of its own (render/monacoLandmarks.ts). Shown after `buildHillside()`. */
  buildSingle(building: Building, rng: Rng): void {
    buildBuilding(building, this.landmarks, rng);
  }

  private add({ walls, railings, parts }: Batch, renderOrder = 0): void {
    const meshes = [walls.build(this.facade, "facades"), parts.build("buildingParts", { roughness: 0.82 })];
    for (const mesh of meshes) mesh.renderOrder = renderOrder;
    this.group.add(...meshes);
    if (railings.empty) return;
    const mesh = railings.build(this.railing, "railings");
    mesh.userData.noShadow = true;
    this.group.add(mesh);
  }
}

/** What kind of house suits this part of town. */
function styleAt(track: Roadside, s: number, rng: Rng): BuildingStyle {
  const roll = rng();
  const classicShare = inRange(s, { sStart: 480, sEnd: 1080 }) ? 0.85 : inRange(s, { sStart: 150, sEnd: 480 }) ? 0.55 : 0.35;
  if (roll < classicShare) return "classic";
  const height = track.sampleAt(s).position.y;
  return height > 58 && roll > 0.9 ? "villa" : "modern";
}

/** Separating axis test for two convex footprints. */
function overlaps(a: THREE.Vector2[], b: THREE.Vector2[]): boolean {
  for (const shape of [a, b]) {
    for (let i = 0; i < 2; i++) {
      const edge = shape[i + 1].clone().sub(shape[i]);
      const axis = new THREE.Vector2(-edge.y, edge.x).normalize();
      const [pa, pb] = [a, b].map((s) => s.map((p) => p.dot(axis)));
      if (Math.max(...pa) <= Math.min(...pb) + 0.05 || Math.max(...pb) <= Math.min(...pa) + 0.05) return false;
    }
  }
  return true;
}

const v3 = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

function pickFrom<T>(items: readonly T[], rng: Rng): T {
  return items[Math.floor(rng() * items.length)];
}

function buildBuilding(building: Building, batch: Batch, rng: Rng): void {
  const { frame, bays, depth, floors, style, detailed, foundation } = building;
  const { walls, parts } = batch;
  const width = bays * BAY_M;
  const half = width / 2;
  const tint = new THREE.Color(rng() < 0.14 ? pickFrom(WARM_WALLS, rng) : pickFrom(WALLS, rng)).multiplyScalar(0.94 + 0.08 * rng());
  const sideBays = Math.max(2, Math.round(depth / BAY_M));
  const shift = Math.floor(rng() * FACADE_BAYS);
  const blankSides = style !== "modern" && rng() < 0.6;
  const upper: FacadeFloor = style === "modern" ? (rng() < 0.75 ? (detailed ? "loggia" : "balcony") : "strip") : "shutters";
  const ground: FacadeFloor = style === "villa" ? "noble" : style === "modern" ? (rng() < 0.45 ? "shop" : "lobby") : rng() < 0.55 ? "shop" : "arcade";
  const groundHeight = style === "villa" ? FLOOR_M : GROUND_FLOOR_M;

  const floorKinds: FacadeFloor[] = [];
  for (let floor = 0; floor < floors; floor++) {
    if (floor === 0) floorKinds.push(ground);
    else if (style === "classic" && floor === 1) floorKinds.push("noble");
    else if (style === "classic" && floor === floors - 1) floorKinds.push("attic");
    else floorKinds.push(upper);
  }
  const top = groundHeight + (floors - 1) * FLOOR_M;

  // Four walls, floor by floor; the foundation is a plain strip below.
  const sides: { from: [number, number]; to: [number, number]; bays: number; front: boolean }[] = [
    { from: [half, 0], to: [-half, 0], bays, front: true },
    { from: [-half, 0], to: [-half, depth], bays: sideBays, front: false },
    { from: [-half, depth], to: [half, depth], bays, front: false },
    { from: [half, depth], to: [half, 0], bays: sideBays, front: false },
  ];
  sides.forEach(({ from, to, bays: count, front }, index) => {
    const strip = (y0: number, y1: number, kind: FacadeFloor, shade = 1): void => {
      const [v0, v1] = facadeRow(kind);
      const u0 = (shift + index * 3) / FACADE_BAYS;
      walls.quad(
        frame,
        [v3(from[0], y0, from[1]), v3(to[0], y0, to[1]), v3(to[0], y1, to[1]), v3(from[0], y1, from[1])],
        [u0, v0, u0 + count / FACADE_BAYS, v1],
        tint,
        shade,
      );
    };
    strip(-foundation, 0, "plain", 0.7);
    let y = 0;
    floorKinds.forEach((kind, floor) => {
      const height = floor === 0 ? groundHeight : FLOOR_M;
      const blank = !front && (floor === 0 || (blankSides && index !== 2));
      strip(y, y + height, blank ? "plain" : kind, floor === 0 ? 0.85 : 1);
      y += height;
    });
  });

  if (detailed) addStreetFront(building, batch, floorKinds, groundHeight, tint, rng);
  addRoof(building, batch, top, tint, rng);
  if (style === "classic") {
    parts.box(frame, [0, top + 0.05, depth / 2], [width + 1, 0.32, depth + 1], tint.clone().multiplyScalar(0.97)); // cornice
    if (detailed) parts.box(frame, [0, groundHeight, 0], [width + 0.2, 0.28, 0.5], tint);
  }
}

/** Balconies, awnings and ledges on the side facing the street. */
function addStreetFront(
  { frame, bays, floors, style }: Building,
  { railings, parts }: Batch,
  floorKinds: FacadeFloor[],
  groundHeight: number,
  tint: THREE.Color,
  rng: Rng,
): void {
  const width = bays * BAY_M;
  const bayX = (bay: number): number => width / 2 - (bay + 0.5) * BAY_M;
  const white = new THREE.Color(0xfaf8f3);
  const iron = new THREE.Color(1, 1, 1);
  const rail = (x: number, w: number, y: number, z: number): void => {
    const height = 1;
    railings.quad(frame, [v3(x + w / 2, y, -z), v3(x - w / 2, y, -z), v3(x - w / 2, y + height, -z), v3(x + w / 2, y + height, -z)], [0, 0, w, 1], iron);
    for (const end of [-1, 1]) {
      const ex = x + (end * w) / 2;
      railings.quad(frame, [v3(ex, y, 0), v3(ex, y, -z), v3(ex, y + height, -z), v3(ex, y + height, 0)], [0, 0, z, 1], iron);
    }
  };

  if (floorKinds[0] === "shop") {
    const color = pickFrom(AWNINGS, rng);
    for (let bay = 0; bay < bays; bay++) {
      if (rng() < 0.25) continue;
      const slope = new THREE.Matrix4().makeRotationX(-0.5).setPosition(bayX(bay), 3.05, -0.55);
      parts.box(frame.clone().multiply(slope), [0, 0, 0], [BAY_M * 0.9, 0.05, 1.3], color);
      parts.box(frame, [bayX(bay), 2.62, -1.12], [BAY_M * 0.9, 0.24, 0.03], color);
    }
  }

  const deep = style === "modern" && floorKinds[floors - 1] === "loggia";
  const solidRails = rng() < 0.45;
  const awning = pickFrom(AWNINGS, rng);
  for (let floor = 1; floor < floors; floor++) {
    const y = groundHeight + (floor - 1) * FLOOR_M;
    if (deep) {
      const reach = 1.35;
      parts.box(frame, [0, y - 0.02, -reach / 2], [width, 0.24, reach], white);
      if (solidRails) {
        parts.box(frame, [0, y + 0.52, -reach + 0.05], [width, 0.84, 0.08], tint);
        parts.box(frame, [0, y + 1.02, -reach + 0.05], [width, 0.05, 0.1], 0x9aa0a2);
      } else rail(0, width, y + 0.1, reach - 0.05);
      for (let bay = 2; bay < bays; bay += 2) {
        parts.box(frame, [width / 2 - bay * BAY_M, y + FLOOR_M / 2, -reach / 2], [0.1, FLOOR_M - 0.24, reach - 0.1], white);
      }
      for (let bay = 0; bay < bays; bay++) {
        if (rng() > 0.2) continue; // sunblinds let down here and there
        const slope = new THREE.Matrix4().makeRotationX(-0.42).setPosition(bayX(bay), y + FLOOR_M - 0.52, -1.0);
        parts.box(frame.clone().multiply(slope), [0, 0, 0], [BAY_M * 0.92, 0.04, 1.35], awning);
      }
    } else if (style === "classic") {
      // A balcony along the whole grand floor and the next to last, single ones between.
      const whole = floor === 1 || floor === floors - 2;
      if (whole) {
        parts.box(frame, [0, y - 0.04, -0.42], [width - 0.5, 0.18, 0.84], tint);
        rail(0, width - 0.6, y + 0.05, 0.78);
        for (let bay = 0; bay <= bays; bay++) {
          const x = THREE.MathUtils.clamp(width / 2 - bay * BAY_M, -width / 2 + 0.5, width / 2 - 0.5);
          parts.box(frame, [x, y - 0.32, -0.28], [0.22, 0.4, 0.5], tint);
        }
      } else if (floor < floors - 1) {
        for (let bay = 0; bay < bays; bay++) {
          parts.box(frame, [bayX(bay), y - 0.02, -0.28], [1.9, 0.14, 0.56], tint);
          rail(bayX(bay), 1.8, y + 0.05, 0.52);
        }
      }
    }
  }
}

function addRoof({ frame, bays, depth, floors, style, detailed }: Building, { walls, parts }: Batch, top: number, tint: THREE.Color, rng: Rng): void {
  const width = bays * BAY_M;
  const half = width / 2;
  if (style === "classic" && rng() < 0.6) {
    // Mansard: a steep slope with dormers, flat on top.
    const y0 = top + 0.2;
    const y1 = y0 + 2.8;
    const inset = 1.1;
    const [v0, v1] = facadeRow("mansard");
    const lower = [v3(half, y0, 0), v3(-half, y0, 0), v3(-half, y0, depth), v3(half, y0, depth)];
    const upper = [v3(half - inset, y1, inset), v3(-half + inset, y1, inset), v3(-half + inset, y1, depth - inset), v3(half - inset, y1, depth - inset)];
    const white = new THREE.Color(1, 1, 1);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      const count = i % 2 ? Math.max(2, Math.round(depth / BAY_M)) : bays;
      walls.quad(frame, [lower[i], lower[j], upper[j], upper[i]], [0, v0, count / FACADE_BAYS, v1], white);
    }
    parts.box(frame, [0, y1 - 0.05, depth / 2], [width - 2 * inset + 0.1, 0.14, depth - 2 * inset + 0.1], ZINC);
    if (detailed) for (const x of [-half * 0.55, half * 0.6]) parts.box(frame, [x, y1 + 0.6, depth * 0.45], [0.7, 1.4, 1.8], 0xc98f6d); // chimneys
    return;
  }
  if (style !== "modern") {
    // Hipped roof of clay tiles.
    const color = new THREE.Color(pickFrom(TERRACOTTA, rng));
    const y0 = top + 0.15;
    const over = 0.6;
    const rise = Math.min(width, depth) * 0.24;
    const ridge = Math.max(0, (width - depth) / 2);
    const hip = new THREE.BufferGeometry();
    const eaves = [v3(-half - over, y0, -over), v3(half + over, y0, -over), v3(half + over, y0, depth + over), v3(-half - over, y0, depth + over)];
    const ends = width > depth ? [v3(-ridge, y0 + rise, depth / 2), v3(ridge, y0 + rise, depth / 2)] : [v3(0, y0 + rise, depth / 2), v3(0, y0 + rise, depth / 2)];
    const [a, b, c, d] = eaves;
    const [e, f] = ends;
    const triangles = [a, e, f, a, f, b, b, f, c, c, f, e, c, e, d, d, e, a];
    hip.setAttribute("position", new THREE.Float32BufferAttribute(triangles.flatMap((p) => [p.x, p.y, p.z]), 3));
    hip.computeVertexNormals();
    parts.add(hip, color, frame);
    parts.box(frame, [0, y0 - 0.06, depth / 2], [width + 2 * over, 0.12, depth + 2 * over], tint);
    return;
  }
  // Flat roof: parapet, and what collects behind it.
  const deck = 0xb9b2a4;
  parts.box(frame, [0, top + 0.02, depth / 2], [width, 0.12, depth], deck);
  for (const [x, z, w, d] of [[0, 0.1, width, 0.2], [0, depth - 0.1, width, 0.2], [-half + 0.1, depth / 2, 0.2, depth], [half - 0.1, depth / 2, 0.2, depth]]) {
    parts.box(frame, [x, top + 0.45, z], [w, 0.9, d], tint);
  }
  if (floors > 3 && rng() < 0.6) {
    // Penthouse, set back behind a roof terrace.
    const w = width - 3.4;
    const count = Math.max(1, Math.round(w / BAY_M));
    const [v0, v1] = facadeRow("strip");
    const y1 = top + 3;
    const z0 = 2.4;
    const z1 = depth - 1.2;
    for (const [x0, za, x1, zb, n] of [[w / 2, z0, -w / 2, z0, count], [-w / 2, z0, -w / 2, z1, 3], [-w / 2, z1, w / 2, z1, count], [w / 2, z1, w / 2, z0, 3]]) {
      walls.quad(frame, [v3(x0, top, za), v3(x1, top, zb), v3(x1, y1, zb), v3(x0, y1, za)], [0, v0, n / FACADE_BAYS, v1], tint);
    }
    parts.box(frame, [0, y1 + 0.1, (z0 + z1) / 2 - 0.4], [w + 1.2, 0.22, z1 - z0 + 1.8], 0xf5f3ee);
    if (detailed) {
      for (let i = 0; i < 4; i++) {
        const x = (rng() - 0.5) * (width - 2);
        parts.box(frame, [x, top + 0.5, 0.9], [1.1, 0.7, 0.6], 0xa9684a);
        parts.add(new THREE.IcosahedronGeometry(0.6 + 0.25 * rng(), 1), 0x4d6a34, frame.clone().multiply(new THREE.Matrix4().makeTranslation(x, top + 1.3, 0.9)));
      }
    }
    return;
  }
  parts.box(frame, [half * 0.35, top + 1.4, depth * 0.6], [3.2, 2.7, 4], tint); // stairs and lift
  if (!detailed) return;
  for (let i = 0; i < 3; i++) parts.box(frame, [-half * 0.7 + i * 1.7, top + 0.6, depth * 0.7], [1.2, 0.9, 1], 0xc9cccb); // air conditioning
}
