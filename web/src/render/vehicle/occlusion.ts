/**
 * Darkens the seams and hollows of the car (design 6.8.3): marks where the
 * car is in a coarse grid, then stores in each vertex's color how much of
 * its surroundings is open.
 */

import * as THREE from "three";

const CELL_M = 0.04;
const REACH_CELLS = 9;
const DARKEST = 0.3;

const DIRECTIONS = Array.from({ length: 26 }, (_, i) => {
  // Evenly spread over the sphere (golden spiral).
  const y = 1 - (2 * (i + 0.5)) / 26;
  const r = Math.sqrt(1 - y * y);
  const a = i * 2.39996;
  return new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r);
});

/** @param meshes unindexed, untransformed geometry with a `color` attribute */
export function bakeOcclusion(meshes: THREE.Mesh[]): void {
  const box = new THREE.Box3();
  for (const mesh of meshes) box.expandByObject(mesh);
  box.expandByScalar(CELL_M);
  const size = box.getSize(new THREE.Vector3()).divideScalar(CELL_M).ceil();
  const filled = new Uint8Array(size.x * size.y * size.z);
  const cell = (x: number, y: number, z: number) => {
    const i = Math.floor((x - box.min.x) / CELL_M);
    const j = Math.floor((y - box.min.y) / CELL_M);
    const k = Math.floor((z - box.min.z) / CELL_M);
    return i < 0 || j < 0 || k < 0 || i >= size.x || j >= size.y || k >= size.z ? -1 : i + size.x * (j + size.y * k);
  };

  const corners = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const point = new THREE.Vector3();
  for (const mesh of meshes) {
    const position = mesh.geometry.getAttribute("position") as THREE.BufferAttribute;
    for (let i = 0; i < position.count; i += 3) {
      corners.forEach((corner, k) => corner.fromBufferAttribute(position, i + k));
      const [a, b, c] = corners;
      const steps = Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / (CELL_M * 0.7));
      for (let u = 0; u <= steps; u++) {
        for (let w = 0; w <= steps - u; w++) {
          const s = steps || 1;
          point.copy(a).multiplyScalar(1 - (u + w) / s).addScaledVector(b, u / s).addScaledVector(c, w / s);
          filled[cell(point.x, point.y, point.z)] = 1;
        }
      }
    }
  }

  const normal = new THREE.Vector3();
  for (const mesh of meshes) {
    const position = mesh.geometry.getAttribute("position") as THREE.BufferAttribute;
    const normals = mesh.geometry.getAttribute("normal") as THREE.BufferAttribute;
    const color = mesh.geometry.getAttribute("color") as THREE.BufferAttribute;
    for (let i = 0; i < position.count; i++) {
      normal.fromBufferAttribute(normals, i);
      // Starts clear of the cells the surface itself fills.
      point.fromBufferAttribute(position, i).addScaledVector(normal, CELL_M * 1.8);
      let open = 0;
      let total = 0;
      for (const direction of DIRECTIONS) {
        const weight = direction.dot(normal);
        if (weight <= 0.1) continue;
        total += weight;
        let step = 1;
        while (step <= REACH_CELLS) {
          const d = step * CELL_M;
          const at = cell(point.x + direction.x * d, point.y + direction.y * d, point.z + direction.z * d);
          if (at >= 0 && filled[at]) break;
          step++;
        }
        open += weight * ((step - 1) / REACH_CELLS);
      }
      const light = THREE.MathUtils.lerp(DARKEST, 1, total > 0 ? open / total : 1);
      color.setXYZ(i, light, light, light);
    }
  }
}
