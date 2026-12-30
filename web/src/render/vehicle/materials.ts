/**
 * The car's materials and the patterns painted on canvases (design 6.8.3).
 * Every name on the car is made up (requirement 2.2).
 */

import * as THREE from "three";

// Side view covered by the livery texture, car-local [m].
const LIVERY_Z_MIN = -2.5;
const LIVERY_Z_MAX = 2.5;
const LIVERY_Y_MAX = 1.3;

const RED = "#b00b16";
const DEEP_RED = "#6d050d";
const WHITE = "#f1f1ee";
const GOLD = "#c9a24a";
const CARBON = "#14161a";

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

/** Paint as seen from the side; {@link projectLivery} lays it on the bodywork. */
function liveryTexture(): THREE.CanvasTexture {
  const [element, ctx] = canvas(2048, 532);
  const x = (z: number) => ((z - LIVERY_Z_MIN) / (LIVERY_Z_MAX - LIVERY_Z_MIN)) * element.width;
  const y = (h: number) => (1 - h / LIVERY_Y_MAX) * element.height;
  const fill = (color: string, points: [number, number][]) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    points.forEach(([z, h], i) => (i === 0 ? ctx.moveTo(x(z), y(h)) : ctx.lineTo(x(z), y(h))));
    ctx.fill();
  };
  const background = ctx.createLinearGradient(x(-2.2), 0, x(2.2), 0);
  background.addColorStop(0, DEEP_RED);
  background.addColorStop(0.5, RED);
  background.addColorStop(1, RED);
  ctx.fillStyle = background;
  ctx.fillRect(0, 0, element.width, element.height);
  // A sweep rising from the sidepod's inlet to the tail, with a gold edge.
  fill(GOLD, [[0.62, 0.23], [-0.5, 0.35], [-2.5, 0.83], [-2.5, 0.61], [-0.5, 0.27]]);
  fill(WHITE, [[0.5, 0.22], [-0.5, 0.325], [-2.5, 0.78], [-2.5, 0.64], [-0.5, 0.275]]);
  // Bare carbon underneath, and a white tip on the nose.
  fill(CARBON, [[2.5, 0], [-2.5, 0], [-2.5, 0.19], [0.9, 0.21], [2.5, 0.27]]);
  fill(WHITE, [[2.5, 0], [1.93, 0], [1.78, 1.3], [2.5, 1.3]]);
  fill(GOLD, [[1.93, 0], [1.88, 0], [1.73, 1.3], [1.78, 1.3]]);
  return texture(element);
}

/** Gives a geometry in car coordinates its place on the livery texture. */
export function projectLivery(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const position = geometry.getAttribute("position");
  const uv = new Float32Array(position.count * 2);
  for (let i = 0; i < position.count; i++) {
    uv[i * 2] = (position.getZ(i) - LIVERY_Z_MIN) / (LIVERY_Z_MAX - LIVERY_Z_MIN);
    uv[i * 2 + 1] = position.getY(i) / LIVERY_Y_MAX;
  }
  geometry.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  return geometry;
}

/** White lettering on a clear background. */
export function textTexture(text: string, width: number, height: number): THREE.CanvasTexture {
  const [element, ctx] = canvas(width, height);
  ctx.fillStyle = WHITE;
  ctx.font = `italic 900 ${height * 0.72}px sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, width / 2, height * 0.54, width * 0.94);
  return texture(element);
}

/** Tire sidewall: maker's name twice and a compound band, on a ring. */
function sidewallTexture(): THREE.CanvasTexture {
  const size = 512;
  const [element, ctx] = canvas(size, size);
  ctx.translate(size / 2, size / 2);
  ctx.strokeStyle = "#e8c41c";
  ctx.lineWidth = size * 0.018;
  for (const start of [0.15, Math.PI + 0.15]) {
    ctx.beginPath();
    ctx.arc(0, 0, size * 0.455, start, start + Math.PI - 0.3);
    ctx.stroke();
  }
  ctx.fillStyle = WHITE;
  ctx.font = `900 ${size * 0.082}px sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (const [text, center] of [["GRADIENT", -Math.PI / 2], ["SLICK", Math.PI / 2]] as const) {
    const step = 0.155;
    [...text].forEach((letter, i) => {
      ctx.save();
      ctx.rotate(center + Math.PI / 2 + (i - (text.length - 1) / 2) * step);
      ctx.fillText(letter, 0, -size * 0.38);
      ctx.restore();
    });
  }
  return texture(element);
}

