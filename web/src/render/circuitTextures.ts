/**
 * Procedurally generated textures for a permanent circuit's surroundings
 * (no external assets).
 *
 * Design ref: 02_design.md section 6.7.5.
 */

import * as THREE from "three";
import { bumps, createDataTexture, normalized, tileableNoise } from "./textures";

export function canvas2d(width: number, height: number): CanvasRenderingContext2D {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas context unavailable");
  return ctx;
}

export function colorTexture(ctx: CanvasRenderingContext2D, repeat = false): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(ctx.canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  if (repeat) texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

export const between = (lo: number, hi: number): number => lo + Math.random() * (hi - lo);
export const pick = <T>(items: readonly T[]): T => items[Math.floor(Math.random() * items.length)];

/** For render/groundSurface.ts: R = blades, G = broad patches, B = medium noise. */
export function createGrassTextures(): { map: THREE.DataTexture; normalMap: THREE.DataTexture } {
  const size = 512;
  const blades = new Float32Array(size * size);
  // Short overlapping strokes; brighter ones lie on top.
  for (let i = 0; i < 26000; i++) {
    const shade = i / 26000;
    const angle = between(0, Math.PI * 2);
    const [dx, dy] = [Math.cos(angle), Math.sin(angle)];
    const length = between(5, 15);
    let x = between(0, size), y = between(0, size);
    for (let t = 0; t < length; t++) {
      blades[(Math.floor(y + size) % size) * size + (Math.floor(x + size) % size)] = shade * (0.6 + (0.4 * t) / length);
      x += dx;
      y += dy;
    }
  }
  const channels = [blades, normalized(tileableNoise(size, 4, 5)), normalized(tileableNoise(size, 6, 5))];
  const data = new Uint8Array(size * size * 4).fill(255);
  channels.forEach((channel, c) => channel.forEach((v, i) => (data[i * 4 + c] = v * 255)));
  return { map: createDataTexture(data, size), normalMap: createDataTexture(bumps(blades), size) };
}

/** Weathered cast concrete with formwork joints; one tile is 6 m. */
export function createConcreteTexture(): THREE.CanvasTexture {
  const size = 512;
  const ctx = canvas2d(size, size);
  const image = ctx.createImageData(size, size);
  const broad = normalized(tileableNoise(size, 3, 5));
  for (let i = 0; i < size * size; i++) {
    const v = 150 + 34 * (broad[i] - 0.5) + between(-7, 7);
    image.data.set([v, v * 0.985, v * 0.95, 255], i * 4);
  }
  ctx.putImageData(image, 0, 0);
  ctx.fillStyle = "rgba(40, 38, 34, 0.4)";
  for (let i = 0; i < 4; i++) {
    ctx.fillRect(0, i * 128, size, 2);
    ctx.fillRect(i * 256, 0, 2, size);
  }
  for (let i = 0; i < 40; i++) {
    ctx.fillStyle = `rgba(35, 34, 30, ${between(0.03, 0.12)})`;
    ctx.fillRect(0, between(0, size), between(60, 400), between(2, 12)); // rain streaks: u runs up the wall
  }
  return colorTexture(ctx, true);
}

/** One W-shaped guardrail beam: u across it, v along. */
export function createGuardrailTextures(): { map: THREE.CanvasTexture; normalMap: THREE.DataTexture } {
  const width = 64, height = 512;
  const ctx = canvas2d(width, height);
  ctx.fillStyle = "#b9bdbf";
  ctx.fillRect(0, 0, width, height);
  for (let i = 0; i < 160; i++) {
    ctx.fillStyle = `rgba(${pick(["60,58,54", "235,238,240", "110,92,70"])}, ${between(0.04, 0.16)})`;
    ctx.fillRect(between(0, width), between(-60, height), between(1, 5), between(20, 160));
  }
  ctx.fillStyle = "rgba(40, 40, 42, 0.75)";
  ctx.fillRect(0, 0, width, 3); // beam overlap
  for (const u of [12, 32, 52]) ctx.fillRect(u - 2, 8, 4, 5); // bolts
  for (const u of [0, 30, 60]) {
    ctx.fillStyle = "rgba(30, 30, 32, 0.28)"; // grime in the folds
    ctx.fillRect(u, 0, 5, height);
  }
  const data = new Uint8Array(64 * 64 * 4);
  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 64; x++) {
      const slope = 1.1 * Math.sin(((x + 0.5) / 64) * Math.PI * 4);
      const length = Math.hypot(slope, 1);
      data.set([127.5 * (1 - slope / length), 127.5, 127.5 * (1 + 1 / length), 255], (y * 64 + x) * 4);
    }
  }
  return { map: colorTexture(ctx, true), normalMap: createDataTexture(data, 64) };
}

