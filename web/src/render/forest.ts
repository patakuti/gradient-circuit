/**
 * Draws planted trees: models near the camera, pictures of the same models
 * farther away.
 *
 * Design ref: 02_design.md sections 6.7.5 / 6.7.6.
 */

import * as THREE from "three";
import { createLeafTexture } from "./circuitTextures";
import { foliageMaterial, installFoliageShader, pictureSize, takePictures, type Rng, type Species } from "./treeModels";

// Trees are drawn in groups this size, so the ones out of view cost nothing.
const NEAR_CHUNK_M = 80;
const FAR_CHUNK_M = 240;
const MODEL_VIEW_M = 90; // groups farther than this from the camera switch to pictures

/** Random order, so drawing only the first part thins evenly (render/scenery.ts's setFoliageDensity()). */
export function shuffle<T>(items: T[], rng: Rng): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

interface Planted {
  species: number;
  x: number;
  y: number;
  z: number;
  scale: number;
  turn: number;
  tint: THREE.Color;
}

export class Forest {
  /** For anything else made of leaves. */
  readonly leafMaterial: THREE.MeshStandardMaterial;
  private readonly pictureMaterial: THREE.MeshStandardMaterial;
  private readonly models: THREE.BufferGeometry[];
  private readonly sizes: number[];
  private readonly near = new Map<string, Planted[]>();
  private readonly far = new Map<string, Planted[]>();

  constructor(
    renderer: THREE.WebGLRenderer,
    species: Species[],
    private readonly rng: Rng,
  ) {
    installFoliageShader();
    const leaves = createLeafTexture();
    this.models = species.map((s) => s.build(rng));
    this.sizes = this.models.map(pictureSize);
    this.leafMaterial = foliageMaterial(leaves, 0.42);
    this.pictureMaterial = foliageMaterial(takePictures(renderer, this.models, species.map((s) => s.gaps), leaves), 0.35);
  }

  /** `isNear`: close enough to the course to ever be seen as a model. */
  plant(x: number, groundY: number, z: number, species: number, isNear: boolean, [smallest, largest] = [0.7, 1.25]): void {
    const { rng } = this;
    const tone = 0.82 + 0.36 * rng();
    const tree: Planted = {
      species,
      ...{ x, y: groundY - 0.1, z },
      scale: smallest + (largest - smallest) * rng(),
      turn: rng() * Math.PI * 2,
      tint: new THREE.Color(tone * (0.94 + 0.12 * rng()), tone, tone * (0.9 + 0.12 * rng())),
    };
    const map = isNear ? this.near : this.far;
    const size = isNear ? NEAR_CHUNK_M : FAR_CHUNK_M;
    const key = `${Math.floor(x / size)},${Math.floor(z / size)}`;
    const list = map.get(key);
    if (list) list.push(tree);
    else map.set(key, [tree]);
  }

  build(): THREE.Object3D[] {
    const objects: THREE.Object3D[] = [];
    for (const trees of this.near.values()) {
      shuffle(trees, this.rng);
      const center = trees
        .reduce((sum, tree) => sum.add(new THREE.Vector3(tree.x, tree.y, tree.z)), new THREE.Vector3())
        .divideScalar(trees.length);
      const lod = new THREE.LOD();
      lod.position.copy(center); // what the switching distance is measured to
      const asModels = new THREE.Group().add(...plantModels(trees, this.models, this.leafMaterial));
      [asModels, this.asPictures(trees)].forEach((level, i) => {
        level.position.copy(center).negate(); // the trees themselves are in world coordinates
        lod.addLevel(level, i * MODEL_VIEW_M, 0.05);
      });
      objects.push(lod);
    }
    for (const trees of this.far.values()) {
      const mesh = this.asPictures(shuffle(trees, this.rng));
      mesh.userData.noShadow = true;
      objects.push(mesh);
    }
    return objects;
  }

  private asPictures(trees: Planted[]): THREE.Mesh {
    const mesh = new THREE.Mesh(pictureCards(trees, this.sizes), this.pictureMaterial);
    mesh.name = "distantTrees";
    mesh.userData.fullCount = trees.length * 12;
    return mesh;
  }
}

/** One instanced mesh per species. */
function plantModels(trees: Planted[], models: THREE.BufferGeometry[], material: THREE.Material): THREE.InstancedMesh[] {
  const up = new THREE.Vector3(0, 1, 0);
  const turn = new THREE.Quaternion();
  return models.flatMap((model, species) => {
    const members = trees.filter((tree) => tree.species === species);
    if (members.length === 0) return [];
    const mesh = new THREE.InstancedMesh(model, material, members.length);
    members.forEach((tree, i) => {
      const at = new THREE.Vector3(tree.x, tree.y, tree.z);
      const size = new THREE.Vector3(1, 1, 1).multiplyScalar(tree.scale);
      mesh.setMatrixAt(i, new THREE.Matrix4().compose(at, turn.setFromAxisAngle(up, tree.turn), size));
      mesh.setColorAt(i, tree.tint);
    });
    mesh.name = "trees";
    mesh.userData.fullCount = members.length;
    return [mesh];
  });
}

function pictureCards(trees: Planted[], sizes: number[]): THREE.BufferGeometry {
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const normal = new THREE.Vector3();
  for (const tree of trees) {
    const size = sizes[tree.species] * tree.scale;
    const [u0, u1] = [tree.species / sizes.length, (tree.species + 1) / sizes.length];
    for (const turn of [tree.turn, tree.turn + Math.PI / 2]) {
      const [cx, cz] = [Math.cos(turn), Math.sin(turn)];
      for (const [side, y] of [[-1, 0], [1, 0], [1, 1], [-1, 0], [1, 1], [-1, 1]]) {
        positions.push(tree.x + (cx * side * size) / 2, tree.y + y * size, tree.z + (cz * side * size) / 2);
        // Rounded like a crown instead of flat like a card.
        normal.set(cx * side * 0.6, 0.35 + 0.5 * y, cz * side * 0.6).normalize().toArray(normals, normals.length);
        uvs.push(side < 0 ? u0 : u1, y);
        tree.tint.toArray(colors, colors.length);
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  return geometry;
}