function helmetTexture(): THREE.CanvasTexture {
  const [element, ctx] = canvas(512, 256);
  ctx.fillStyle = WHITE;
  ctx.fillRect(0, 0, 512, 256);
  ctx.fillStyle = "#1b3f9c";
  ctx.fillRect(0, 150, 512, 106);
  ctx.fillStyle = GOLD;
  ctx.fillRect(0, 140, 512, 10);
  ctx.fillStyle = RED;
  ctx.fillRect(0, 0, 512, 44);
  return texture(element);
}

export interface CarMaterials {
  /** Bodywork, textured with the livery. */
  paint: THREE.MeshPhysicalMaterial;
  red: THREE.MeshPhysicalMaterial;
  white: THREE.MeshPhysicalMaterial;
  carbon: THREE.MeshStandardMaterial;
  /** Matte black: openings, seat, gloves. */
  black: THREE.MeshStandardMaterial;
  metal: THREE.MeshStandardMaterial;
  rim: THREE.MeshStandardMaterial;
  gold: THREE.MeshStandardMaterial;
  rubber: THREE.MeshStandardMaterial;
  sidewall: THREE.MeshStandardMaterial;
  mirror: THREE.MeshStandardMaterial;
  helmet: THREE.MeshPhysicalMaterial;
  suit: THREE.MeshStandardMaterial;
  visor: THREE.MeshPhysicalMaterial;
  /** Glows while braking. */
  brakeDisc: THREE.MeshStandardMaterial;
  rearLight: THREE.MeshStandardMaterial;
}

export function createCarMaterials(): CarMaterials {
  const lacquer = (parameters: THREE.MeshPhysicalMaterialParameters) =>
    new THREE.MeshPhysicalMaterial({ roughness: 0.4, clearcoat: 1, clearcoatRoughness: 0.05, ...parameters });
  const standard = (parameters: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(parameters);
  return {
    paint: lacquer({ map: liveryTexture() }),
    red: lacquer({ color: RED }),
    white: lacquer({ color: WHITE }),
    carbon: standard({ color: 0x17191d, roughness: 0.32, metalness: 0.25 }),
    black: standard({ color: 0x050506, roughness: 0.9 }),
    metal: standard({ color: 0x5d6066, roughness: 0.35, metalness: 0.85 }),
    rim: standard({ color: 0x2b2d31, roughness: 0.28, metalness: 0.9 }),
    gold: standard({ color: GOLD, roughness: 0.3, metalness: 0.9 }),
    rubber: standard({ color: 0x151517, roughness: 0.82 }),
    sidewall: standard({ map: sidewallTexture(), transparent: true, depthWrite: false, roughness: 0.7 }),
    mirror: standard({ color: 0xdfe6ee, roughness: 0.04, metalness: 1 }),
    helmet: lacquer({ map: helmetTexture() }),
    suit: standard({ color: 0x182a63, roughness: 0.9 }),
    visor: lacquer({ color: 0x1a1406, metalness: 0.9, roughness: 0.08 }),
    brakeDisc: standard({ color: 0x3a3a3c, roughness: 0.5, metalness: 0.6, emissive: 0xff4a08, emissiveIntensity: 0 }),
    rearLight: standard({ color: 0x3d0000, roughness: 0.3, emissive: 0xff0000, emissiveIntensity: 0.1 }),
  };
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
