/**
 * Black tire marks on the road: old ones from previous running, and new ones
 * the player's car leaves when its tires slide.
 *
 * Design ref: 02_design.md section 6.7.4. Both are thin strips laid on the
 * road mesh (vertices on the same cross-section lines, drawn with a polygon
 * offset), so they take light and shadow like the road does.
 */

import * as THREE from "three";
import { WHEEL_POSITIONS } from "./vehicleMesh";
import { MIN_VISIBLE_SLIP, type TireSlip } from "../sim/tireSlip";
import type { Track } from "../sim/track";
import type { RoadWear, Zone } from "./roadWear";
import { createRng } from "./scenery";
import { createTireMarkTexture } from "./textures";

const MARK_COLOR = new THREE.Color(0x0b0b0c);
const LIFT_M = 0.004;
const TEXTURE_TILE_M = 6;
const TRACK_HALF_M = WHEEL_POSITIONS[0].x;
const OLD_MARK_WIDTH_M = 0.32; // left by other cars, between our front and rear widths

const METERS_PER_BRAKING_MARK = 5;
const METERS_PER_TRACTION_MARK = 9;
const LANE_SPREAD_M = 0.9; // how far off the racing line cars leave marks

const TRAIL_STEP_M = 0.6;
const TRAIL_SEGMENTS = 1600; // across all four wheels; the oldest are overwritten
const TRAIL_MAX_OPACITY = 0.75;

function createMarkMaterial(): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    map: createTireMarkTexture(),
    vertexColors: true, // alpha = strength
    transparent: true,
    depthWrite: false,
    roughness: 0.95,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -4,
  });
}

/** Attributes shared by both kinds of marks; `write` sets one vertex. */
class MarkVertices {
  readonly geometry = new THREE.BufferGeometry();
  private readonly position: THREE.BufferAttribute;
  private readonly uv: THREE.BufferAttribute;
  private readonly color: THREE.BufferAttribute;

  constructor(vertexCount: number) {
    this.position = new THREE.BufferAttribute(new Float32Array(vertexCount * 3), 3);
    this.uv = new THREE.BufferAttribute(new Float32Array(vertexCount * 2), 2);
    this.color = new THREE.BufferAttribute(new Float32Array(vertexCount * 4), 4);
    const normal = new Float32Array(vertexCount * 3);
    for (let i = 0; i < vertexCount; i++) normal[i * 3 + 1] = 1;
    this.geometry.setAttribute("position", this.position);
    this.geometry.setAttribute("normal", new THREE.BufferAttribute(normal, 3));
    this.geometry.setAttribute("uv", this.uv);
    this.geometry.setAttribute("color", this.color);
  }

  write(vertex: number, track: Track, s: number, d: number, u: number, v: number, opacity: number): void {
    const p = track.positionAt(s, d);
    this.position.setXYZ(vertex, p.x, p.y + LIFT_M, p.z);
    this.uv.setXY(vertex, u, v);
    this.color.setXYZW(vertex, MARK_COLOR.r, MARK_COLOR.g, MARK_COLOR.b, opacity);
  }

  /** Uploads only the given vertices. */
  markChanged(first: number, count: number): void {
    for (const attribute of [this.position, this.uv, this.color]) {
      attribute.addUpdateRange(first * attribute.itemSize, count * attribute.itemSize);
      attribute.needsUpdate = true;
    }
  }
}

interface OldMark {
  row: number; // first track sample
  rows: number;
  d: number;
  drift: number; // [m] sideways over its length
  opacity: number;
}

