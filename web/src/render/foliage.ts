/**
 * Trees and long grass.
 *
 * Design ref: 02_design.md section 6.7.5. Trees near the course are models: a
 * trunk with sprays of leaves on cards. Everything farther away, from the
 * course or from the camera, is a picture of those same models, taken at
 * startup and pasted on two crossed cards.
 */

import * as THREE from "three";
import type { CircuitFacilities, SideRange } from "../course/facilities";
import type { Track } from "../sim/track";
import { createLeafTexture, leafUv, type LeafCell } from "./circuitTextures";
import { trackBounds } from "./environment";
import { forestAt, type Landscape } from "./landscape";
import { besideTrack, frameAt, rangeLength } from "./placement";
import { createRng } from "./scenery";

const MODEL_REACH_M = 18; // beyond the level ground: closer trees are models, farther ones pictures
const NEAR_SPACING_M = 7.5;
const FAR_SPACING_M = 11;
const FAR_REACH_M = 620; // past the course; the haze and the ground's own color take over from there
// Trees are drawn in groups this size, so the ones out of view cost nothing.
const NEAR_CHUNK_M = 80;
const FAR_CHUNK_M = 240;
const MODEL_VIEW_M = 90; // groups farther than this from the camera switch to pictures
const CHERRY_SPACING_M = 9;
const GRASS_SPACING_M = 0.5;
const PICTURE_PX = 256;

type Rng = () => number;

interface Species {
  height: number; // [m] of the model; instances are scaled around it
  /** Chance relative to the others in a wood. */
  share: number;
  build: (rng: Rng) => THREE.BufferGeometry;
}

/** Collects leaf cards and tapering wood into one geometry. */
class TreeShape {
  private readonly positions: number[] = [];
  private readonly normals: number[] = [];
  private readonly uvs: number[] = [];
  private readonly colors: number[] = [];

  /** `shade` darkens the inside and underside of the crown, which get no ambient occlusion otherwise. */
  card(center: THREE.Vector3, right: THREE.Vector3, up: THREE.Vector3, cell: LeafCell, shade: number, lit: THREE.Vector3): void {
    const [u0, v0, u1, v1] = leafUv(cell);
    const corner = (x: number, y: number, u: number, v: number): void => {
      center.clone().addScaledVector(right, x).addScaledVector(up, y).toArray(this.positions, this.positions.length);
      lit.toArray(this.normals, this.normals.length);
      this.uvs.push(u, v);
      this.colors.push(shade, shade, shade);
    };
    corner(-0.5, -0.5, u0, v0);
    corner(0.5, -0.5, u1, v0);
    corner(0.5, 0.5, u1, v1);
    corner(-0.5, -0.5, u0, v0);
    corner(0.5, 0.5, u1, v1);
    corner(-0.5, 0.5, u0, v1);
  }

  wood(from: THREE.Vector3, to: THREE.Vector3, bottom: number, top: number, shade = 0.75): void {
    const [u0, v0, u1, v1] = leafUv("bark");
    const axis = to.clone().sub(from).normalize();
    const side = new THREE.Vector3(axis.z, 0.01, axis.x).cross(axis).normalize();
    const front = side.clone().cross(axis);
    const sides = 6;
    const ring = (i: number, radius: number, base: THREE.Vector3): [THREE.Vector3, THREE.Vector3] => {
      const a = (i / sides) * Math.PI * 2;
      const out = side.clone().multiplyScalar(Math.cos(a)).addScaledVector(front, Math.sin(a));
      return [base.clone().addScaledVector(out, radius), out];
    };
    for (let i = 0; i < sides; i++) {
      const [a, na] = ring(i, bottom, from);
      const [b, nb] = ring(i + 1, bottom, from);
      const [c, nc] = ring(i + 1, top, to);
      const [d, nd] = ring(i, top, to);
      const [ua, ub] = [i, i + 1].map((k) => u0 + ((u1 - u0) * k) / sides);
      for (const [p, n, u, v] of [[a, na, ua, v0], [b, nb, ub, v0], [c, nc, ub, v1], [a, na, ua, v0], [c, nc, ub, v1], [d, nd, ua, v1]] as const) {
        p.toArray(this.positions, this.positions.length);
        n.toArray(this.normals, this.normals.length);
        this.uvs.push(u, v);
        this.colors.push(shade, shade, shade);
      }
    }
  }

