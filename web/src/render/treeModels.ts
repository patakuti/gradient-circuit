/**
 * Models of trees, and pictures of them for the distance.
 *
 * Design ref: 02_design.md sections 6.7.5 / 6.7.6. A tree is a trunk with
 * sprays of leaves on cards.
 */

import * as THREE from "three";
import { leafUv, type LeafCell } from "./circuitTextures";

const PICTURE_PX = 256;

export type Rng = () => number;

export interface Species {
  height: number; // [m] of the model; instances are scaled around it
  /** What shows between the leaves of its picture: their own color, or edges would darken in the distance. */
  gaps: number;
  /** Chance relative to the others in a wood. */
  share: number;
  build: (rng: Rng) => THREE.BufferGeometry;
}

/** Collects leaf cards and tapering wood into one geometry. */
export class TreeShape {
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

  /** A frond bending along `points`, the leaf's texture stretched over its length. */
  frond(points: THREE.Vector3[], side: THREE.Vector3, width: number, cell: LeafCell, shade: number): void {
    const [u0, v0, u1, v1] = leafUv(cell);
    const middle = (v0 + v1) / 2;
    const lit = new THREE.Vector3();
    for (let i = 0; i + 1 < points.length; i++) {
      const [ua, ub] = [i, i + 1].map((k) => u0 + ((u1 - u0) * k) / (points.length - 1));
      lit.copy(points[i + 1]).sub(points[i]).cross(side).normalize();
      if (lit.y < 0) lit.negate();
      lit.y += 0.5;
      lit.normalize();
      // Two halves folded up from the stem.
      for (const [way, edge] of [[-1, v0], [1, v1]] as const) {
        const rim = (p: THREE.Vector3): THREE.Vector3 => p.clone().addScaledVector(side, (way * width) / 2).setY(p.y + width * 0.12);
        const corners = [
          [points[i], ua, middle], [points[i + 1], ub, middle], [rim(points[i + 1]), ub, edge],
          [points[i], ua, middle], [rim(points[i + 1]), ub, edge], [rim(points[i]), ua, edge],
        ] as const;
        for (const [p, u, v] of corners) {
          p.toArray(this.positions, this.positions.length);
          lit.toArray(this.normals, this.normals.length);
          this.uvs.push(u, v);
          this.colors.push(shade, shade, shade);
        }
      }
    }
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
export function broadleaf(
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
export function conifer(rng: Rng, height: number, radius: number): THREE.BufferGeometry {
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

/** A date palm: a rough trunk, arching fronds, and a skirt of old ones. */
export function palm(rng: Rng, height: number, reach: number): THREE.BufferGeometry {
  const tree = new TreeShape();
  const lean = (rng() - 0.5) * 0.8;
  const trunk = [0, 0.4, 0.75, 1].map((t) => new THREE.Vector3(lean * t * t, -0.4 + (height + 0.4) * t, lean * 0.4 * t));
  for (let i = 0; i < 3; i++) tree.wood(trunk[i], trunk[i + 1], 0.27 - 0.03 * i, 0.25 - 0.03 * i, 0.85);
  const crown = trunk[3];
  const fronds = 30;
  for (let i = 0; i < fronds; i++) {
    const t = i / (fronds - 1); // 0 = lowest, hanging; 1 = youngest, upright
    const angle = i * 2.399 + rng() * 0.3;
    const out = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle));
    const side = new THREE.Vector3(-out.z, 0, out.x);
    const lift = -0.35 + 1.5 * t;
    const length = reach * (0.85 + 0.25 * rng()) * (t < 0.15 ? 0.7 : 1);
    const points = [0, 0.3, 0.62, 1].map((u) =>
      crown.clone().addScaledVector(out, length * u * (1 - 0.28 * t * (1 - u) - 0.12 * u)).add(new THREE.Vector3(0, length * (lift * u * 0.62 - 0.85 * u * u), 0)),
    );
    tree.frond(points, side, 0.34 * reach, "palm", 0.6 + 0.42 * t);
  }
  return tree.build();
}

/** A tall narrow column, like an Italian cypress. */
export function column(rng: Rng, height: number, radius: number, cell: LeafCell): THREE.BufferGeometry {
  const tree = new TreeShape();
  tree.wood(new THREE.Vector3(0, -0.5, 0), new THREE.Vector3(0, height * 0.5, 0), 0.16, 0.06, 0.6);
  const rows = 11;
  for (let i = 0; i < rows; i++) {
    const t = i / (rows - 1);
    const wide = radius * Math.sin(Math.PI * Math.min(0.97, 0.16 + 0.82 * t)) ** 0.7;
    for (let k = 0; k < 6; k++) {
      const angle = (k / 6) * Math.PI * 2 + i * 0.7 + rng() * 0.4;
      const out = new THREE.Vector3(Math.cos(angle), 0, Math.sin(angle));
      const center = out.clone().multiplyScalar(wide * 0.55).setY(height * (0.05 + 0.88 * t));
      const right = new THREE.Vector3(-out.z, 0, out.x).multiplyScalar(wide * 1.5);
      const lit = out.clone().setY(0.35).normalize();
      tree.card(center, right, out.clone().multiplyScalar(-wide * 0.25).setY(height * 0.17), cell, 0.62 + 0.35 * t, lit);
    }
  }
  return tree.build();
}

let shaderInstalled = false;

/**
 * Leaves need two changes to three.js's lighting: a card's normal stands for
 * the whole crown, so it must not flip on the card's back; and shrunken
 * textures average leaves with gaps until nothing passes the alpha test, so
 * coverage is boosted with distance.
 */
export function installFoliageShader(): void {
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

export function foliageMaterial(map: THREE.Texture, alphaTest: number): THREE.MeshStandardMaterial {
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
export function takePictures(
  renderer: THREE.WebGLRenderer,
  models: THREE.BufferGeometry[],
  gaps: number[],
  leaves: THREE.Texture,
): THREE.Texture {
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
    renderer.setClearColor(gaps[i], 0);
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
export function pictureSize(model: THREE.BufferGeometry): number {
  model.computeBoundingBox();
  const { min, max } = model.boundingBox!;
  return Math.max(max.y, 2 * Math.max(-min.x, max.x, -min.z, max.z)) * 1.02;
}
