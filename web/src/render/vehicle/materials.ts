/**
 * The car's materials and the patterns painted on canvases (design 6.8.3).
 * Every name on the car is made up (requirement 2.2).
 */

import * as THREE from "three";
import { createRng } from "../scenery";

// Side view covered by the livery texture, car-local [m].
const LIVERY_Z_MIN = -2.8;
const LIVERY_Z_MAX = 2.8;
const LIVERY_Y_MAX = 1.4;
const WEAVE_TILE_M = 0.03;

const RED = "#b3101a";
const DEEP_RED = "#5e060e";
const WHITE = "#ecece8";
const NAVY = "#101b40";
const GOLD = "#c9a24a";
const CARBON = "#121418";

function canvas(width: number, height: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const element = document.createElement("canvas");
  element.width = width;
  element.height = height;
  const ctx = element.getContext("2d");
  if (!ctx) throw new Error("2D canvas context unavailable");
  return [element, ctx];
}

function texture(element: HTMLCanvasElement): THREE.CanvasTexture {
  const map = new THREE.CanvasTexture(element);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return map;
}

/** Paint as seen from the side, with panel gaps, fasteners and road grime. */
function liveryTexture(): THREE.CanvasTexture {
  const [element, ctx] = canvas(4096, 1024);
  const scale = element.width / (LIVERY_Z_MAX - LIVERY_Z_MIN); // px per meter
  const x = (z: number) => (z - LIVERY_Z_MIN) * scale;
  const y = (h: number) => (1 - h / LIVERY_Y_MAX) * element.height;
  const fill = (color: string, points: [number, number][]) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    points.forEach(([z, h], i) => (i === 0 ? ctx.moveTo(x(z), y(h)) : ctx.lineTo(x(z), y(h))));
    ctx.fill();
  };
  ctx.fillStyle = RED;
  ctx.fillRect(0, 0, element.width, element.height);

  // Slanted blades that break the red up toward the tail.
  const blade = (color: string, front: number, width: number) =>
    fill(color, [[front, 1.4], [front - width, 1.4], [front - width + 0.95, 0], [front + 0.95, 0]]);
  blade(DEEP_RED, -1.68, 0.2);
  blade(WHITE, -1.92, 0.3);
  blade(GOLD, -2.22, 0.025);
  blade(NAVY, -2.27, 2.5);
  blade(RED, -2.42, 0.05);
  // A flash along the flank, sharp at the front.
  fill(NAVY, [[0.66, 0.36], [-0.7, 0.2], [-2.8, 0.2], [-2.8, 0.36], [-0.9, 0.36]]);
  fill(GOLD, [[0.72, 0.365], [-0.9, 0.36], [-2.8, 0.36], [-2.8, 0.378], [-0.9, 0.378]]);
  // Nose: white tip and a navy chevron.
  fill(WHITE, [[2.8, 0], [2.28, 0], [2.12, 1.4], [2.8, 1.4]]);
  fill(NAVY, [[2.24, 0], [2.14, 0], [1.98, 1.4], [2.08, 1.4]]);
  fill(CARBON, [[2.8, 0], [-2.8, 0], [-2.8, 0.17], [0.9, 0.19], [2.8, 0.2]]);

  // Panel gaps: a dark line with a lit edge, and fasteners beside it.
  const gap = (points: [number, number][]) => {
    for (const [color, shift, width] of [["rgba(255,255,255,0.28)", 2.5, 2], ["rgba(8,4,6,0.85)", 0, 3]] as const) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.beginPath();
      points.forEach(([z, h], i) => (i === 0 ? ctx.moveTo(x(z) + shift, y(h)) : ctx.lineTo(x(z) + shift, y(h))));
      ctx.stroke();
    }
  };
  const fasteners = (z0: number, h0: number, z1: number, h1: number, count: number) => {
    for (let i = 0; i < count; i++) {
      const t = i / (count - 1);
      const [cx, cy] = [x(z0 + (z1 - z0) * t), y(h0 + (h1 - h0) * t)];
      ctx.fillStyle = "rgba(10,8,10,0.8)";
      ctx.beginPath();
      ctx.arc(cx, cy, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#8d9096";
      ctx.beginPath();
      ctx.arc(cx, cy, 3.6, 0, Math.PI * 2);
      ctx.fill();
    }
  };
  gap([[1.62, 0], [1.62, 1.4]]);
  fasteners(1.58, 0.26, 1.58, 0.44, 4);
  gap([[1.05, 0], [0.98, 1.4]]);
  gap([[-0.7, 0], [-0.7, 1.4]]);
  fasteners(-0.74, 0.3, -0.74, 1.0, 9);
  gap([[-0.7, 0.62], [-2.8, 0.44]]);
  fasteners(-0.85, 0.635, -2.2, 0.52, 14);
  gap([[-1.5, 0], [-1.5, 0.55]]);

  // Rubber and dust picked up low down and behind the wheels.
  const rng = createRng(5);
  const grime = ctx.createLinearGradient(0, y(0.4), 0, y(0.12));
  grime.addColorStop(0, "rgba(28,22,18,0)");
  grime.addColorStop(1, "rgba(28,22,18,0.55)");
  ctx.fillStyle = grime;
  ctx.fillRect(0, y(0.4), element.width, y(0) - y(0.4));
  for (let i = 0; i < 2600; i++) {
    const h = rng() ** 2 * 0.7 + 0.12;
    const length = 2 + rng() * 14;
    ctx.fillStyle = `rgba(16,13,12,${0.12 + rng() * 0.35})`;
    ctx.fillRect(rng() * element.width, y(h), length, 1 + rng() * 2);
  }
  return texture(element);
}

