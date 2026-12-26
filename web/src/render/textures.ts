/**
 * Procedurally generated road textures (Canvas-based, no external assets).
 *
 * Design ref: 02_design.md section 6.7.
 */

import * as THREE from "three";

const TEXTURE_SIZE = 512;

/** Smooth noise in [0, 1] that repeats every `size` pixels; `cells` = coarsest features per tile. */
export function tileableNoise(size: number, cells: number, octaves: number): Float32Array {
  const out = new Float32Array(size * size);
  let total = 0;
  for (let octave = 0; octave < octaves; octave++) {
    const n = cells << octave;
    const amplitude = 0.5 ** octave;
    total += amplitude;
    const lattice = Float32Array.from({ length: n * n }, () => Math.random());
    for (let y = 0; y < size; y++) {
      const gy = (y / size) * n;
      const y0 = Math.floor(gy), y1 = (y0 + 1) % n;
      const ty = gy - y0, sy = ty * ty * (3 - 2 * ty);
      for (let x = 0; x < size; x++) {
        const gx = (x / size) * n;
        const x0 = Math.floor(gx), x1 = (x0 + 1) % n;
        const tx = gx - x0, sx = tx * tx * (3 - 2 * tx);
        const top = lattice[y0 * n + x0] * (1 - sx) + lattice[y0 * n + x1] * sx;
        const bottom = lattice[y1 * n + x0] * (1 - sx) + lattice[y1 * n + x1] * sx;
        out[y * size + x] += amplitude * (top * (1 - sy) + bottom * sy);
      }
    }
  }
  return out.map((v) => v / total);
}

/** Stretches values to the full [0, 1] range. */
export function normalized(values: Float32Array): Float32Array {
  let lo = Infinity, hi = -Infinity;
  for (const v of values) {
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  return values.map((v) => (v - lo) / (hi - lo));
}

export function createDataTexture(data: Uint8Array, width: number, height = width): THREE.DataTexture {
  const texture = new THREE.DataTexture(data, width, height);
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 8;
  texture.needsUpdate = true;
  return texture;
}

/**
 * For the road shader (design 6.7.4). `detail` holds noise, not a color: R =
 * stone grain, G = broad mottling, B = medium noise, A = medium noise again,
 * but unrelated to B. `normal` has the bumps of the same stones.
 */
export function createAsphaltTextures(): { detail: THREE.DataTexture; normal: THREE.DataTexture } {
  const stones = normalized(tileableNoise(TEXTURE_SIZE, 128, 2));
  const channels = [
    stones,
    normalized(tileableNoise(TEXTURE_SIZE, 4, 5)),
    normalized(tileableNoise(TEXTURE_SIZE, 8, 5)),
    normalized(tileableNoise(TEXTURE_SIZE, 8, 3)),
  ];
  const data = new Uint8Array(TEXTURE_SIZE * TEXTURE_SIZE * 4);
  channels.forEach((channel, c) => channel.forEach((v, i) => (data[i * 4 + c] = v * 255)));
  return { detail: createDataTexture(data, TEXTURE_SIZE), normal: createDataTexture(bumps(stones), TEXTURE_SIZE) };
}

/** Tangent-space normals (as colors) of a tileable height map. */
export function bumps(height: Float32Array, size = TEXTURE_SIZE): Uint8Array {
  const at = (x: number, y: number): number => height[((y + size) % size) * size + ((x + size) % size)];
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = at(x - 1, y) - at(x + 1, y);
      const dy = at(x, y - 1) - at(x, y + 1);
      const length = Math.hypot(dx, dy, 1);
      data.set([127.5 * (1 + dx / length), 127.5 * (1 + dy / length), 127.5 * (1 + 1 / length), 255], (y * size + x) * 4);
    }
  }
  return data;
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
 * Red/white curb blocks with wear, used by render/curb.ts. u runs from the
 * road outward, v along the curb: four red and four white blocks per tile.
 */
export function createCurbTexture(): THREE.CanvasTexture {
  const width = 128;
  const height = 2048;
  const blocks = 8;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas context unavailable");

  const blockHeight = height / blocks;
  for (let i = 0; i < blocks; i++) {
    ctx.fillStyle = i % 2 === 0 ? "#dcdbd2" : "#b8202b";
    ctx.fillRect(0, i * blockHeight, width, blockHeight);
    ctx.fillStyle = "rgba(20, 18, 16, 0.55)"; // joint between blocks
    ctx.fillRect(0, i * blockHeight - 2, width, 4);
  }
  // Tires cross mostly the road-side half: dark streaks along the curb.
  for (let i = 0; i < 90; i++) {
    const x = Math.random() ** 1.7 * width;
    const length = 80 + Math.random() * 700;
    ctx.fillStyle = `rgba(18, 17, 17, ${0.05 + Math.random() * 0.13})`;
    ctx.fillRect(x, Math.random() * (height + length) - length, 2 + Math.random() * 9, length);
  }
  const image = ctx.getImageData(0, 0, width, height);
  for (let i = 0; i < image.data.length; i += 4) {
    const shade = 0.88 + Math.random() * 0.18;
    for (let c = 0; c < 3; c++) image.data[i + c] = Math.min(255, image.data[i + c] * shade);
  }
  ctx.putImageData(image, 0, 0);

  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** Streaky rubber left by one tire (white; alpha = coverage). u across, v along. */
export function createTireMarkTexture(): THREE.DataTexture {
  const size = 128;
  const noise = normalized(tileableNoise(size, 4, 4));
  const ribs = Float32Array.from({ length: size }, () => 0.65 + 0.35 * Math.random());
  const data = new Uint8Array(size * size * 4).fill(255);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const across = Math.abs((x + 0.5) / size - 0.5) * 2; // 0 center .. 1 edge
      const edge = 1 - THREE.MathUtils.smoothstep(across, 0.8, 1);
      const shoulder = 0.7 + 0.3 * THREE.MathUtils.smoothstep(across, 0.3, 0.8); // a locked tire presses on its shoulders
      data[(y * size + x) * 4 + 3] = 255 * edge * shoulder * ribs[x] * (0.55 + 0.45 * noise[y * size + x]);
    }
  }
  const texture = createDataTexture(data, size);
  texture.wrapS = THREE.ClampToEdgeWrapping;
  return texture;
}

/** One puff of smoke: R = lighter and darker billows, A = soft irregular disc. */
export function createSmokeTexture(): THREE.DataTexture {
  const size = 128;
  const noise = normalized(tileableNoise(size, 4, 4));
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const n = noise[y * size + x];
      const radius = Math.hypot((x + 0.5) / size - 0.5, (y + 0.5) / size - 0.5) * 2;
      const alpha = (1 - THREE.MathUtils.smoothstep(radius, 0.1, 1)) * (0.35 + 0.65 * n);
      data.set([255 * n, 255 * n, 255 * n, 255 * alpha], (y * size + x) * 4);
    }
  }
  return createDataTexture(data, size);
}