/**
 * Stacked tires. The left half (u < 0.5) is the face seen from the track, the
 * right half the top. v covers eight stacks, two of them painted.
 */
export function createTireWallTextures(): { map: THREE.CanvasTexture; normalMap: THREE.DataTexture } {
  const size = 1024;
  const stack = size / 8;
  const layers = 5;
  const height = new Float32Array(size * size);
  const ctx = canvas2d(size, size);
  const image = ctx.createImageData(size, size);
  const tileU = size / 2;
  for (let y = 0; y < size; y++) {
    const column = Math.floor(y / stack);
    const across = ((y % stack) / stack) * 2 - 1; // -1..1 over one stack
    const paint = column === 2 ? [205, 40, 40] : column === 6 ? [226, 226, 220] : [40, 40, 42];
    for (let x = 0; x < size; x++) {
      let shade: number;
      if (x < tileU) {
        const layer = ((x / tileU) * layers) % 1;
        const bulge = Math.sqrt(Math.max(0, 1 - Math.abs(layer * 2 - 1) ** 3));
        const round = Math.sqrt(Math.max(0, 1 - across * across));
        height[y * size + x] = 26 * bulge * (0.4 + 0.6 * round) + 40 * round;
        shade = 0.25 + 0.75 * Math.min(1, bulge * 1.3) * Math.min(1, round * 1.6);
      } else {
        const radius = Math.hypot(((x - tileU) / tileU) * 2 - 1, across);
        const rubber = radius < 0.95 && radius > 0.45;
        shade = rubber ? 0.75 + 0.3 * Math.sin((radius - 0.45) * 30) : 0.12;
        height[y * size + x] = rubber ? 12 : 0;
      }
      const grime = between(0.86, 1.08);
      image.data.set([paint[0] * shade * grime, paint[1] * shade * grime, paint[2] * shade * grime, 255], (y * size + x) * 4);
    }
  }
  ctx.putImageData(image, 0, 0);
  return { map: colorTexture(ctx, true), normalMap: createDataTexture(bumps(height, size), size) };
}

