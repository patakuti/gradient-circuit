/**
 * Building walls: one sheet with a kind of floor in every row and eight bays
 * across, so a wall is a stack of strips cut from it.
 *
 * Design ref: 02_design.md section 6.7.6. Color, relief and gloss are painted
 * together, so windows sit back in the wall and only glass reflects the sky.
 */

import * as THREE from "three";
import { between, canvas2d, colorTexture, pick } from "./circuitTextures";

const FLOORS = ["shop", "arcade", "noble", "shutters", "attic", "loggia", "strip", "plain", "mansard", "lobby", "balcony"] as const;
export type FacadeFloor = (typeof FLOORS)[number];

export const FACADE_BAYS = 8;
const BAY = 224; // [px]
const RELIEF_SCALE = 0.5; // the relief needs less resolution than the color

/** Texture v range of one kind of floor, bottom and top. */
export function facadeRow(floor: FacadeFloor): [number, number] {
  const row = FLOORS.indexOf(floor);
  const inset = 0.003 / FLOORS.length;
  return [1 - (row + 1) / FLOORS.length + inset, 1 - row / FLOORS.length - inset];
}

interface Finish {
  /** Relief in arbitrary steps: 0 = wall face, negative = set back. */
  depth?: number;
  rough?: number;
  metal?: number;
}

const GLASS: Finish = { depth: -7, rough: 0.08, metal: 0.55 };
const GLASS_TINTS = ["#33424c", "#2b3841", "#3c4c55", "#283239"];

/** Paints the same shape into the color, relief and gloss sheets. */
class Painter {
  readonly color: CanvasRenderingContext2D;
  readonly relief: CanvasRenderingContext2D;
  readonly surface: CanvasRenderingContext2D;
  /** Top left of the bay being painted [px]. */
  x = 0;
  y = 0;

  constructor(width: number, height: number) {
    this.color = canvas2d(width, height);
    this.surface = canvas2d(width, height);
    this.relief = canvas2d(width, height);
  }

  at(x: number, y: number): void {
    this.x = x;
    this.y = y;
  }

  /** Positions are fractions of the bay, from its top left. */
  rect(x: number, y: number, w: number, h: number, color: string, { depth = 0, rough = 0.88, metal = 0 }: Finish = {}): void {
    const box = [this.x + x * BAY, this.y + y * BAY, w * BAY, h * BAY] as const;
    this.color.fillStyle = color;
    this.color.fillRect(...box);
    const level = 128 + depth * 10;
    this.relief.fillStyle = `rgb(${level}, ${level}, ${level})`;
    this.relief.fillRect(...box);
    this.surface.fillStyle = `rgb(0, ${rough * 255}, ${metal * 255})`;
    this.surface.fillRect(...box);
  }

  /** Soft dark band, for shade under ledges and in reveals (color only). */
  shade(x: number, y: number, w: number, h: number, alpha: number): void {
    const top = this.y + y * BAY;
    const gradient = this.color.createLinearGradient(0, top, 0, top + h * BAY);
    gradient.addColorStop(0, `rgba(30, 26, 24, ${alpha})`);
    gradient.addColorStop(1, "rgba(30, 26, 24, 0)");
    this.color.fillStyle = gradient;
    this.color.fillRect(this.x + x * BAY, top, w * BAY, h * BAY);
  }

  /** A framed window with panes, and now and then a curtain. */
  window(x: number, y: number, w: number, h: number, frame = "#f3f1ea", columns = 2, rows = 3): void {
    this.rect(x, y, w, h, frame, { depth: -5, rough: 0.6 });
    const bar = 0.014;
    const curtain = Math.random() < 0.35;
    const tint = pick(GLASS_TINTS);
    for (let c = 0; c < columns; c++) {
      for (let r = 0; r < rows; r++) {
        const pane = [x + bar + (c * (w - bar)) / columns, y + bar + (r * (h - bar)) / rows, (w - bar) / columns - bar, (h - bar) / rows - bar] as const;
        this.rect(...pane, tint, GLASS);
        if (curtain) this.rect(pane[0], pane[1], pane[2] * 0.72, pane[3], "#8f8c84", { ...GLASS, metal: 0.25 });
      }
    }
    this.shade(x, y, w, 0.1, 0.55);
  }

