/**
 * Shape builders for the car (design 6.8.3). Car-local axes: +x = left,
 * +y = up, +z = forward.
 */

import * as THREE from "three";

/** One cross-section of a lofted body: a superellipse in the x-y plane at `z`. */
export interface Section {
  z: number;
  halfWidth: number;
  bottom: number;
  top: number;
  /** Center of the section across the car. */
  x?: number;
  /** 2 = ellipse, larger = squarer with rounded corners. */
  power?: number;
  /** Pulls the lower half in toward the car's centerline by this share of the half width. */
  undercut?: number;
}

/** Point on a section's outline. `angle` is from +x (0) through the top (PI/2). */
function outline(section: Section, angle: number): THREE.Vector3 {
  const power = section.power ?? 3;
  const shape = (v: number) => Math.sign(v) * Math.abs(v) ** (2 / power);
  const x = section.x ?? 0;
  // Strongest a little below the middle, fading out at the belly.
  const low = Math.max(0, -Math.sin(angle));
  const tuck = (section.undercut ?? 0) * Math.sin(Math.PI * low ** 0.8) * Math.max(0, Math.cos(angle) * Math.sign(x));
  return new THREE.Vector3(
    x + section.halfWidth * (shape(Math.cos(angle)) - Math.sign(x) * tuck),
    (section.bottom + section.top) / 2 + ((section.top - section.bottom) / 2) * shape(Math.sin(angle)),
    section.z,
  );
}

/** Smoothly interpolated section at `z`; `sections` are ordered front to back. */
function sectionAt(sections: Section[], z: number): Section {
  let i = 0;
  while (i < sections.length - 2 && z < sections[i + 1].z) i++;
  const at = (k: number) => sections[THREE.MathUtils.clamp(k, 0, sections.length - 1)];
  const t = THREE.MathUtils.clamp((z - at(i).z) / (at(i + 1).z - at(i).z), 0, 1);
  const spline = (value: (s: Section) => number) => {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)].map(value);
    // Catmull-Rom with limited tangents, so a flat run doesn't bulge.
    const tangent = (before: number, here: number, after: number) => {
      const a = here - before;
      const b = after - here;
      return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
    };
    const m1 = tangent(p0, p1, p2);
    const m2 = tangent(p1, p2, p3);
    const t2 = t * t;
    const t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * p1 + (t3 - 2 * t2 + t) * m1 + (-2 * t3 + 3 * t2) * p2 + (t3 - t2) * m2;
  };
  return {
    z,
    x: spline((s) => s.x ?? 0),
    halfWidth: spline((s) => s.halfWidth),
    bottom: spline((s) => s.bottom),
    top: spline((s) => s.top),
    power: spline((s) => s.power ?? 3),
    undercut: spline((s) => s.undercut ?? 0),
  };
}

/** How far out a centered body reaches at (y, z): where to attach parts to it. */
export function surfaceX(sections: Section[], y: number, z: number): number {
  const { halfWidth, bottom, top, power = 3 } = sectionAt(sections, z);
  const height = Math.min(1, Math.abs((2 * y - top - bottom) / (top - bottom)));
  return halfWidth * (1 - height ** power) ** (1 / power);
}