/** Chain-link mesh on a transparent ground; one tile is 0.5 m. */
export function createFenceTexture(): THREE.DataTexture {
  const size = 256;
  const ctx = canvas2d(size, size);
  ctx.strokeStyle = "rgb(128, 134, 136)";
  ctx.lineWidth = 2.6;
  const cell = size / 8;
  for (let i = -8; i <= 16; i++) {
    ctx.beginPath();
    ctx.moveTo(i * cell, 0);
    ctx.lineTo(i * cell + size, size);
    ctx.moveTo(i * cell, size);
    ctx.lineTo(i * cell + size, 0);
    ctx.stroke();
  }
  // Fill the holes' color too (alpha stays 0), so the mesh doesn't darken as it shrinks.
  const image = ctx.getImageData(0, 0, size, size);
  for (let i = 0; i < image.data.length; i += 4) image.data.set([128, 134, 136], i);
  const texture = createDataTexture(new Uint8Array(image.data.buffer), size);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export const BRAND_COUNT = 12;
const BRAND_COLUMNS = 2;
const BRAND_ROWS = 6;

/** Made-up sponsors, all racing puns: nothing here is meant to be a real company. */
const BRANDS: { text: string; small?: string; back: string; ink: string; accent: string; italic?: boolean }[] = [
  { text: "GRADIENT CIRCUIT", back: "#10203f", ink: "#ffffff", accent: "#ff5a36", italic: true },
  { text: "LATE APEX", small: "COFFEE", back: "#f3ead7", ink: "#4a2413", accent: "#b8602c" },
  { text: "SLIPSTREAM", small: "FAN HEATERS", back: "#0f8f9c", ink: "#ffffff", accent: "#bdf3f0", italic: true },
  { text: "BOX BOX", small: "REMOVALS", back: "#ffd21f", ink: "#161616", accent: "#d43a1c" },
  { text: "UNDERCUT", small: "BARBERS", back: "#ffffff", ink: "#1b2a6b", accent: "#d9232e" },
  { text: "OVERSTEER", small: "DRIVING SCHOOL", back: "#d9232e", ink: "#ffffff", accent: "#ffd9a8", italic: true },
  { text: "PURPLE SECTOR", back: "#53208c", ink: "#ffffff", accent: "#e39bff", italic: true },
  { text: "GRAVEL & SONS", small: "LANDSCAPING", back: "#3d4a2f", ink: "#f1ecd8", accent: "#c7a35b" },
  { text: "桜餅レーシング", back: "#f7c9d6", ink: "#7a1f3d", accent: "#3f7a3f" },
  { text: "MARBLES", small: "TYRE RECYCLING", back: "#1a1a1a", ink: "#f0f0f0", accent: "#7ac142" },
  { text: "下り坂急便", small: "DOWNHILL EXPRESS", back: "#0b6b3a", ink: "#ffffff", accent: "#ffe14d" },
  { text: "TWO STOP", small: "NOODLES", back: "#ff7a1a", ink: "#ffffff", accent: "#5b1200" },
];

/** Texture rectangle (u0, v0, u1, v1) of one sponsor's 4:1 board. */
export function brandUv(index: number): [number, number, number, number] {
  const column = index % BRAND_COLUMNS;
  const row = Math.floor(index / BRAND_COLUMNS) % BRAND_ROWS;
  return [column / BRAND_COLUMNS, 1 - (row + 1) / BRAND_ROWS, (column + 1) / BRAND_COLUMNS, 1 - row / BRAND_ROWS];
}

export function createBrandTexture(): THREE.CanvasTexture {
  const [w, h] = [1024, 256];
  const ctx = canvas2d(w * BRAND_COLUMNS, h * BRAND_ROWS);
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  BRANDS.forEach((brand, i) => {
    ctx.save();
    ctx.translate((i % BRAND_COLUMNS) * w, Math.floor(i / BRAND_COLUMNS) * h);
    ctx.beginPath();
    ctx.rect(0, 0, w, h);
    ctx.clip();
    ctx.fillStyle = brand.back;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = brand.accent;
    if (brand.italic) {
      ctx.beginPath();
      ctx.moveTo(0, h);
      ctx.lineTo(0, 0);
      ctx.lineTo(70, 0);
      ctx.lineTo(20, h);
      ctx.fill();
    } else ctx.fillRect(0, h - 22, w, 22);
    ctx.fillStyle = brand.ink;
    const fit = (text: string, size: number, y: number): void => {
      ctx.font = `${brand.italic ? "italic " : ""}900 ${size}px "Helvetica Neue", Arial, sans-serif`;
      const wide = ctx.measureText(text).width;
      if (wide > w * 0.86) ctx.font = ctx.font.replace(/\d+px/, `${Math.floor((size * w * 0.86) / wide)}px`);
      ctx.fillText(text, w / 2 + (brand.italic ? 20 : 0), y);
    };
    if (brand.small) {
      fit(brand.text, 150, h * 0.4);
      ctx.fillStyle = brand.italic ? brand.accent : brand.ink;
      fit(brand.small, 58, h * 0.77);
    } else fit(brand.text, 150, h * 0.5);
    ctx.restore();
  });
  return colorTexture(ctx);
}

/** Braking boards 150 / 100 / 50, side by side. */
export function createMarkerTexture(labels: string[]): THREE.CanvasTexture {
  const size = 256;
  const ctx = canvas2d(size * labels.length, size);
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  labels.forEach((label, i) => {
    ctx.fillStyle = "#f4f4f0";
    ctx.fillRect(i * size, 0, size, size);
    ctx.fillStyle = "#c9202c";
    ctx.fillRect(i * size, 0, size, 26);
    ctx.fillRect(i * size, size - 26, size, 26);
    ctx.fillStyle = "#141414";
    ctx.font = "900 130px Arial, sans-serif";
    ctx.fillText(label, (i + 0.5) * size, size * 0.53, size * 0.92);
  });
  return colorTexture(ctx);
}

export const CROWD_ROWS = 4;
/** [m] width of one crowd tile. */
export const CROWD_TILE_M = 16;

/** Four different rows of seated spectators, transparent between the heads. */
export function createCrowdTexture(): THREE.DataTexture {
  const seats = 32, seat = 64, rowHeight = 128;
  const size = seats * seat;
  const ctx = canvas2d(size, rowHeight * CROWD_ROWS);
  const shirts = ["#d8262f", "#e8e6e0", "#f2f2ee", "#20242c", "#1f4fa8", "#ff7f1e", "#e9c928", "#0f8f83", "#3a3f4a", "#8c9099", "#f0a9bd", "#2c6b3c", "#c9c2b2"];
  const hats = ["#d8262f", "#f4f4f0", "#1b2030", "#ff7f1e", "#1f4fa8", "#d9d2c0"];
  const hair = ["#17130f", "#241a13", "#2f2620", "#3c2e24"];
  const skin = ["#e8bf9c", "#dcae88", "#f0cbab", "#c98f68"];
  for (let row = 0; row < CROWD_ROWS; row++) {
    const bottom = (row + 1) * rowHeight;
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, row * rowHeight, size, rowHeight);
    ctx.clip();
    for (let i = 0; i < seats; i++) {
      const cx = (i + 0.5) * seat + between(-6, 6);
      ctx.fillStyle = "#2a5ca8"; // seat back
      ctx.fillRect(i * seat + 5, bottom - 50, seat - 10, 50);
      if (Math.random() < 0.12) continue;
      const top = bottom - between(92, 112);
      const shirt = pick(shirts);
      ctx.fillStyle = shirt;
      ctx.beginPath();
      ctx.ellipse(cx, bottom, between(22, 28), bottom - top - 26, 0, Math.PI, 0);
      ctx.fill();
      ctx.fillStyle = "rgba(0,0,0,0.18)";
      ctx.fillRect(cx - 28, bottom - 14, 56, 14);
      const face = pick(skin);
      if (Math.random() < 0.12) {
        ctx.strokeStyle = face; // arm up, some with a flag
        ctx.lineWidth = 8;
        const reach = cx + pick([-1, 1]) * between(20, 26);
        ctx.beginPath();
        ctx.moveTo(cx + Math.sign(reach - cx) * 16, top + 40);
        ctx.lineTo(reach, top - 4);
        ctx.stroke();
        ctx.fillStyle = pick(shirts);
        if (Math.random() < 0.6) ctx.fillRect(reach - 14, top - 14, 28, 18);
      }
      ctx.fillStyle = face;
      ctx.beginPath();
      ctx.ellipse(cx, top + 16, 10.5, 13, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = Math.random() < 0.45 ? pick(hats) : pick(hair);
      ctx.beginPath();
      ctx.ellipse(cx, top + 11, 12.5, 11, 0, Math.PI, 0);
      ctx.fill();
      ctx.fillRect(cx - 12.5, top + 9, 25, 4);
    }
    ctx.restore();
  }
  return cutoutTexture(ctx, "#4c4f57");
}

/** Keeps `edge` color under transparent pixels, so shrunken edges don't turn black. */
function cutoutTexture(ctx: CanvasRenderingContext2D, edge: string | ((x: number, y: number) => string)): THREE.DataTexture {
  const { width, height } = ctx.canvas;
  const image = ctx.getImageData(0, 0, width, height);
  const color = new THREE.Color();
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      if (image.data[i + 3] > 40) continue;
      color.setStyle(typeof edge === "string" ? edge : edge(x, y), THREE.LinearSRGBColorSpace); // keep the raw sRGB numbers
      image.data.set([color.r * 255, color.g * 255, color.b * 255], i);
    }
  }
  // DataTexture counts rows from the bottom.
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) {
    data.set(image.data.subarray(y * width * 4, (y + 1) * width * 4), (height - 1 - y) * width * 4);
  }
  const texture = createDataTexture(data, width, height);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