  build(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    for (const [name, data, size] of [
      ["position", this.positions, 3],
      ["normal", this.normals, 3],
      ["uv", this.uvs, 2],
      ["color", this.colors, 3],
    ] as const) {
      geometry.setAttribute(name, new THREE.Float32BufferAttribute(data, size));
    }
    return geometry;
  }
}

function randomDirection(rng: Rng): THREE.Vector3 {
  const y = rng() * 2 - 1;
  const angle = rng() * Math.PI * 2;
  const r = Math.sqrt(1 - y * y);
  return new THREE.Vector3(Math.cos(angle) * r, y, Math.sin(angle) * r);
}

/** A crown made of several leafy clumps on a branching trunk. */
function broadleaf(
  rng: Rng,
  cell: LeafCell,
  shape: { height: number; trunk: number; crown: [number, number]; clumps: number; cards: number; card: number },
): THREE.BufferGeometry {
  const tree = new TreeShape();
  const [radius, halfHeight] = shape.crown;
  const middle = new THREE.Vector3(0, shape.height - halfHeight, 0);
  const fork = new THREE.Vector3((rng() - 0.5) * 0.5, shape.trunk, (rng() - 0.5) * 0.5);
  tree.wood(new THREE.Vector3(0, -0.6, 0), fork, 0.028 * shape.height, 0.02 * shape.height);
  for (let i = 0; i < shape.clumps; i++) {
    // Clumps ring the crown; the last one tops it.
    const angle = (i / (shape.clumps - 1)) * Math.PI * 2 + rng();
    const last = i === shape.clumps - 1;
    const out = last ? 0.1 : 0.5 + 0.15 * rng();
    const clump = middle.clone().add(
      new THREE.Vector3(Math.cos(angle) * out * radius, (last ? 0.5 : (rng() - 0.55) * 0.75) * halfHeight, Math.sin(angle) * out * radius),
    );
    tree.wood(fork, clump, 0.012 * shape.height, 0.005 * shape.height, 0.6);
    const clumpRadius = radius * (0.48 + 0.12 * rng());
    for (let k = 0; k < shape.cards; k++) {
      const direction = randomDirection(rng);
      if (direction.y < -0.35) direction.y *= -0.6;
      const center = clump.clone().addScaledVector(direction, clumpRadius * (0.55 + 0.45 * rng()));
      const facing = direction.clone().add(randomDirection(rng).multiplyScalar(0.7)).normalize();
      const right = new THREE.Vector3(0, 1, 0).cross(facing).normalize();
      const up = facing.clone().cross(right);
      const spin = (rng() - 0.5) * 1.6;
      const size = shape.card * (0.8 + 0.4 * rng());
      const r2 = right.clone().multiplyScalar(Math.cos(spin)).addScaledVector(up, Math.sin(spin)).multiplyScalar(size);
      const u2 = up.multiplyScalar(Math.cos(spin)).addScaledVector(right, -Math.sin(spin)).multiplyScalar(size);
      const fromMiddle = center.clone().sub(middle).divide(new THREE.Vector3(radius, halfHeight, radius));
      const shade = THREE.MathUtils.clamp(0.5 + 0.33 * fromMiddle.length() + 0.22 * fromMiddle.y, 0.38, 1.05);
      const lit = fromMiddle.normalize().multiplyScalar(0.8).add(direction.multiplyScalar(0.35));
      lit.y += 0.35;
      tree.card(center, r2, u2, cell, shade, lit.normalize());
    }
  }
  return tree.build();
}

/** Drooping branches in whorls around a straight trunk, like a Japanese cedar. */
function conifer(rng: Rng, height: number, radius: number): THREE.BufferGeometry {
  const tree = new TreeShape();
  tree.wood(new THREE.Vector3(0, -0.6, 0), new THREE.Vector3(0, height * 0.96, 0), 0.024 * height, 0.01);
  const whorls = 17;
  for (let i = 0; i < whorls; i++) {
    const t = i / (whorls - 1);
    const y = height * (0.16 + 0.8 * t);
    const reach = radius * (1 - t) ** 0.8 + 0.35;
    const branches = Math.round(8 - 3 * t);
    for (let k = 0; k < branches; k++) {
      const angle = ((k + rng() * 0.6) / branches) * Math.PI * 2 + i * 1.3;
      const out = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle));
      const along = out.clone().setY(-0.35 + 0.45 * t).normalize();
      const length = reach * (0.9 + 0.35 * rng());
      const center = new THREE.Vector3(0, y, 0).addScaledVector(along, length * 0.5);
      const flat = new THREE.Vector3(0, 1, 0).cross(along).normalize();
      const lit = out.clone().multiplyScalar(0.7).setY(0.7).normalize();
      const shade = 0.62 + 0.3 * t + 0.1 * rng();
      const width = Math.max(length * 1.15, 1.3);
      // Two crossed cards per branch, so it has body from every side.
      tree.card(center, along.clone().multiplyScalar(length), flat.clone().multiplyScalar(width), "conifer", shade, lit);
      const upright = along.clone().cross(flat).multiplyScalar(-width * 0.75);
      tree.card(center, along.multiplyScalar(length), upright, "conifer", shade * 0.92, lit);
    }
  }
  return tree.build();
}