  /** Louvered leaves folded back on both sides. */
  shutters(x: number, y: number, w: number, h: number, leaf: number, color: string): void {
    for (const left of [x - leaf, x + w]) {
      this.rect(left, y, leaf - 0.008, h, color, { depth: 3, rough: 0.7 });
      for (let i = 0; i < 22; i++) {
        this.color.fillStyle = i % 2 ? "rgba(0,0,0,0.2)" : "rgba(255,255,255,0.08)";
        this.color.fillRect(this.x + (left + 0.012) * BAY, this.y + (y + 0.015 + (i / 22) * (h - 0.03)) * BAY, (leaf - 0.032) * BAY, (h / 44) * BAY);
      }
    }
  }
}

const STONE = "#e9e5db";
const TRIM = "#f7f4ec";

export function createFacadeTextures(): { map: THREE.CanvasTexture; normalMap: THREE.CanvasTexture; surfaceMap: THREE.CanvasTexture } {
  const [width, height] = [BAY * FACADE_BAYS, BAY * FLOORS.length];
  const p = new Painter(width, height);
  FLOORS.forEach((floor, row) => {
    p.at(0, row * BAY);
    p.rect(0, 0, FACADE_BAYS, 1, STONE);
    // Stains running down from the ledge above.
    for (let i = 0; i < 90; i++) {
      p.color.fillStyle = `rgba(${pick(["96,84,68", "70,66,60", "255,252,240"])}, ${between(0.02, 0.07)})`;
      p.color.fillRect(between(0, width), row * BAY, between(3, 26), between(30, BAY));
    }
    for (let bay = 0; bay < FACADE_BAYS; bay++) {
      p.at(bay * BAY, row * BAY);
      paintBay[floor](p, bay);
    }
  });
  const surfaceMap = new THREE.CanvasTexture(p.surface.canvas);
  const normalMap = new THREE.CanvasTexture(reliefToNormals(p.relief));
  for (const texture of [surfaceMap, normalMap]) {
    texture.wrapS = THREE.RepeatWrapping;
    texture.anisotropy = 8;
  }
  const map = colorTexture(p.color);
  map.wrapS = THREE.RepeatWrapping;
  return { map, normalMap, surfaceMap };
}

const SHOP_COLORS = ["#24443a", "#5a1f24", "#1f2d4a", "#2a2623", "#8a6a3a", "#e7e2d5", "#3c5a66"];
const SHOP_LIGHTS = ["#c9a767", "#d8c08c", "#a98a5a", "#bfae93"];

