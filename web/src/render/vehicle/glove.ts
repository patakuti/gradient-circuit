/**
 * A gloved hand holding the steering wheel (design 6.8.3). Rounded bones
 * are blended into one distance field, whose surface becomes the mesh, so
 * the fingers grow out of the hand instead of being stuck on.
 *
 * Coordinates are the left hand's: the grip runs along y through the
 * origin, +x is outward, -z toward the driver.
 */

import * as THREE from "three";

/** Where the forearm ends. */
export const WRIST = new THREE.Vector3(0.037, -0.058, -0.05);

const CELL_M = 0.0026;
const MARGIN_M = 0.006;
const COLOR_EDGE_M = 0.0004;

interface Bone {
  from: THREE.Vector3;
  to: THREE.Vector3;
  radiusFrom: number;
  radiusTo: number;
  color: THREE.Color;
}

// One light color from wrist to fingertips, to stand out from the dark wheel.
const WHITE = new THREE.Color(0xd9dade);
const RED = new THREE.Color(0xa30d15);

function bones(): Bone[] {
  const list: Bone[] = [];
  const chain = (color: THREE.Color, ...joints: [number, number, number, number][]) => {
    for (let i = 0; i < joints.length - 1; i++) {
      const [a, b] = [joints[i], joints[i + 1]];
      list.push({
        from: new THREE.Vector3(a[0], a[1], a[2]),
        to: new THREE.Vector3(b[0], b[1], b[2]),
        radiusFrom: a[3],
        radiusTo: b[3],
        color,
      });
    }
  };
  // Index to little finger: back of the hand, knuckle, then around behind the grip.
  [0, 1, 2, 3].forEach((i) => {
    const y = 0.033 - i * 0.0205;
    const reach = [0.0, 0.003, 0.001, -0.005][i];
    const thick = [0.0102, 0.0106, 0.0102, 0.0092][i];
    chain(WHITE, [0.034, -0.026 + (1.5 - i) * 0.004, -0.032, 0.014], [0.0335, y - 0.003, -0.004, 0.0125]);
    chain(WHITE, [0.0325, y - 0.002, 0.002, 0.0118], [0.022, y, 0.0215 + reach * 0.5, thick], [-0.002, y + 0.001, 0.0275 + reach, thick * 0.96]);
    chain(WHITE, [-0.002, y + 0.001, 0.0275 + reach, thick * 0.96], [-0.02, y + 0.001, 0.0195 + reach, thick * 0.88]);
  });
  // Ball of the thumb, and the thumb lying along the front of the grip.
  chain(WHITE, [0.032, -0.036, -0.036, 0.018], [0.022, -0.014, -0.027, 0.0155]);
  chain(WHITE, [0.022, -0.014, -0.027, 0.0148], [0.009, 0.013, -0.0285, 0.0118]);
  chain(WHITE, [0.009, 0.013, -0.0285, 0.0118], [-0.006, 0.034, -0.0245, 0.0102]);
  // Wrist and cuff.
  chain(WHITE, [0.034, -0.032, -0.034, 0.02], [0.036, -0.046, -0.042, 0.0215]);
  chain(RED, [0.036, -0.047, -0.0425, 0.0235], [WRIST.x, WRIST.y, WRIST.z, 0.0255]);
  return list;
}

const toPoint = new THREE.Vector3();
const along = new THREE.Vector3();

function distanceTo(bone: Bone, point: THREE.Vector3): number {
  along.subVectors(bone.to, bone.from);
  toPoint.subVectors(point, bone.from);
  const t = THREE.MathUtils.clamp(toPoint.dot(along) / along.lengthSq(), 0, 1);
  return toPoint.addScaledVector(along, -t).length() - THREE.MathUtils.lerp(bone.radiusFrom, bone.radiusTo, t);
}

/** The left and the right glove. */
export function buildGloves(): { left: THREE.BufferGeometry; right: THREE.BufferGeometry } {
  const left = buildLeft();
  const right = left.clone();
  for (const name of ["position", "normal"]) {
    const attribute = right.getAttribute(name);
    for (let i = 0; i < attribute.count; i++) attribute.setX(i, -attribute.getX(i));
  }
  // Mirroring turns the faces inside out.
  const index = [...(left.index?.array ?? [])];
  for (let i = 0; i < index.length; i += 3) [index[i + 1], index[i + 2]] = [index[i + 2], index[i + 1]];
  right.setIndex(index);
  return { left, right };
}