const LEAF_CELLS = ["broad", "young", "conifer", "blossom", "grass", "bark", "palm", "needles", "flowers"] as const;
export type LeafCell = (typeof LEAF_CELLS)[number];
const LEAF_COLUMNS = 3;
const LEAF_ROWS = 3;

/** Texture rectangle (u0, v0, u1, v1) of one kind of foliage. */
export function leafUv(cell: LeafCell): [number, number, number, number] {
  const index = LEAF_CELLS.indexOf(cell);
  const [column, row] = [index % LEAF_COLUMNS, Math.floor(index / LEAF_COLUMNS)];
  const inset = 0.004;
  return [
    column / LEAF_COLUMNS + inset,
    1 - (row + 1) / LEAF_ROWS + inset,
    (column + 1) / LEAF_COLUMNS - inset,
    1 - row / LEAF_ROWS - inset,
  ];
}

/** Sprays of leaves, conifer twigs, blossom, long grass, bark, a palm frond, pine needles and a flowering bush. */
export function createLeafTexture(): THREE.DataTexture {
  const cell = 340;
  const ctx = canvas2d(cell * LEAF_COLUMNS, cell * LEAF_ROWS);
  const average: Record<LeafCell, string> = {
    broad: "#42592a", young: "#6d8a36", conifer: "#33492a", blossom: "#eac3cf", grass: "#5f7434", bark: "#6a5a49",
    palm: "#4f6632", needles: "#3a5230", flowers: "#4a5f33",
  };
  const shades: Record<LeafCell, string[]> = {
    broad: ["#33481f", "#3f5828", "#4c6730", "#5a753a", "#2b3d1b"],
    young: ["#5c7a2c", "#6f8f38", "#84a347", "#4f6a27", "#96b158"],
    conifer: ["#26391f", "#304827", "#3b5530", "#486339"],
    blossom: ["#f3d3dc", "#eebfcd", "#f8e4ea", "#e3a9bb", "#f5dbe3"],
    grass: ["#56702a", "#6b8236", "#8d9250", "#47602a"],
    bark: [],
    palm: ["#4a6230", "#5b743a", "#6b8544", "#3d5328"],
    needles: ["#2c4224", "#38512c", "#456236", "#547240"],
    flowers: ["#38502a", "#456032", "#52703a"],
  };
  const inCell = (name: LeafCell, draw: () => void): void => {
    const index = LEAF_CELLS.indexOf(name);
    ctx.save();
    ctx.translate((index % LEAF_COLUMNS) * cell, Math.floor(index / LEAF_COLUMNS) * cell);
    ctx.beginPath();
    ctx.rect(0, 0, cell, cell);
    ctx.clip();
    draw();
    ctx.restore();
  };
  const leaf = (x: number, y: number, length: number, width: number, angle: number, color: string): void => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(x, y, length / 2, width / 2, angle, 0, Math.PI * 2);
    ctx.fill();
  };
  const mid = cell / 2;
  for (const name of ["broad", "young", "blossom"] as const) {
    inCell(name, () => {
      for (let i = 0; i < 9; i++) {
        const angle = (i / 9) * Math.PI * 2 + between(-0.3, 0.3);
        ctx.strokeStyle = name === "blossom" ? "#5b4038" : "#4d4028";
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(mid, mid);
        ctx.lineTo(mid + Math.cos(angle) * mid * 0.8, mid + Math.sin(angle) * mid * 0.8);
        ctx.stroke();
      }
      const count = name === "blossom" ? 520 : 430;
      for (let i = 0; i < count; i++) {
        const angle = between(0, Math.PI * 2);
        const reach = 0.72 + 0.26 * Math.sin(angle * 5 + name.length); // ragged outline
        const radius = Math.sqrt(Math.random()) * mid * reach * 0.94;
        const size = name === "blossom" ? between(11, 19) : between(17, 30);
        const [x, y] = [mid + Math.cos(angle) * radius, mid + Math.sin(angle) * radius];
        const shade = shades[name][Math.min(4, Math.floor(Math.random() * 5))];
        leaf(x, y, size, size * (name === "blossom" ? 0.85 : 0.5), between(0, Math.PI), shade);
      }
    });
  }
  inCell("conifer", () => {
    // A drooping branch from the left edge, fringed with needles.
    for (let i = 0; i < 2600; i++) {
      const t = Math.sqrt(Math.random());
      const spread = (1 - t) * 0.42 + 0.06;
      const x = 6 + t * (cell - 26);
      const y = mid + between(-1, 1) * spread * cell * (0.7 + 0.3 * Math.sin(t * 26));
      leaf(x, y, between(16, 30), 4.5, (y > mid ? 0.7 : -0.7) + between(-0.4, 0.4), pick(shades.conifer));
    }
  });
  inCell("palm", () => {
    // One frond, stem from left to right, leaflets sweeping toward the tip.
    ctx.strokeStyle = "#7a7a45";
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(0, mid);
    ctx.lineTo(cell * 0.97, mid);
    ctx.stroke();
    for (let i = 0; i < 74; i++) {
      const t = (i + 0.5) / 74;
      const reach = mid * 0.96 * Math.min(1, 0.35 + 2.4 * t) * Math.sqrt(1 - t * 0.93);
      for (const way of [-1, 1]) {
        const x = 8 + t * (cell - 24);
        ctx.strokeStyle = pick(shades.palm);
        ctx.lineWidth = between(4, 6.5);
        ctx.beginPath();
        ctx.moveTo(x, mid);
        ctx.quadraticCurveTo(x + reach * 0.25, mid + way * reach * 0.6, x + reach * 0.62, mid + way * reach * between(0.85, 1));
        ctx.stroke();
      }
    }
  });
  inCell("needles", () => {
    // Dense tufts of long needles.
    for (let i = 0; i < 70; i++) {
      const angle = between(0, Math.PI * 2);
      const radius = Math.sqrt(Math.random()) * mid * 0.74;
      const [x, y] = [mid + Math.cos(angle) * radius, mid + Math.sin(angle) * radius];
      for (let k = 0; k < 26; k++) {
        const a = between(0, Math.PI * 2);
        const length = between(18, 38);
        ctx.strokeStyle = pick(shades.needles);
        ctx.lineWidth = 2.6;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + Math.cos(a) * length, y + Math.sin(a) * length);
        ctx.stroke();
      }
    }
  });
  inCell("flowers", () => {
    for (let i = 0; i < 620; i++) {
      const angle = between(0, Math.PI * 2);
      const radius = Math.sqrt(Math.random()) * mid * (0.8 + 0.14 * Math.sin(angle * 6));
      const [x, y] = [mid + Math.cos(angle) * radius, mid + Math.sin(angle) * radius];
      if (i % 5 < 3) leaf(x, y, between(16, 26), between(6, 9), between(0, Math.PI), pick(shades.flowers));
      else leaf(x, y, between(9, 15), between(8, 13), between(0, Math.PI), pick(["#d5418c", "#e266a4", "#c22f7b", "#ee93bf"]));
    }
  });
  inCell("grass", () => {
    for (let i = 0; i < 95; i++) {
      const x = between(cell * 0.16, cell * 0.84);
      const lean = between(-0.28, 0.28) * cell;
      const tall = between(0.35, 0.95) * cell;
      ctx.fillStyle = pick(shades.grass);
      ctx.beginPath();
      ctx.moveTo(x - 4, cell);
      ctx.quadraticCurveTo(x + lean * 0.2, cell - tall * 0.6, x + lean, cell - tall);
      ctx.quadraticCurveTo(x + lean * 0.2 + 5, cell - tall * 0.5, x + 4, cell);
      ctx.fill();
    }
  });
  inCell("bark", () => {
    ctx.fillStyle = average.bark;
    ctx.fillRect(0, 0, cell, cell);
    for (let i = 0; i < 260; i++) {
      ctx.fillStyle = `rgba(${pick(["30,24,18", "140,125,105"])}, ${between(0.1, 0.35)})`;
      ctx.fillRect(between(0, cell), between(-60, cell), between(2, 6), between(20, 140));
    }
  });
  return cutoutTexture(ctx, (x, y) => average[LEAF_CELLS[Math.floor(y / cell) * LEAF_COLUMNS + Math.floor(x / cell)]]);
}