const paintBay: Record<FacadeFloor, (p: Painter, bay: number) => void> = {
  // Shop window under a fascia.
  shop: (p, bay) => {
    const color = SHOP_COLORS[Math.floor(bay / 2) % SHOP_COLORS.length];
    p.rect(0, 0.02, 1, 0.05, TRIM, { depth: 5 });
    p.rect(0.06, 0.12, 0.88, 0.88, color, { depth: 1, rough: 0.5 });
    p.rect(0.1, 0.145, 0.8, 0.075, color === "#e7e2d5" ? "#2a2623" : "#d9cba6", { depth: 2, rough: 0.5 });
    const door = bay % 2 === 1;
    p.rect(0.1, 0.27, 0.8, door ? 0.73 : 0.58, "#1c1e20", GLASS);
    // Things on display, lit from above.
    p.color.fillStyle = pick(SHOP_LIGHTS);
    p.color.globalAlpha = 0.5;
    p.color.fillRect((bay + 0.12) * BAY, BAY * (FLOORS.indexOf("shop") + 0.29), 0.76 * BAY, 0.3 * BAY);
    p.color.globalAlpha = 1;
    for (let i = 0; i < 7; i++) {
      const h = between(0.1, 0.3);
      p.color.fillStyle = pick(["#40352c", "#7c3b33", "#d9d3c4", "#33485a", "#8f7a4f"]);
      p.color.fillRect((bay + between(0.13, 0.78)) * BAY, BAY * (FLOORS.indexOf("shop") + 0.84 - h), between(0.03, 0.1) * BAY, h * BAY);
    }
    for (const x of door ? [0.1, 0.49, 0.885] : [0.1, 0.36, 0.63, 0.885]) p.rect(x, 0.27, 0.016, door ? 0.73 : 0.58, color, { depth: -2, rough: 0.5 });
    p.shade(0.1, 0.27, 0.8, 0.14, 0.6);
    p.rect(0, 0.1, 0.045, 0.9, TRIM, { depth: 4 });
  },
  // Rusticated stone with arched openings.
  arcade: (p) => {
    for (let i = 0; i < 7; i++) p.rect(0, i / 7, 1, 0.011, "#b9b2a2", { depth: -4 });
    p.rect(0, 0, 1, 0.055, TRIM, { depth: 6 });
    const { color, relief, surface } = p;
    const cx = 0.5;
    p.rect(cx - 0.27, 0.42, 0.54, 0.58, "#23272a", GLASS);
    const [px, py] = [p.x + cx * BAY, p.y + 0.42 * BAY];
    for (const [ctx, style] of [[color, "#23272a"], [relief, "rgb(58, 58, 58)"], [surface, "rgb(0, 26, 130)"]] as const) {
      ctx.fillStyle = style;
      ctx.beginPath();
      ctx.arc(px, py, 0.27 * BAY, Math.PI, 0);
      ctx.fill();
    }
    color.strokeStyle = TRIM;
    color.lineWidth = 9;
    color.beginPath();
    color.arc(px, py, 0.29 * BAY, Math.PI, 0);
    color.stroke();
    p.rect(cx - 0.27, 0.41, 0.54, 0.02, "#d9d2c0", { depth: -3 });
    p.rect(cx - 0.01, 0.16, 0.02, 0.84, "#d9d2c0", { depth: -3 });
    p.rect(cx - 0.04, 0.09, 0.08, 0.12, TRIM, { depth: 7 }); // keystone
  },
  // Tall windows under pediments: the first floor of a grand building.
  noble: (p, bay) => {
    p.rect(0, 0.965, 1, 0.035, TRIM, { depth: 5 });
    p.rect(0, 0, 0.05, 1, TRIM, { depth: 3 }); // pilaster
    p.rect(0.25, 0.17, 0.5, 0.83, TRIM, { depth: 3 });
    p.window(0.3, 0.22, 0.4, 0.78, "#f3f1ea", 2, 4);
    p.rect(0.21, 0.12, 0.58, 0.045, TRIM, { depth: 7 });
    if (bay % 2) p.rect(0.3, 0.075, 0.4, 0.045, TRIM, { depth: 5 });
    p.shade(0.21, 0.165, 0.58, 0.05, 0.35);
  },
  shutters: (p) => {
    p.rect(0, 0.97, 1, 0.03, TRIM, { depth: 3 });
    p.rect(0.31, 0.14, 0.38, 0.8, TRIM, { depth: 2 });
    p.window(0.34, 0.17, 0.32, 0.75, "#f3f1ea", 2, 4);
    p.shutters(0.34, 0.17, 0.32, 0.75, 0.165, pick(["#5f7f78", "#6d8a80", "#8a9a9c", "#587272"]));
    p.rect(0.29, 0.925, 0.42, 0.025, TRIM, { depth: 6 });
  },
  attic: (p) => {
    p.rect(0, 0, 1, 0.05, TRIM, { depth: 5 });
    p.window(0.34, 0.3, 0.32, 0.45, "#f3f1ea", 2, 2);
    p.shutters(0.34, 0.3, 0.32, 0.45, 0.165, pick(["#5f7f78", "#8a9a9c"]));
    p.rect(0.31, 0.755, 0.38, 0.03, TRIM, { depth: 5 });
    if (Math.random() < 0.6) p.rect(0.08, 0.12, 0.84, 0.09, "#dcd3bd", { depth: 2 }); // frieze
  },
  // Sliding glass behind a deep balcony (render/buildings.ts adds the slab).
  loggia: (p, bay) => {
    p.rect(0, 0, 1, 1, "#d8d4ca", { depth: -3 });
    p.rect(0.05, 0.13, 0.9, 0.87, "#c9cccb", { depth: -4, rough: 0.4 });
    for (let i = 0; i < 3; i++) p.rect(0.07 + i * 0.29, 0.15, 0.27, 0.85, pick(GLASS_TINTS), GLASS);
    if (Math.random() < 0.4) p.rect(0.07 + 0.29 * Math.floor(between(0, 3)), 0.15, 0.27, 0.85, "#cfc8b8", { depth: -5, rough: 0.8 });
    if (bay % 2 === 0) p.rect(0, 0, 0.045, 1, "#efece4", { depth: 2 });
    p.shade(0, 0, 1, 0.42, 0.62);
  },
  // The same with its balcony painted on, for buildings too far away to have a real one.
  balcony: (p, bay) => {
    p.rect(0, 0.08, 1, 0.92, "#c9cccb", { depth: -4, rough: 0.4 });
    for (let i = 0; i < 3; i++) p.rect(0.03 + i * 0.32, 0.12, 0.29, 0.88, pick(GLASS_TINTS), GLASS);
    if (Math.random() < 0.3) p.rect(0.03 + 0.32 * Math.floor(between(0, 3)), 0.12, 0.29, 0.88, "#cfc8b8", { depth: -5, rough: 0.8 });
    p.shade(0, 0.08, 1, 0.4, 0.6);
    if (bay % 2 === 0) p.rect(0, 0, 0.05, 1, "#f4f1ea", { depth: 4 });
    p.rect(0, 0, 1, 0.09, "#f6f4ee", { depth: 5 });
    p.rect(0, 0.6, 1, 0.4, "#f1eee6", { depth: 5 });
    p.shade(0, 0.97, 1, 0.03, 0.4);
  },
  // Ribbon windows between white bands.
  strip: (p) => {
    p.rect(0, 0, 1, 0.24, "#f2f0ea", { depth: 3 });
    p.rect(0, 0.72, 1, 0.28, "#f2f0ea", { depth: 3 });
    p.rect(0, 0.24, 1, 0.48, "#a9aeae", { depth: -3, rough: 0.4 });
    for (let i = 0; i < 3; i++) p.rect(0.01 + i * 0.333, 0.26, 0.31, 0.44, pick(GLASS_TINTS), GLASS);
    p.shade(0, 0.24, 1, 0.12, 0.5);
  },
  plain: (p, bay) => {
    if (bay % 4 === 1) p.window(0.4, 0.34, 0.2, 0.3, "#e4e1d8", 1, 2);
    if (bay % 4 === 3) p.rect(0.48, 0, 0.025, 1, "#cfc9bb", { depth: 5 }); // downpipe
  },
  // Slate or zinc slope with a dormer.
  mansard: (p) => {
    p.rect(0, 0, 1, 1, "#6d767c", { rough: 0.5 });
    for (let i = 0; i < 12; i++) p.rect(0, i / 12, 1, 0.008, "#565e64", { depth: -2, rough: 0.5 });
    for (let i = 0; i < 70; i++) {
      p.color.fillStyle = `rgba(${pick(["40,46,52", "140,150,156"])}, 0.14)`;
      p.color.fillRect(p.x + between(0, 0.94) * BAY, p.y + (Math.floor(between(0, 12)) / 12) * BAY, 0.055 * BAY, 0.083 * BAY);
    }
    p.rect(0.28, 0.18, 0.44, 0.74, TRIM, { depth: 6 });
    p.rect(0.24, 0.12, 0.52, 0.07, TRIM, { depth: 8 });
    p.window(0.34, 0.26, 0.32, 0.64, "#f3f1ea", 2, 3);
  },
  // Glazed entrance hall between plain piers.
  lobby: (p, bay) => {
    p.rect(0, 0, 1, 0.14, "#f2f0ea", { depth: 4 });
    p.rect(0.08, 0.14, 0.92, 0.86, "#8f9494", { depth: -2, rough: 0.4 });
    for (let i = 0; i < 2; i++) p.rect(0.1 + i * 0.455, 0.16, 0.43, 0.84, pick(GLASS_TINTS), GLASS);
    if (bay % 4 === 2) p.rect(0.12, 0.4, 0.86, 0.6, "#5d4a38", { depth: -2, rough: 0.6 });
    p.shade(0.08, 0.14, 0.92, 0.3, 0.6);
  },
};

function reliefToNormals(relief: CanvasRenderingContext2D): HTMLCanvasElement {
  const { canvas } = relief;
  const [w, h] = [canvas.width * RELIEF_SCALE, canvas.height * RELIEF_SCALE];
  const small = canvas2d(w, h);
  small.drawImage(canvas, 0, 0, w, h);
  const source = small.getImageData(0, 0, w, h).data;
  const heights = new Float32Array(w * h);
  for (let i = 0; i < heights.length; i++) heights[i] = source[i * 4] / 26;
  const image = small.createImageData(w, h);
  const at = (x: number, y: number): number => heights[Math.max(0, Math.min(h - 1, y)) * w + ((x + w) % w)];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = at(x - 1, y) - at(x + 1, y);
      const dy = at(x, y + 1) - at(x, y - 1); // canvas rows run downward, the map's green points up
      const length = Math.hypot(dx, dy, 1);
      image.data.set([127.5 * (1 + dx / length), 127.5 * (1 + dy / length), 127.5 * (1 + 1 / length), 255], (y * w + x) * 4);
    }
  }
  small.putImageData(image, 0, 0);
  return small.canvas;
}