const WOODLAND: Species[] = [
  { height: 10, share: 0.3, build: (rng) => broadleaf(rng, "broad", { height: 10, trunk: 3.2, crown: [4, 3.7], clumps: 7, cards: 13, card: 2.5 }) },
  { height: 8, share: 0.22, build: (rng) => broadleaf(rng, "broad", { height: 8, trunk: 2, crown: [3.7, 3.1], clumps: 6, cards: 13, card: 2.4 }) },
  { height: 9, share: 0.2, build: (rng) => broadleaf(rng, "young", { height: 9, trunk: 2.8, crown: [3.3, 3.4], clumps: 6, cards: 12, card: 2.2 }) },
  { height: 13, share: 0.23, build: (rng) => conifer(rng, 13, 2.7) },
  { height: 6.5, share: 0.05, build: (rng) => broadleaf(rng, "blossom", { height: 6.5, trunk: 1.8, crown: [3.8, 2.3], clumps: 7, cards: 11, card: 2.1 }) },
];
const CHERRY = WOODLAND.length - 1;

let shaderInstalled = false;

/**
 * Leaves need two changes to three.js's lighting: a card's normal stands for
 * the whole crown, so it must not flip on the card's back; and shrunken
 * textures average leaves with gaps until nothing passes the alpha test, so
 * coverage is boosted with distance.
 */
function installFoliageShader(): void {
  if (shaderInstalled) return;
  shaderInstalled = true;
  const replace = (chunk: "normal_fragment_begin" | "alphatest_fragment", from: string | null, to: string): void => {
    const source = THREE.ShaderChunk[chunk];
    if (from !== null && !source.includes(from)) throw new Error(`three.js ${chunk} chunk changed; update installFoliageShader`);
    THREE.ShaderChunk[chunk] = from === null ? to + source : source.replace(from, to);
  };
  replace(
    "normal_fragment_begin",
    "float faceDirection = gl_FrontFacing ? 1.0 : - 1.0;",
    /* glsl */ `
    #ifdef FOLIAGE
      float faceDirection = 1.0;
    #else
      float faceDirection = gl_FrontFacing ? 1.0 : - 1.0;
    #endif
    `,
  );
  replace(
    "alphatest_fragment",
    null,
    /* glsl */ `
    #if defined( FOLIAGE ) && defined( USE_MAP )
    {
      vec2 texels = vMapUv * vec2(textureSize(map, 0));
      vec2 dx = dFdx(texels);
      vec2 dy = dFdy(texels);
      float level = max(0.0, 0.5 * log2(max(dot(dx, dx), dot(dy, dy))));
      diffuseColor.a *= 1.0 + 0.28 * level;
    }
    #endif
    `,
  );
}

function foliageMaterial(map: THREE.Texture, alphaTest: number): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({
    map,
    alphaTest,
    alphaToCoverage: true,
    vertexColors: true,
    roughness: 0.9,
    side: THREE.DoubleSide,
  });
  material.defines = { ...material.defines, FOLIAGE: "" };
  return material;
}