/** A grid of points (rows x columns) as an indexed surface with 0..1 UVs. */
function grid(rows: THREE.Vector3[][]): THREE.BufferGeometry {
  const columns = rows[0].length;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  rows.forEach((row, r) => {
    row.forEach((p, c) => {
      positions.push(p.x, p.y, p.z);
      uvs.push(c / (columns - 1), r / (rows.length - 1));
    });
  });
  for (let r = 0; r < rows.length - 1; r++) {
    for (let c = 0; c < columns - 1; c++) {
      const a = r * columns + c;
      const b = a + columns;
      indices.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

const AROUND = 40;

function ring(section: Section): THREE.Vector3[] {
  // Starts underneath, where the seam in the normals is out of sight.
  return Array.from({ length: AROUND + 1 }, (_, k) => outline(section, -Math.PI / 2 + (k / AROUND) * Math.PI * 2));
}

function cap(row: THREE.Vector3[], facingBack: boolean): THREE.BufferGeometry {
  const center = row.slice(1).reduce((sum, p) => sum.add(p), new THREE.Vector3()).divideScalar(row.length - 1);
  const centers = row.map(() => center);
  return grid(facingBack ? [row, centers] : [centers, row]);
}

/** Smooth body through the sections (ordered front to back), closed by flat caps. */
export function loft(sections: Section[], openFront = false, stepM = 0.05): THREE.BufferGeometry[] {
  const front = sections[0].z;
  const back = sections[sections.length - 1].z;
  const count = Math.max(2, Math.ceil((front - back) / stepM));
  const rows: THREE.Vector3[][] = [];
  for (let i = 0; i <= count; i++) {
    const section = sectionAt(sections, THREE.MathUtils.lerp(front, back, i / count));
    rows.push(ring(section));
  }
  const parts = [grid(rows), cap(rows[rows.length - 1], true)];
  if (!openFront) parts.push(cap(rows[0], false));
  return parts;
}

/** Flat face across a section, looking back; `inset` shrinks it all around. */
export function backFace(section: Section, inset: number): THREE.BufferGeometry {
  return cap(ring({ ...section, halfWidth: section.halfWidth - inset, bottom: section.bottom + inset, top: section.top - inset }), true);
}

/** An intake in the open front of a body: rounded lip, and a duct leading `depth` inside. */
export function mouth(section: Section, wall: number, depth: number): { lip: THREE.BufferGeometry; duct: THREE.BufferGeometry[] } {
  const inset = (by: number, z: number) =>
    ring({ ...section, halfWidth: section.halfWidth - by, bottom: section.bottom + by, top: section.top - by, z: section.z + z });
  const inner = inset(wall, 0);
  const deep = inset(wall * 1.5, -depth);
  return {
    lip: grid([inner, inset(wall * 0.8, wall * 0.45), inset(wall * 0.3, wall * 0.45), inset(0, 0)]),
    duct: [grid([deep, inner]), cap(deep, false)],
  };
}

/**
 * A strip lying on a lofted body, `lift` above it: text, openings, panels.
 * `u` runs from `angleFrom` to `angleTo`, `v` from `zFrom` to `zTo`; with
 * `alongCar` the two swap, for lettering that reads along the car's side.
 */
export function loftPatch(
  sections: Section[],
  zFrom: number,
  zTo: number,
  angleFrom: number,
  angleTo: number,
  lift = 0.006,
  alongCar = false,
): THREE.BufferGeometry {
  const rows: THREE.Vector3[][] = [];
  for (let i = 0; i <= 24; i++) {
    const section = sectionAt(sections, THREE.MathUtils.lerp(zFrom, zTo, i / 24));
    const lifted: Section = {
      ...section,
      halfWidth: section.halfWidth + lift,
      bottom: section.bottom - lift,
      top: section.top + lift,
    };
    const row: THREE.Vector3[] = [];
    for (let k = 0; k <= 12; k++) row.push(outline(lifted, THREE.MathUtils.lerp(angleFrom, angleTo, k / 12)));
    rows.push(row);
  }
  const geometry = grid(rows);
  if (alongCar) {
    const uv = geometry.getAttribute("uv");
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getY(i), uv.getX(i));
  }
  return geometry;
}

/** One spanwise station of a wing: leading edge position, chord and angle. */
export interface WingStation {
  x: number;
  y: number;
  z: number;
  chord: number;
  /** Nose-down angle [rad]: positive raises the trailing edge. */
  angle: number;
}

/** Airfoil point at `t` (0 = leading edge, 1 = trailing edge) on the upper or lower face. */
function wingPoint(station: WingStation, t: number, upper: boolean, thickness: number, lift = 0): THREE.Vector3 {
  const half = thickness * 2.9 * (Math.sqrt(t) * 0.3 - t * 0.13 - t * t * 0.35 + t * t * t * 0.18) + 0.004 / station.chord;
  const camber = -0.09 * 4 * t * (1 - t); // inverted: downforce
  const along = t * station.chord;
  const across = (camber + (upper ? half : -half)) * station.chord + (upper ? lift : -lift);
  return new THREE.Vector3(
    station.x,
    station.y + along * Math.sin(station.angle) + across * Math.cos(station.angle),
    station.z - along * Math.cos(station.angle) + across * Math.sin(station.angle),
  );
}

/** A wing element through the stations (ordered from -x to +x), with a cambered airfoil section. */
export function wing(stations: WingStation[], thickness = 0.1): THREE.BufferGeometry[] {
  const POINTS = 14;
  const rows = stations.map((station) =>
    Array.from({ length: POINTS * 2 + 2 }, (_, k) =>
      k <= POINTS
        ? wingPoint(station, (k / POINTS) ** 1.5, true, thickness)
        : wingPoint(station, ((POINTS * 2 + 1 - k) / POINTS) ** 1.5, false, thickness),
    ),
  );
  const tip = (row: THREE.Vector3[], left: boolean) => {
    const center = row[0].clone().lerp(row[POINTS], 0.5);
    const centers = row.map(() => center);
    return grid(left ? [row, centers] : [centers, row]);
  };
  return [grid(rows), tip(rows[0], false), tip(rows[rows.length - 1], true)];
}

/** Part of a wing's rear (lower) face between two chord positions; reads left to right from behind the car. */
export function wingPatch(stations: WingStation[], from: number, to: number, thickness = 0.1): THREE.BufferGeometry {
  const rows = Array.from({ length: 5 }, (_, r) =>
    [...stations].reverse().map((s) => wingPoint(s, THREE.MathUtils.lerp(from, to, r / 4), false, thickness, 0.003)),
  );
  return grid(rows);
}

/**
 * An upright plate that may curve: `x(z, y)` is its middle, between
 * `bottom(z)` and `top(z)`.
 */
export function curvedPlate(
  zFront: number,
  zBack: number,
  bottom: (z: number) => number,
  top: (z: number) => number,
  x: (z: number, y: number) => number,
  thickness: number,
): THREE.BufferGeometry[] {
  const ROWS = 24;
  const COLUMNS = 10;
  const face = (offset: number) =>
    Array.from({ length: ROWS + 1 }, (_, r) => {
      const z = THREE.MathUtils.lerp(zFront, zBack, r / ROWS);
      return Array.from({ length: COLUMNS + 1 }, (_, c) => {
        const y = THREE.MathUtils.lerp(bottom(z), top(z), c / COLUMNS);
        return new THREE.Vector3(x(z, y) + offset, y, z);
      });
    });
  const left = face(thickness / 2);
  const right = face(-thickness / 2);
  return [
    grid(left),
    grid(right.map((row) => [...row].reverse())),
    grid(left.map((row, r) => [row[COLUMNS], right[r][COLUMNS]])),
    grid(left.map((row, r) => [right[r][0], row[0]])),
    grid([right[0], left[0]]),
    grid([left[ROWS], right[ROWS]]),
  ];
}

/** A tube along `curve` with an oval section: `size(t)` = [half width across, half height]. */
export function sweep(curve: THREE.Curve<THREE.Vector3>, size: (t: number) => [number, number], steps = 72): THREE.BufferGeometry {
  const up = new THREE.Vector3(0, 1, 0);
  const rows = Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps;
    const center = curve.getPoint(t);
    const tangent = curve.getTangent(t);
    const side = up.clone().cross(tangent).normalize();
    const normal = tangent.clone().cross(side);
    const [across, height] = size(t);
    return Array.from({ length: 17 }, (_, k) => {
      const a = (-k / 16) * Math.PI * 2;
      return center.clone().addScaledVector(side, Math.cos(a) * across).addScaledVector(normal, Math.sin(a) * height);
    });
  });
  return grid(rows);
}

