/**
 * Procedurally generated road textures (Canvas-based, no external assets).
 *
 * Design ref: 02_design.md section 6.7.
 */

import * as THREE from "three";

const TEXTURE_SIZE = 512;
const LINE_WIDTH_FRACTION = 0.035; // white line width as a fraction of road width

/**
 * Asphalt texture with white edge lines. u (texture x) spans the road
 * width [0,1]; v (texture y) spans one longitudinal tile (design: 10 m
 * per tile, set via repeat on the returned texture's `.repeat`).
 */
export function createAsphaltTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = TEXTURE_SIZE;
  canvas.height = TEXTURE_SIZE;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas context unavailable");

  // Base asphalt: dark grey with subtle per-pixel noise for texture.
  ctx.fillStyle = "#4a4a4b";
  ctx.fillRect(0, 0, TEXTURE_SIZE, TEXTURE_SIZE);

  const imageData = ctx.getImageData(0, 0, TEXTURE_SIZE, TEXTURE_SIZE);
  const data = imageData.data;
  for (let i = 0; i < data.length; i += 4) {
    const noise = (Math.random() - 0.5) * 18;
    data[i] = clampByte(data[i] + noise);
    data[i + 1] = clampByte(data[i + 1] + noise);
    data[i + 2] = clampByte(data[i + 2] + noise);
  }
  ctx.putImageData(imageData, 0, 0);

  // White edge lines.
  const lineWidthPx = TEXTURE_SIZE * LINE_WIDTH_FRACTION;
  ctx.fillStyle = "#e8e8e0";
  ctx.fillRect(0, 0, lineWidthPx, TEXTURE_SIZE);
  ctx.fillRect(TEXTURE_SIZE - lineWidthPx, 0, lineWidthPx, TEXTURE_SIZE);

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function clampByte(v: number): number {
  return Math.max(0, Math.min(255, v));
}

/**
 * Race-number decal for the car's nose sides (design 6.8.1) -- a plain
 * white disc with a dark numeral, not any real team's number-plate style.
 */
export function createNumberDecalTexture(digits: string): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = TEXTURE_SIZE;
  canvas.height = TEXTURE_SIZE;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas context unavailable");

  ctx.clearRect(0, 0, TEXTURE_SIZE, TEXTURE_SIZE);
  ctx.fillStyle = "#f2f2f2";
  ctx.beginPath();
  ctx.arc(TEXTURE_SIZE / 2, TEXTURE_SIZE / 2, TEXTURE_SIZE * 0.46, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#1a1a1a";
  ctx.font = `bold ${TEXTURE_SIZE * 0.55}px sans-serif`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(digits, TEXTURE_SIZE / 2, TEXTURE_SIZE * 0.54);

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

// Packed for three.js's roughnessMap (green) / metalnessMap (blue).
const WALL_SURFACE = "rgb(0, 225, 0)";
const GLASS_SURFACE = "rgb(0, 30, 150)";
const CURTAIN_SURFACE = "rgb(0, 90, 0)";

/**
 * Window-grid building facade, used by render/cityScenery.ts for Monaco's
 * skyline (design 6.12). `surfaceMap` holds roughness (G) and metalness (B)
 * for the same grid: window panes are smooth and reflect the sky, walls are
 * matte (design 6.7.3).
 */
export function createWindowTextures(): { map: THREE.CanvasTexture; surfaceMap: THREE.CanvasTexture } {
  const canvas = document.createElement("canvas");
  canvas.width = TEXTURE_SIZE;
  canvas.height = TEXTURE_SIZE;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas context unavailable");

  const surfaceCanvas = document.createElement("canvas");
  surfaceCanvas.width = TEXTURE_SIZE;
  surfaceCanvas.height = TEXTURE_SIZE;
  const surfaceCtx = surfaceCanvas.getContext("2d");
  if (!surfaceCtx) throw new Error("2D canvas context unavailable");
  surfaceCtx.fillStyle = WALL_SURFACE;
  surfaceCtx.fillRect(0, 0, TEXTURE_SIZE, TEXTURE_SIZE);

  // Background (design 6.12.1, P18 follow-up): was a medium blue-grey
  // (#4a4a52) that, multiplied against `material.color` (MeshStandardMaterial
  // combines `color` and `map` by multiplying them), neutralized whatever
  // palette color a building was given -- the first palette attempt still
  // rendered as a muddy grey-brown regardless of the actual color chosen,
  // since this background plus the mostly-dark window cells below covered
  // nearly the whole facade. Lightened further (from an intermediate
  // #cfc6b0 stone tone to this near-white) for the second, paler
  // white/beige-only palette (cityScenery.ts's BUILDING_PALETTE) -- the
  // in-between stone tone still muddied the near-white wall colors when
  // multiplied.
  ctx.fillStyle = "#efe8da";
  ctx.fillRect(0, 0, TEXTURE_SIZE, TEXTURE_SIZE);

  const cols = 8;
  const rows = 12;
  const cellW = TEXTURE_SIZE / cols;
  const cellH = TEXTURE_SIZE / rows;
  const marginW = cellW * 0.18;
  const marginH = cellH * 0.18;
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      // Unlit window color softened from near-black (#26262c) to a dark
      // warm brown, for the same reason as the background above -- windows
      // cover most of the facade area, so a near-black fill dominated the
      // final look regardless of the wall color.
      const curtained = Math.random() < 0.35;
      const pane = [c * cellW + marginW, r * cellH + marginH, cellW - marginW * 2, cellH - marginH * 2] as const;
      ctx.fillStyle = curtained ? "#f7e9b8" : "#4a4038";
      ctx.fillRect(...pane);
      surfaceCtx.fillStyle = curtained ? CURTAIN_SURFACE : GLASS_SURFACE;
      surfaceCtx.fillRect(...pane);
    }
  }

  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const surfaceMap = new THREE.CanvasTexture(surfaceCanvas);
  for (const texture of [map, surfaceMap]) {
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.anisotropy = 8;
  }
  return { map, surfaceMap };
}