/** Photographs every model from the side, next to each other. */
function takePictures(renderer: THREE.WebGLRenderer, models: THREE.BufferGeometry[], leaves: THREE.Texture): THREE.Texture {
  const target = new THREE.WebGLRenderTarget(PICTURE_PX * models.length, PICTURE_PX, {
    type: THREE.HalfFloatType, // linear colors: 8 bits would band in the dark greens
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
    anisotropy: 4,
  });
  const material = new THREE.MeshBasicMaterial({ map: leaves, alphaTest: 0.4, vertexColors: true, side: THREE.DoubleSide });
  const scene = new THREE.Scene();
  const mesh = new THREE.Mesh(models[0], material);
  scene.add(mesh);
  const camera = new THREE.OrthographicCamera(-0.5, 0.5, 1, 0, 0.1, 100);
  camera.position.z = 50;

  const previous = { target: renderer.getRenderTarget(), color: renderer.getClearColor(new THREE.Color()), alpha: renderer.getClearAlpha(), autoClear: renderer.autoClear };
  renderer.setRenderTarget(target);
  renderer.autoClear = false;
  models.forEach((model, i) => {
    mesh.geometry = model;
    const size = pictureSize(model);
    camera.left = -size / 2;
    camera.right = size / 2;
    camera.top = size;
    camera.updateProjectionMatrix();
    target.viewport.set(i * PICTURE_PX, 0, PICTURE_PX, PICTURE_PX);
    target.scissor.copy(target.viewport);
    target.scissorTest = true;
    renderer.setRenderTarget(target);
    // The gaps take the leaves' own color, or edges would darken in the distance.
    const blossom = i === CHERRY;
    renderer.setClearColor(blossom ? 0xc9a3ae : 0x36481f, 0);
    renderer.clear();
    renderer.render(scene, camera);
  });
  renderer.setRenderTarget(previous.target);
  renderer.setClearColor(previous.color, previous.alpha);
  renderer.autoClear = previous.autoClear;
  material.dispose();
  return target.texture;
}

/** Side of the square a model's picture covers, from the ground up. */
function pictureSize(model: THREE.BufferGeometry): number {
  model.computeBoundingBox();
  const { min, max } = model.boundingBox!;
  return Math.max(max.y, 2 * Math.max(-min.x, max.x, -min.z, max.z)) * 1.02;
}