export function buildOldTireMarks(track: Track, wear: RoadWear): THREE.Mesh {
  const rng = createRng(11);
  const marks: OldMark[] = [];
  const addMarks = (zone: Zone, metersPerMark: number, length: [number, number], opacity: [number, number], pairChance: number) => {
    const zoneLength = zone.sEnd - zone.sStart;
    for (let i = 0; i < zoneLength / metersPerMark; i++) {
      const meters = length[0] + rng() ** 2 * (length[1] - length[0]);
      const base = {
        row: Math.round((zone.sStart - 5 + rng() * zoneLength * 0.85) / track.ds),
        rows: Math.max(3, Math.round(meters / track.ds)),
        drift: (rng() - 0.5) * 0.5,
        opacity: opacity[0] + rng() * (opacity[1] - opacity[0]),
      };
      const lane = (rng() + rng() - 1) * LANE_SPREAD_M;
      const sides = rng() < pairChance ? [-1, 1] : [rng() < 0.5 ? -1 : 1];
      for (const side of sides) marks.push({ ...base, d: lane + side * TRACK_HALF_M });
    }
  };
  for (const zone of wear.brakingZones) addMarks(zone, METERS_PER_BRAKING_MARK, [8, 45], [0.2, 0.6], 0.35);
  for (const zone of wear.tractionZones) addMarks(zone, METERS_PER_TRACTION_MARK, [5, 20], [0.15, 0.45], 0.8);

  const vertices = new MarkVertices(marks.reduce((sum, mark) => sum + (mark.rows + 1) * 2, 0));
  const indices: number[] = [];
  let next = 0;
  for (const mark of marks) {
    for (let i = 0; i <= mark.rows; i++) {
      const t = i / mark.rows;
      const s = (mark.row + i) * track.ds;
      const d = mark.d + mark.drift * t * t;
      const { widthLeft, widthRight } = track.sampleAt(s);
      const onRoad = Math.min(widthLeft - d, widthRight + d) > OLD_MARK_WIDTH_M / 2;
      const opacity = (onRoad ? mark.opacity : 0) * THREE.MathUtils.smoothstep(t, 0, 0.25) * (1 - THREE.MathUtils.smoothstep(t, 0.85, 1));
      const v = (mark.row + i * track.ds) / TEXTURE_TILE_M;
      vertices.write(next, track, s, d + OLD_MARK_WIDTH_M / 2, 1, v, opacity);
      vertices.write(next + 1, track, s, d - OLD_MARK_WIDTH_M / 2, 0, v, opacity);
      if (i < mark.rows) indices.push(next, next + 1, next + 2, next + 1, next + 3, next + 2);
      next += 2;
    }
  }
  vertices.geometry.setIndex(indices);
  const mesh = new THREE.Mesh(vertices.geometry, createMarkMaterial());
  mesh.receiveShadow = true;
  mesh.name = "oldTireMarks";
  return mesh;
}

interface TrailPoint {
  s: number;
  d: number;
  opacity: number;
  length: number; // [m] so far, for the texture
}

/** Marks left by the player's car: a ring buffer of short quads. */
export class TireTrails {
  readonly mesh: THREE.Mesh;
  private readonly vertices = new MarkVertices(TRAIL_SEGMENTS * 4);
  private next = 0;
  private readonly last: (TrailPoint | null)[] = WHEEL_POSITIONS.map(() => null);

  constructor(private readonly track: Track) {
    const indices: number[] = [];
    for (let i = 0; i < TRAIL_SEGMENTS; i++) {
      const v = i * 4;
      indices.push(v, v + 1, v + 2, v + 1, v + 3, v + 2);
    }
    this.vertices.geometry.setIndex(indices);
    this.mesh = new THREE.Mesh(this.vertices.geometry, createMarkMaterial());
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false; // its extent changes as marks are added
    this.mesh.name = "tireTrails";
  }

  /**
   * Call every frame.
   * @param onRoad whether the left/right wheels are on asphalt
   */
  update(s: number, d: number, yaw: number, slip: TireSlip, onRoad: { left: boolean; right: boolean }): void {
    WHEEL_POSITIONS.forEach((wheel, i) => {
      const amount = wheel.front ? slip.front : slip.rear;
      if (amount < MIN_VISIBLE_SLIP || !(wheel.x > 0 ? onRoad.left : onRoad.right)) {
        this.last[i] = null;
        return;
      }
      const point = {
        s: s + wheel.z * Math.cos(yaw) - wheel.x * Math.sin(yaw),
        d: d + wheel.z * Math.sin(yaw) + wheel.x * Math.cos(yaw),
        opacity: Math.min(TRAIL_MAX_OPACITY, amount * 1.2),
        length: 0,
      };
      const from = this.last[i];
      // A lap completed or a reset breaks the trail.
      if (!from || Math.abs(point.s - from.s) > 20) {
        this.last[i] = { ...point, opacity: 0 }; // fades in
        return;
      }
      const step = Math.hypot(point.s - from.s, point.d - from.d);
      if (step < TRAIL_STEP_M) return;
      point.length = from.length + step;
      this.addSegment(from, point, wheel.width);
      this.last[i] = point;
    });
  }

  private addSegment(from: TrailPoint, to: TrailPoint, width: number): void {
    // A long step (high speed, low frame rate) would cut across the road's
    // bends and crests, so follow it row by row.
    const pieces = Math.ceil((to.s - from.s) / this.track.ds) || 1;
    for (let k = 0; k < pieces; k++) {
      const first = this.next * 4;
      for (const [row, t] of [k / pieces, (k + 1) / pieces].entries()) {
        const s = THREE.MathUtils.lerp(from.s, to.s, t);
        const d = THREE.MathUtils.lerp(from.d, to.d, t);
        const v = THREE.MathUtils.lerp(from.length, to.length, t) / TEXTURE_TILE_M;
        const opacity = THREE.MathUtils.lerp(from.opacity, to.opacity, t);
        this.vertices.write(first + row * 2, this.track, s, d + width / 2, 1, v, opacity);
        this.vertices.write(first + row * 2 + 1, this.track, s, d - width / 2, 0, v, opacity);
      }
      this.vertices.markChanged(first, 4);
      this.next = (this.next + 1) % TRAIL_SEGMENTS;
    }
  }
}