/**
 * Tileable wave normal map for the harbor (design 6.7.3): a sum of sine
 * waves whose wave numbers are whole cycles per tile, so it repeats without
 * a seam.
 */
export function createWaterNormalTexture(): THREE.DataTexture {
  const size = 256;
  const waves: { kx: number; ky: number; amplitude: number; phase: number }[] = [];
  for (let i = 0; i < 28; i++) {
    const cycles = 2 + Math.random() * 16;
    const direction = (Math.random() - 0.5) * 2.4;
    waves.push({
      kx: Math.round(cycles * Math.cos(direction)),
      ky: Math.round(cycles * Math.sin(direction)),
      amplitude: 1 / cycles,
      phase: Math.random() * Math.PI * 2,
    });
  }
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let dx = 0;
      let dy = 0;
      for (const w of waves) {
        const slope = w.amplitude * Math.cos(2 * Math.PI * ((w.kx * x + w.ky * y) / size) + w.phase);
        dx += w.kx * slope;
        dy += w.ky * slope;
      }
      const scale = 0.18;
      const length = Math.hypot(dx * scale, dy * scale, 1);
      const i = (y * size + x) * 4;
      data[i] = 127.5 * (1 - (dx * scale) / length);
      data[i + 1] = 127.5 * (1 - (dy * scale) / length);
      data[i + 2] = 127.5 * (1 + 1 / length);
      data[i + 3] = 255;
    }
  }
  const texture = new THREE.DataTexture(data, size, size);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

/** Soft dark ellipse laid under the car (design 6.7.3). */
export function createContactShadowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas context unavailable");
  const gradient = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  gradient.addColorStop(0, "rgba(0,0,0,1)");
  gradient.addColorStop(0.55, "rgba(0,0,0,0.8)");
  gradient.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(canvas);
}

/**
 * Alternating red/white curb stripe, used by render/circuitScenery.ts for
 * Suzuka (design 6.12). Tiles along the strip's length via `.repeat.y`
 * (set by the caller, same convention as the asphalt texture's `v = s/10`).
 */
export function createCurbTexture(): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = TEXTURE_SIZE;
  canvas.height = TEXTURE_SIZE;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas context unavailable");

  ctx.fillStyle = "#c81e2c";
  ctx.fillRect(0, 0, TEXTURE_SIZE, TEXTURE_SIZE);
  ctx.fillStyle = "#e8e8e0";
  ctx.fillRect(0, 0, TEXTURE_SIZE, TEXTURE_SIZE / 2);

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}