function buildLeft(): THREE.BufferGeometry {
  const skeleton = bones();
  const box = new THREE.Box3();
  for (const { from, to, radiusFrom, radiusTo } of skeleton) {
    const radius = Math.max(radiusFrom, radiusTo) + MARGIN_M;
    for (const end of [from, to]) {
      box.expandByPoint(end.clone().addScalar(radius));
      box.expandByPoint(end.clone().addScalar(-radius));
    }
  }
  const field = (point: THREE.Vector3): number => {
    let d = Infinity;
    for (const bone of skeleton) {
      const next = distanceTo(bone, point);
      if (d === Infinity) {
        d = next;
        continue;
      }
      // Smooth minimum: fills the creases between bones a little.
      const blend = Math.max(0, 0.0045 - Math.abs(d - next)) / 0.0045;
      d = Math.min(d, next) - blend * blend * 0.0045 * 0.25;
    }
    return d;
  };

  const size = box.getSize(new THREE.Vector3()).divideScalar(CELL_M).ceil().addScalar(1);
  const index = (i: number, j: number, k: number) => i + size.x * (j + size.y * k);
  const values = new Float32Array(size.x * size.y * size.z);
  const point = new THREE.Vector3();
  const at = (i: number, j: number, k: number) => point.set(i, j, k).multiplyScalar(CELL_M).add(box.min);
  for (let k = 0; k < size.z; k++) {
    for (let j = 0; j < size.y; j++) {
      for (let i = 0; i < size.x; i++) {
        const d = field(at(i, j, k));
        values[index(i, j, k)] = d;
        // The surface is at least about `d` away: nothing to find until then.
        for (let skip = Math.floor(d / CELL_M) - 2; skip > 0 && i + 1 < size.x; skip--) values[index(++i, j, k)] = d;
      }
    }
  }

  // Surface nets: one vertex in every cell the surface crosses ...
  const vertexOf = new Int32Array(values.length).fill(-1);
  const positions: number[] = [];
  const normals: number[] = [];
  const colors: number[] = [];
  const corners = Array.from({ length: 8 }, (_, c) => [c & 1, (c >> 1) & 1, (c >> 2) & 1]);
  const vertex = new THREE.Vector3();
  const normal = new THREE.Vector3();
  const color = new THREE.Color();
  for (let k = 0; k < size.z - 1; k++) {
    for (let j = 0; j < size.y - 1; j++) {
      for (let i = 0; i < size.x - 1; i++) {
        const v = corners.map(([x, y, z]) => values[index(i + x, j + y, k + z)]);
        let crossings = 0;
        vertex.set(0, 0, 0);
        for (let a = 0; a < 8; a++) {
          for (const bit of [1, 2, 4]) {
            const b = a | bit;
            if (b === a || v[a] < 0 === v[b] < 0) continue;
            const t = v[a] / (v[a] - v[b]);
            vertex.x += corners[a][0] + (corners[b][0] - corners[a][0]) * t;
            vertex.y += corners[a][1] + (corners[b][1] - corners[a][1]) * t;
            vertex.z += corners[a][2] + (corners[b][2] - corners[a][2]) * t;
            crossings++;
          }
        }
        if (crossings === 0) continue;
        vertex.divideScalar(crossings);
        vertex.set(i + vertex.x, j + vertex.y, k + vertex.z).multiplyScalar(CELL_M).add(box.min);
        vertexOf[index(i, j, k)] = positions.length / 3;
        positions.push(vertex.x, vertex.y, vertex.z);
        const slope = (axis: "x" | "y" | "z") => {
          const high = field(point.copy(vertex).setComponent("xyz".indexOf(axis), vertex[axis] + 0.0008));
          return high - field(point.copy(vertex).setComponent("xyz".indexOf(axis), vertex[axis] - 0.0008));
        };
        normal.set(slope("x"), slope("y"), slope("z")).normalize();
        normals.push(normal.x, normal.y, normal.z);
        // The nearest bone's color, softened where two are equally near.
        const distances = skeleton.map((bone) => distanceTo(bone, vertex));
        const nearest = Math.min(...distances);
        color.setRGB(0, 0, 0);
        let total = 0;
        skeleton.forEach((bone, b) => {
          const weight = Math.exp((nearest - distances[b]) / COLOR_EDGE_M);
          total += weight;
          color.r += bone.color.r * weight;
          color.g += bone.color.g * weight;
          color.b += bone.color.b * weight;
        });
        colors.push(color.r / total, color.g / total, color.b / total);
      }
    }
  }

  // ... and a quad across every grid edge it crosses.
  const indices: number[] = [];
  const steps = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let k = 1; k < size.z - 1; k++) {
    for (let j = 1; j < size.y - 1; j++) {
      for (let i = 1; i < size.x - 1; i++) {
        const inside = values[index(i, j, k)] < 0;
        steps.forEach((step, axis) => {
          if (inside === values[index(i + step[0], j + step[1], k + step[2])] < 0) return;
          const [u, w] = [steps[(axis + 1) % 3], steps[(axis + 2) % 3]];
          const cell = (a: number, b: number) => vertexOf[index(i - a * u[0] - b * w[0], j - a * u[1] - b * w[1], k - a * u[2] - b * w[2])];
          const [a, b, c, d] = [cell(1, 1), cell(0, 1), cell(0, 0), cell(1, 0)];
          // Facing along the edge if it leaves the hand.
          if (inside) indices.push(a, b, c, a, c, d);
          else indices.push(a, c, b, a, d, c);
        });
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array((positions.length / 3) * 2), 2));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  return geometry;
}
