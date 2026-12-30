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
}

/** Point on a section's outline. `angle` is from +x (0) through the top (PI/2). */
function outline(section: Section, angle: number): THREE.Vector3 {
  const power = section.power ?? 3;
  const shape = (v: number) => Math.sign(v) * Math.abs(v) ** (2 / power);
  return new THREE.Vector3(
    (section.x ?? 0) + section.halfWidth * shape(Math.cos(angle)),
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
  };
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

/** Closed, smooth body through the sections (ordered front to back), with flat end caps. */
export function loft(sections: Section[], stepM = 0.08): THREE.BufferGeometry[] {
  const front = sections[0].z;
  const back = sections[sections.length - 1].z;
  const count = Math.max(2, Math.ceil((front - back) / stepM));
  const rows: THREE.Vector3[][] = [];
  for (let i = 0; i <= count; i++) {
    const section = sectionAt(sections, THREE.MathUtils.lerp(front, back, i / count));
    const row: THREE.Vector3[] = [];
    // Starts underneath, where the seam in the normals is out of sight.
    for (let k = 0; k <= AROUND; k++) row.push(outline(section, -Math.PI / 2 + (k / AROUND) * Math.PI * 2));
    rows.push(row);
  }
  const cap = (row: THREE.Vector3[], flip: boolean) => {
    const center = row.slice(0, AROUND).reduce((sum, p) => sum.add(p), new THREE.Vector3()).divideScalar(AROUND);
    return grid(flip ? [row, row.map(() => center)] : [row.map(() => center), row]);
  };
  return [grid(rows), cap(rows[0], false), cap(rows[rows.length - 1], true)];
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

/** A wing element through the stations (ordered from -x to +x), with a cambered airfoil section. */
export function wing(stations: WingStation[], thickness = 0.1): THREE.BufferGeometry {
  const POINTS = 14;
  const rows = stations.map((station) => {
    const row: THREE.Vector3[] = [];
    for (let k = 0; k <= POINTS * 2; k++) {
      const upper = k <= POINTS;
      const t = upper ? k / POINTS : 2 - k / POINTS; // 0 = leading edge
      const half = thickness * 2.9 * (Math.sqrt(t) * 0.3 - t * 0.13 - t * t * 0.35 + t * t * t * 0.18);
      const camber = -0.06 * 4 * t * (1 - t); // inverted: downforce
      const along = t * station.chord;
      const across = (camber + (upper ? half : -half)) * station.chord;
      row.push(
        new THREE.Vector3(
          station.x,
          station.y + along * Math.sin(station.angle) + across * Math.cos(station.angle),
          station.z - along * Math.cos(station.angle) + across * Math.sin(station.angle),
        ),
      );
    }
    return row;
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
