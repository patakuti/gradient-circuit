/**
 * Merges parts that never move against each other into one mesh per
 * material, to keep the car's draw calls low (design 6.8.3).
 */

import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

export class PartCollector {
  private readonly parts = new Map<THREE.Material, THREE.BufferGeometry[]>();

  readonly add = (material: THREE.Material, ...geometries: THREE.BufferGeometry[]): void => {
    const list = this.parts.get(material) ?? [];
    // Extrusions come unindexed; merging needs them all alike.
    list.push(...geometries.map((g) => (g.index ? g.toNonIndexed() : g)));
    this.parts.set(material, list);
  };

  meshes(): THREE.Mesh[] {
    return [...this.parts].map(([material, list]) => new THREE.Mesh(mergeGeometries(list), material));
  }
}

/** The same group with its meshes baked together, in the group's own coordinates. */
export function mergeGroup(group: THREE.Group): THREE.Group {
  const collector = new PartCollector();
  group.updateMatrixWorld(true);
  const toGroup = group.matrixWorld.clone().invert();
  group.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const geometry = (object.geometry as THREE.BufferGeometry).clone();
    collector.add(object.material as THREE.Material, geometry.applyMatrix4(toGroup.clone().multiply(object.matrixWorld)));
  });
  group.clear();
  group.add(...collector.meshes());
  return group;
}
