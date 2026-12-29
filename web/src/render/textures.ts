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

/** Red and white pairs per tile of createCurbTexture(). */
export const CURB_PAIRS = 4;

/**
 * Paint on a curb: rough stone showing through
 * where cars rub it off, tire marks along it, dirt in both edges. u runs from
 * the road outward, v along the curb, each pair white first. `redShare` = how
 * much of it is red.
 */
export function createCurbTexture(redShare: number): THREE.CanvasTexture {
  const width = 256;
  const height = 2048;
  const { canvas, ctx } = newCanvas(width, height);
  const pair = height / CURB_PAIRS;
  for (let i = 0; i < CURB_PAIRS; i++) {
    const v = 214 + Math.random() * 14;
    ctx.fillStyle = `rgb(${v}, ${v * 0.99}, ${v * 0.955})`;
    ctx.fillRect(0, i * pair, width, pair);
    ctx.fillStyle = `rgb(${178 + Math.random() * 16}, ${32 + Math.random() * 10}, ${40 + Math.random() * 8})`;
    ctx.fillRect(0, i * pair, width, pair * redShare);
  }

  // Marks of single tires, running along the curb at a slight angle.
  for (let i = 0; i < 60; i++) {
    ctx.strokeStyle = `rgba(24, 23, 23, ${0.05 + Math.random() * 0.14})`;
    ctx.lineWidth = 2 + Math.random() * 16;
    const x = Math.random() ** 1.5 * width;
    const y = Math.random() * height;
    const length = 150 + Math.random() * 700;
    const drift = (Math.random() - 0.5) * 60;
    for (const wrapped of [y, y - height]) {
      ctx.beginPath();
      ctx.moveTo(x, wrapped);
      ctx.quadraticCurveTo(x + drift, wrapped + length / 2, x + drift * 0.6, wrapped + length);
      ctx.stroke();
    }
  }

  const size = 256;
  const blotches = normalized(tileableNoise(size, 4, 4));
  const grain = normalized(tileableNoise(size, 48, 2));
  const image = ctx.getImageData(0, 0, width, height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const n = (y % size) * size + x;
      const u = x / width;
      // Worn through to the grey underneath, mostly where wheels run.
      const bare = THREE.MathUtils.smoothstep(blotches[n] * 0.6 + grain[n] * 0.55 - 0.2 * u, 0.66, 0.86) * 0.5;
      const dirt = 0.55 * Math.exp(-u / 0.035) + 0.4 * Math.exp(-(1 - u) / 0.05);
      const shade = (0.84 + 0.22 * grain[n]) * (1 - dirt);
      const at = (y * width + x) * 4;
      for (let c = 0; c < 3; c++) image.data[at + c] = (image.data[at + c] * (1 - bare) + 112 * bare) * shade;
    }
  }
  ctx.putImageData(image, 0, 0);
  return stripTexture(canvas);
}

/** Fine asphalt beside curbs, light grey to be tinted by the material. */
export function createCurbGroundTexture(): THREE.CanvasTexture {
  const size = 256;
  const { canvas, ctx } = newCanvas(size, size);
  const blotches = normalized(tileableNoise(size, 3, 4));
  const image = ctx.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    const v = 255 * (0.72 + 0.18 * blotches[i]) * (0.82 + 0.3 * Math.random());
    image.data.set([v, v, v, 255], i * 4);
  }
  ctx.putImageData(image, 0, 0);
  const texture = stripTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  return texture;
}