function projectLivery(geometry: THREE.BufferGeometry): void {
  const position = geometry.getAttribute("position");
  const uv = new Float32Array(position.count * 2);
  for (let i = 0; i < position.count; i++) {
    uv[i * 2] = (position.getZ(i) - LIVERY_Z_MIN) / (LIVERY_Z_MAX - LIVERY_Z_MIN);
    uv[i * 2 + 1] = position.getY(i) / LIVERY_Y_MAX;
  }
  geometry.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
}

/** Flat projection along each triangle's main axis, so the weave keeps its size everywhere. */
function projectWeave(geometry: THREE.BufferGeometry): void {
  const position = geometry.getAttribute("position") as THREE.BufferAttribute;
  const uv = new Float32Array(position.count * 2);
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (let i = 0; i < position.count; i += 3) {
    a.fromBufferAttribute(position, i);
    b.fromBufferAttribute(position, i + 1).sub(a);
    c.fromBufferAttribute(position, i + 2).sub(a);
    b.cross(c);
    const [nx, ny, nz] = [Math.abs(b.x), Math.abs(b.y), Math.abs(b.z)];
    const [u, w] = ny >= nx && ny >= nz ? [0, 2] : nx >= nz ? [2, 1] : [0, 1];
    for (let k = i; k < i + 3; k++) {
      uv[k * 2] = position.getComponent(k, u) / WEAVE_TILE_M;
      uv[k * 2 + 1] = position.getComponent(k, w) / WEAVE_TILE_M;
    }
  }
  geometry.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
}

const projections = new WeakMap<THREE.Material, (geometry: THREE.BufferGeometry) => void>();

/** How this material's texture lies on unindexed geometry in car coordinates, if not by its own UVs. */
export function projectionOf(material: THREE.Material): ((geometry: THREE.BufferGeometry) => void) | undefined {
  return projections.get(material);
}

/** Twill weave: each thread passes over two and under two. */
function weaveTexture(): THREE.CanvasTexture {
  const threads = 8;
  const [element, ctx] = canvas(128, 128);
  const size = 128 / threads;
  for (let i = 0; i < threads; i++) {
    for (let j = 0; j < threads; j++) {
      const warp = (i + j) % 4 < 2;
      const shade = ctx.createLinearGradient(i * size, j * size, warp ? i * size : (i + 1) * size, warp ? (j + 1) * size : j * size);
      const [edge, middle] = warp ? ["#0c0d0f", "#24262b"] : ["#050506", "#0f1013"];
      shade.addColorStop(0, edge);
      shade.addColorStop(0.5, middle);
      shade.addColorStop(1, edge);
      ctx.fillStyle = shade;
      ctx.fillRect(i * size, j * size, size, size);
    }
  }
  const map = texture(element);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  return map;
}