/** Random order, so drawing only the first part thins evenly (render/scenery.ts's setFoliageDensity()). */
function shuffle<T>(items: T[], rng: Rng): T[] {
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

export function buildFoliage(
  renderer: THREE.WebGLRenderer,
  track: Track,
  landscape: Landscape,
  facilities: CircuitFacilities,
  /** Barriers standing in grass, where some of it escapes the mower. */
  unmown: SideRange[],
): THREE.Group {
  installFoliageShader();
  const group = new THREE.Group();
  group.name = "foliage";
  const rng = createRng(3);
  const leaves = createLeafTexture();
  const models = WOODLAND.map((species) => species.build(rng));
  const pictures = takePictures(renderer, models, leaves);

  const near = new Map<string, Planted[]>();
  const far = new Map<string, Planted[]>();
  const plant = (x: number, z: number, species: number, isNear: boolean): void => {
    const tone = 0.82 + 0.36 * rng();
    const tree: Planted = {
      species,
      ...{ x, y: landscape.heightAt(x, z) - 0.1, z },
      scale: 0.7 + 0.55 * rng(),
      turn: rng() * Math.PI * 2,
      tint: new THREE.Color(tone * (0.94 + 0.12 * rng()), tone, tone * (0.9 + 0.12 * rng())),
    };
    const map = isNear ? near : far;
    const size = isNear ? NEAR_CHUNK_M : FAR_CHUNK_M;
    const key = `${Math.floor(x / size)},${Math.floor(z / size)}`;
    const list = map.get(key);
    if (list) list.push(tree);
    else map.set(key, [tree]);
  };
  const pickSpecies = (x: number, z: number): number => {
    // Conifers gather in stands instead of being sprinkled evenly.
    let roll = rng();
    const conifers = forestAt(x + 900, z - 700, 50) > 0.5 ? 3 : 0.35;
    const weights = WOODLAND.map((species, i) => species.share * (i === 3 ? conifers : 1));
    roll *= weights.reduce((a, b) => a + b);
    return Math.max(0, weights.findIndex((w) => (roll -= w) < 0));
  };

  plantCherries(track, landscape, facilities, (x, z) => plant(x, z, CHERRY, true));
  const bounds = trackBounds(track);
  const wander = (at: number, spacing: number): number => at + (rng() - 0.5) * spacing * 0.9;
  for (const [spacing, isNear] of [[NEAR_SPACING_M, true], [FAR_SPACING_M, false]] as const) {
    const reach = isNear ? 80 : FAR_REACH_M;
    for (let gx = bounds.minX - reach; gx < bounds.maxX + reach; gx += spacing) {
      for (let gz = bounds.minZ - reach; gz < bounds.maxZ + reach; gz += spacing) {
        const x = wander(gx, spacing);
        const z = wander(gz, spacing);
        const clearance = landscape.clearance(x, z);
        if (clearance < MODEL_REACH_M !== isNear) continue;
        if (rng() > forestAt(x, z, clearance) * 0.92 + (clearance > 5 ? 0.012 : 0)) continue;
        plant(x, z, pickSpecies(x, z), isNear);
      }
    }
  }

  const leafMaterial = foliageMaterial(leaves, 0.42);
  const pictureMaterial = foliageMaterial(pictures, 0.35);
  const sizes = models.map(pictureSize);
  const asPictures = (trees: Planted[]): THREE.Mesh => {
    const mesh = new THREE.Mesh(pictureCards(trees, sizes), pictureMaterial);
    mesh.name = "distantTrees";
    mesh.userData.fullCount = trees.length * 12;
    return mesh;
  };
  for (const trees of near.values()) {
    shuffle(trees, rng);
    const center = trees
      .reduce((sum, tree) => sum.add(new THREE.Vector3(tree.x, tree.y, tree.z)), new THREE.Vector3())
      .divideScalar(trees.length);
    const lod = new THREE.LOD();
    lod.position.copy(center); // what the switching distance is measured to
    const asModels = new THREE.Group().add(...plantModels(trees, models, leafMaterial));
    [asModels, asPictures(trees)].forEach((level, i) => {
      level.position.copy(center).negate(); // the trees themselves are in world coordinates
      lod.addLevel(level, i * MODEL_VIEW_M, 0.05);
    });
    group.add(lod);
  }
  for (const trees of far.values()) {
    const mesh = asPictures(shuffle(trees, rng));
    mesh.userData.noShadow = true;
    group.add(mesh);
  }

  group.add(...buildLongGrass(track, unmown, leafMaterial));
  return group;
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

/** A loose row of cherry trees behind the barrier. */
function plantCherries(
  track: Track,
  landscape: Landscape,
  facilities: CircuitFacilities,
  plant: (x: number, z: number) => void,
): void {
  const rng = createRng(17);
  for (const range of facilities.cherryTrees) {
    for (let along = 0; along < rangeLength(track, range); along += CHERRY_SPACING_M) {
      for (const row of [0, 1]) {
        if (rng() < 0.2 + 0.25 * row) continue;
        const sample = track.sampleAt(range.sStart + along + (rng() - 0.5) * 4);
        const at = besideTrack(sample, range.side, 10 + row * 8 + rng() * 3, 0);
        if (landscape.clearance(at.x, at.z) > 1) plant(at.x, at.z);
      }
    }
  }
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

/** Grass the mower can't reach, along the foot of the barriers and behind them. */
function buildLongGrass(
  track: Track,
  ranges: SideRange[],
  material: THREE.Material,
): THREE.InstancedMesh[] {
  const rng = createRng(41);
  const tuft = new TreeShape();
  for (const angle of [0.3, 1.9]) {
    const right = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle));
    tuft.card(new THREE.Vector3(0, 0.42, 0), right, new THREE.Vector3(0, 0.9, 0), "grass", 0.6, new THREE.Vector3(0, 1, 0));
  }
  const geometry = tuft.build();
  const chunks = new Map<number, THREE.Matrix4[]>();
  for (const range of ranges) {
    for (let along = 0; along < rangeLength(track, range); along += GRASS_SPACING_M) {
      if (rng() < 0.3) continue;
      const s = range.sStart + along + rng() * GRASS_SPACING_M;
      const behind = rng();
      const frame = frameAt(track, s, range.side, 0.2 + 3.4 * behind * behind);
      const scale = 0.35 + 0.5 * rng();
      frame.multiply(new THREE.Matrix4().makeRotationY(rng() * Math.PI)).scale(new THREE.Vector3(scale * 1.2, scale, scale * 1.2));
      const chunk = Math.floor((((s % track.length) + track.length) % track.length) / 120) * 2 + (range.side === "left" ? 0 : 1);
      const list = chunks.get(chunk);
      if (list) list.push(frame);
      else chunks.set(chunk, [frame]);
    }
  }
  return [...chunks.values()].map((matrices) => {
    const mesh = new THREE.InstancedMesh(geometry, material, matrices.length);
    shuffle(matrices, rng).forEach((matrix, i) => mesh.setMatrixAt(i, matrix));
    mesh.name = "longGrass";
    mesh.userData.noShadow = true;
    mesh.userData.fullCount = matrices.length;
    return mesh;
  });
}