/** Asphalt painted over, light grey to be tinted by the material: brush marks and tires' streaks along v. */
export function createPaintedGroundTexture(): THREE.CanvasTexture {
  const size = 512;
  const { canvas, ctx } = newCanvas(size, size);
  ctx.fillStyle = "#dedede";
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 26; i++) {
    ctx.strokeStyle = `rgba(16, 20, 18, ${0.05 + Math.random() * 0.2})`;
    ctx.lineWidth = 4 + Math.random() * 18;
    const x = Math.random() * size, y = Math.random() * size;
    const length = 120 + Math.random() * 330;
    const drift = (Math.random() - 0.5) * 90;
    for (const [dx, dy] of [[0, 0], [-size, 0], [size, 0], [0, -size]]) {
      ctx.beginPath();
      ctx.moveTo(x + dx, y + dy);
      ctx.quadraticCurveTo(x + dx + drift * 0.3, y + dy + length / 2, x + dx + drift, y + dy + length);
      ctx.stroke();
    }
  }
  const blotches = normalized(tileableNoise(size, 4, 4));
  const image = ctx.getImageData(0, 0, size, size);
  for (let i = 0; i < size * size; i++) {
    const shade = (0.8 + 0.24 * blotches[i]) * (0.86 + 0.2 * Math.random());
    for (let c = 0; c < 3; c++) image.data[i * 4 + c] *= shade;
  }
  ctx.putImageData(image, 0, 0);
  const texture = stripTexture(canvas);
  texture.wrapS = THREE.RepeatWrapping;
  return texture;
}

/** Loose stones, raked smooth. */
export function createGravelTextures(): { map: THREE.CanvasTexture; normalMap: THREE.DataTexture } {
  const size = 512;
  const { canvas, ctx } = newCanvas(size, size);
  const height = new Float32Array(size * size);
  const tint = new Float32Array(size * size);
  // Later stones lie on top.
  for (let i = 0; i < 15000; i++) {
    const cx = Math.random() * size, cy = Math.random() * size;
    const radius = 1.6 + 3.4 * Math.random() ** 2;
    const base = (i / 15000) * 0.5;
    const shade = 0.62 + 0.38 * Math.random();
    const reach = Math.ceil(radius);
    for (let dy = -reach; dy <= reach; dy++) {
      for (let dx = -reach; dx <= reach; dx++) {
        const away = (dx * dx + dy * dy) / (radius * radius);
        if (away >= 1) continue;
        const at = ((Math.floor(cy) + dy + size) % size) * size + ((Math.floor(cx) + dx + size) % size);
        height[at] = base + 0.5 * Math.sqrt(1 - away);
        tint[at] = shade;
      }
    }
  }
  const image = ctx.createImageData(size, size);
  for (let i = 0; i < size * size; i++) {
    const v = 255 * tint[i] * (0.4 + 0.62 * height[i]);
    image.data.set([v, v * 0.985, v * 0.955, 255], i * 4);
  }
  ctx.putImageData(image, 0, 0);
  const map = stripTexture(canvas);
  map.wrapS = THREE.RepeatWrapping;
  return { map, normalMap: createDataTexture(bumps(height, size), size) };
}

/** Chipped, scraped paint on a sausage curb. u across, v along. */
export function createHumpTexture(color: string): THREE.CanvasTexture {
  const size = 256;
  const { canvas, ctx } = newCanvas(size, size);
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, size, size);
  for (let i = 0; i < 46; i++) {
    ctx.fillStyle = `rgba(26, 24, 22, ${0.06 + Math.random() * 0.2})`;
    ctx.fillRect(Math.random() * size * 0.7, Math.random() * size, 1 + Math.random() * 5, 10 + Math.random() * 70);
  }
  const noise = normalized(tileableNoise(size, 6, 4));
  const image = ctx.getImageData(0, 0, size, size);
  for (let i = 0; i < size * size; i++) {
    const u = (i % size) / size;
    const dirt = 0.5 * Math.exp(-u / 0.05) + 0.5 * Math.exp(-(1 - u) / 0.05);
    const shade = (0.8 + 0.28 * noise[i]) * (1 - dirt);
    for (let c = 0; c < 3; c++) image.data[i * 4 + c] *= shade;
  }
  ctx.putImageData(image, 0, 0);
  return stripTexture(canvas);
}

function newCanvas(width: number, height: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas context unavailable");
  return { canvas, ctx };
}

/** Repeats along v only. */
function stripTexture(canvas: HTMLCanvasElement): THREE.CanvasTexture {
  const texture = new THREE.CanvasTexture(canvas);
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