/** A flat plate cut to a side-view outline of [z, y] points, `thickness` wide, centered at `x`. */
export function sidePlate(points: [number, number][], x: number, thickness: number): THREE.BufferGeometry {
  const shape = new THREE.Shape(points.map(([z, y]) => new THREE.Vector2(z, y)));
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: thickness,
    bevelEnabled: true,
    bevelThickness: 0.005,
    bevelSize: 0.005,
    bevelSegments: 1,
  });
  // Shape x -> car z, extrusion -> car x.
  geometry.rotateY(-Math.PI / 2);
  geometry.translate(x + thickness / 2, 0, 0);
  return geometry;
}

/** A horizontal plate from a half outline of [x, z] points (x >= 0, front to back), mirrored. */
export function floorPlate(half: [number, number][], y: number, thickness: number): THREE.BufferGeometry {
  const points = [
    ...half.map(([x, z]) => new THREE.Vector2(x, z)),
    ...[...half].reverse().map(([x, z]) => new THREE.Vector2(-x, z)),
  ];
  const geometry = new THREE.ExtrudeGeometry(new THREE.Shape(points), { depth: thickness, bevelEnabled: false });
  geometry.rotateX(Math.PI / 2); // shape y -> car z, extrusion -> down
  geometry.translate(0, y + thickness, 0);
  return geometry;
}

/** A rod from `a` to `b`; `flatten` < 1 makes it an aerodynamic blade. */
export function strut(a: THREE.Vector3, b: THREE.Vector3, radius: number, flatten = 1): THREE.BufferGeometry {
  const length = a.distanceTo(b);
  const geometry = new THREE.CylinderGeometry(radius, radius, length, 10);
  geometry.scale(1, 1, flatten); // ends up vertical
  geometry.rotateX(Math.PI / 2);
  geometry.lookAt(b.clone().sub(a));
  geometry.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
  return geometry;
}