/** Pit building: garages (lower half) and glazed suites (upper half); one tile is 24 m along v. */
export function createPitFacadeTextures(): { map: THREE.CanvasTexture; surfaceMap: THREE.CanvasTexture } {
  const [w, h] = [512, 2048]; // u runs up the wall, v along it
  const map = canvas2d(w, h);
  const surface = canvas2d(w, h);
  const paint = (x: number, y: number, dx: number, dy: number, color: string, rough: number, metal = 0): void => {
    map.fillStyle = color;
    map.fillRect(x, y, dx, dy);
    surface.fillStyle = `rgb(0, ${rough}, ${metal})`;
    surface.fillRect(x, y, dx, dy);
  };
  paint(0, 0, w, h, "#e4e5e6", 200);
  const bay = h / 4;
  for (let i = 0; i < 4; i++) {
    const y = i * bay;
    // Garage: lit from inside, walls narrowing toward the back, shutter box above.
    paint(0, y + 26, 196, bay - 52, "#2c2f33", 235);
    paint(0, y + 60, 150, bay - 120, "#6f7478", 220);
    paint(0, y + 120, 120, bay - 240, "#8f959a", 220);
    paint(140, y + 60, 10, bay - 120, "#fbfaf2", 120);
    for (const at of [66, 372]) paint(0, y + at, 52, between(56, 74), pick(["#9c3a32", "#3a4046", "#3a5f8c", "#b9bbb8"]), 150); // tool cabinets
    paint(0, y + 158, 9, 196, "#17181a", 200); // a car in its bay, seen from the front
    for (const at of [158, 318]) paint(0, y + at, 40, 36, "#121314", 220);
    paint(12, y + 214, 34, 84, "#a7342c", 90);
    paint(46, y + 240, 14, 32, "#d9dadb", 90);
    paint(196, y + 26, 22, bay - 52, "#b9bcc0", 120);
    // Suites: glass between slim frames.
    for (let k = 0; k < 6; k++) paint(268, y + 6 + (k * bay) / 6, 206, bay / 6 - 10, pick(["#3a4a55", "#42525d", "#35444e", "#50606a"]), 26, 150);
  }
  paint(238, 0, 10, h, "#c4262e", 160);
  const surfaceMap = new THREE.CanvasTexture(surface.canvas);
  surfaceMap.wrapS = surfaceMap.wrapT = THREE.RepeatWrapping;
  return { map: colorTexture(map, true), surfaceMap };
}