/** Lettering on a clear background. */
export function textTexture(text: string, width: number, height: number, color = WHITE): THREE.CanvasTexture {
  const [element, ctx] = canvas(width, height);
  ctx.fillStyle = color;
  ctx.font = `italic 900 ${height * 0.78}px sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, width / 2, height * 0.54, width * 0.96);
  return texture(element);
}

/** Tread worn along the direction of rolling. u = around the tire, v = across it. */
function treadTexture(): THREE.CanvasTexture {
  const [element, ctx] = canvas(1024, 256);
  const rng = createRng(11);
  ctx.fillStyle = "#1b1b1d";
  ctx.fillRect(0, 0, 1024, 256);
  for (let i = 0; i < 5200; i++) {
    const shade = rng() < 0.6 ? 8 + rng() * 14 : 34 + rng() * 26;
    ctx.fillStyle = `rgba(${shade},${shade},${shade * 1.02},${0.15 + rng() * 0.4})`;
    ctx.fillRect(rng() * 1024, rng() * 256, 3 + rng() * 30, 1 + rng() * 1.5);
  }
  const map = texture(element);
  map.wrapS = THREE.RepeatWrapping;
  return map;
}

/** Tire sidewall: maker's name, compound band, molded rings. Transparent around the marks. */
function sidewallCanvas(): HTMLCanvasElement {
  const size = 1024;
  const [element, ctx] = canvas(size, size);
  ctx.translate(size / 2, size / 2);
  for (const r of [0.345, 0.352, 0.488]) {
    ctx.strokeStyle = "rgba(120,120,124,0.35)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, size * r, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.strokeStyle = "#e3bd1c";
  ctx.lineWidth = size * 0.014;
  for (const start of [0.2, Math.PI + 0.2]) {
    ctx.beginPath();
    ctx.arc(0, 0, size * 0.468, start, start + Math.PI - 0.4);
    ctx.stroke();
  }
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  const arc = (text: string, center: number, font: number, step: number, color: string, radius: number) => {
    ctx.font = `900 ${size * font}px sans-serif`;
    ctx.fillStyle = color;
    [...text].forEach((letter, i) => {
      ctx.save();
      ctx.rotate(center + Math.PI / 2 + (i - (text.length - 1) / 2) * step);
      ctx.fillText(letter, 0, -size * radius);
      ctx.restore();
    });
  };
  arc("GRADIENT", -Math.PI / 2, 0.066, 0.135, WHITE, 0.405);
  arc("GRADIENT", Math.PI / 2, 0.066, 0.135, WHITE, 0.405);
  arc("SLICK 18", 0, 0.032, 0.075, "#e3bd1c", 0.4);
  arc("SLICK 18", Math.PI, 0.032, 0.075, "#e3bd1c", 0.4);
  return element;
}

/** What `source` averages to when it spins: rings of even color. */
function spunCanvas(source: HTMLCanvasElement): HTMLCanvasElement {
  const size = source.width;
  let current = source;
  // Averaging with itself, turned by half as much each time, covers 256 angles.
  for (let turn = Math.PI; turn > Math.PI / 200; turn /= 2) {
    const [element, ctx] = canvas(size, size);
    ctx.translate(size / 2, size / 2);
    ctx.globalCompositeOperation = "lighter";
    ctx.globalAlpha = 0.5;
    ctx.drawImage(current, -size / 2, -size / 2);
    ctx.rotate(turn);
    ctx.drawImage(current, -size / 2, -size / 2);
    current = element;
  }
  return current;
}

function helmetTexture(): THREE.CanvasTexture {
  const [element, ctx] = canvas(1024, 512);
  ctx.fillStyle = WHITE;
  ctx.fillRect(0, 0, 1024, 512);
  ctx.fillStyle = NAVY;
  ctx.fillRect(0, 330, 1024, 182);
  // Blades sweeping back from the visor, on both sides of the head.
  for (const [center, way] of [[256, 1], [256, -1]] as const) {
    for (const [offset, color] of [[150, RED], [215, GOLD], [240, NAVY]] as const) {
      ctx.fillStyle = color;
      ctx.beginPath();
      const at = (px: number) => center + way * px;
      for (const wrap of [0, 1024]) {
        ctx.moveTo(at(offset) + wrap, 330);
        ctx.lineTo(at(offset + (color === GOLD ? 18 : 56)) + wrap, 330);
        ctx.lineTo(at(offset + (color === GOLD ? 118 : 156)) + wrap, 60);
        ctx.lineTo(at(offset + 100) + wrap, 60);
      }
      ctx.fill();
    }
  }
  ctx.fillStyle = RED;
  ctx.fillRect(0, 0, 1024, 62);
  ctx.fillStyle = GOLD;
  ctx.fillRect(0, 62, 1024, 8);
  ctx.fillRect(0, 326, 1024, 8);
  return texture(element);
}

/** Rows of LEDs, for the rain light. */
function ledTexture(): THREE.CanvasTexture {
  const [element, ctx] = canvas(64, 96);
  ctx.fillStyle = "#200";
  ctx.fillRect(0, 0, 64, 96);
  ctx.fillStyle = "#fff";
  for (let i = 0; i < 4; i++) for (let j = 0; j < 6; j++) ctx.fillRect(i * 16 + 3, j * 16 + 3, 10, 10);
  return texture(element);
}

export interface CarMaterials {
  /** Bodywork, textured with the livery. */
  paint: THREE.MeshPhysicalMaterial;
  red: THREE.MeshPhysicalMaterial;
  white: THREE.MeshPhysicalMaterial;
  navy: THREE.MeshPhysicalMaterial;
  carbon: THREE.MeshPhysicalMaterial;
  /** Matte black: ducts, seat, padding. */
  black: THREE.MeshStandardMaterial;
  metal: THREE.MeshStandardMaterial;
  /** Exhaust, colored by heat; visible from both sides. */
  hotMetal: THREE.MeshStandardMaterial;
  rim: THREE.MeshStandardMaterial;
  gold: THREE.MeshStandardMaterial;
  rubber: THREE.MeshStandardMaterial;
  sidewall: THREE.MeshStandardMaterial;
  /** The sidewall and spokes as a blur; opacity follows the wheel speed. */
  spunSidewall: THREE.MeshStandardMaterial;
  spunSpokes: THREE.MeshStandardMaterial;
  mirror: THREE.MeshStandardMaterial;
  helmet: THREE.MeshPhysicalMaterial;
  visor: THREE.MeshPhysicalMaterial;
  screen: THREE.MeshPhysicalMaterial;
  suit: THREE.MeshStandardMaterial;
  glove: THREE.MeshStandardMaterial;
  belt: THREE.MeshStandardMaterial;
  /** Glows while braking. */
  brakeDisc: THREE.MeshStandardMaterial;
  rearLight: THREE.MeshStandardMaterial;
}

export function createCarMaterials(): CarMaterials {
  const lacquer = (parameters: THREE.MeshPhysicalMaterialParameters) =>
    new THREE.MeshPhysicalMaterial({ roughness: 0.55, specularIntensity: 0.4, clearcoat: 1, clearcoatRoughness: 0.05, ...parameters });
  const standard = (parameters: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(parameters);
  const overlay = { transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 };
  const sidewall = sidewallCanvas();
  const vertexColors = true; // baked occlusion
  const materials: CarMaterials = {
    paint: lacquer({ map: liveryTexture(), vertexColors }),
    red: lacquer({ color: RED, vertexColors }),
    white: lacquer({ color: WHITE, vertexColors }),
    navy: lacquer({ color: NAVY, vertexColors }),
    carbon: lacquer({ map: weaveTexture(), roughness: 0.5, specularIntensity: 0.5, clearcoat: 0.35, clearcoatRoughness: 0.2, vertexColors }),
    black: standard({ color: 0x060607, roughness: 0.92 }),
    metal: standard({ color: 0x73767c, roughness: 0.35, metalness: 0.85, vertexColors }),
    hotMetal: standard({ color: 0x8a6a52, roughness: 0.32, metalness: 0.95, side: THREE.DoubleSide }),
    rim: standard({ color: 0x24262a, roughness: 0.3, metalness: 0.85 }),
    gold: standard({ color: GOLD, roughness: 0.3, metalness: 0.9 }),
    rubber: standard({ map: treadTexture(), roughness: 0.86 }),
    sidewall: standard({ map: texture(sidewall), roughness: 0.75, ...overlay }),
    spunSidewall: standard({ map: texture(spunCanvas(sidewall)), roughness: 0.75, opacity: 0, ...overlay }),
    spunSpokes: standard({ color: 0x17181b, roughness: 0.4, metalness: 0.5, opacity: 0, ...overlay }),
    mirror: standard({ color: 0xffffff, roughness: 0.03, metalness: 1 }),
    helmet: lacquer({ map: helmetTexture() }),
    visor: lacquer({ color: 0x2a1c06, metalness: 0.95, roughness: 0.08 }),
    screen: lacquer({ color: 0x20252c, roughness: 0.05, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false }),
    suit: standard({ color: 0x15244f, roughness: 0.95 }),
    glove: standard({ color: 0xb9bcc2, roughness: 0.9 }),
    belt: standard({ color: 0xa30d15, roughness: 0.8 }),
    brakeDisc: standard({ color: 0x3a3a3c, roughness: 0.5, metalness: 0.6, emissive: 0xff4a08, emissiveIntensity: 0 }),
    rearLight: standard({ color: 0x3d0000, roughness: 0.3, emissive: 0xff0000, emissiveMap: ledTexture(), emissiveIntensity: 0.1 }),
  };
  projections.set(materials.paint, projectLivery);
  projections.set(materials.carbon, projectWeave);
  return materials;
}

/** Lettering stuck on the paint. */
export function decalMaterial(map: THREE.Texture): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    map,
    transparent: true,
    depthWrite: false,
    roughness: 0.3,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    side: THREE.DoubleSide,
  });
}
