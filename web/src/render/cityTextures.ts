/**
 * Procedurally generated textures for a street course's surroundings (no
 * external assets). Building walls have their own file,
 * render/facadeTextures.ts.
 *
 * Design ref: 02_design.md section 6.7.6.
 */

import * as THREE from "three";
import { between, canvas2d, colorTexture, pick } from "./circuitTextures";
import { bumps, createDataTexture, normalized, tileableNoise } from "./textures";

/** For render/hillSurface.ts: R, G, B = noise from fine to broad, A = layered, cracked rock. */
export function createRockTexture(): THREE.DataTexture {
  const size = 512;
  const fine = normalized(tileableNoise(size, 64, 3));
  const medium = normalized(tileableNoise(size, 6, 6));
  const broad = normalized(tileableNoise(size, 4, 5));
  const warp = normalized(tileableNoise(size, 3, 4));
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      // Beds of rock, tilted and warped; the thin dark lines between them are cracks.
      const layer = (y / size) * 9 + (x / size) * 2 + warp[i] * 3.2;
      const bed = Math.abs((layer % 1) - 0.5) * 2;
      const joint = Math.abs((((x / size) * 7 + warp[i] * 2.4 + Math.floor(layer) * 0.37) % 1) - 0.5) * 2;
      const cracks = THREE.MathUtils.smoothstep(1 - bed, 0.02, 0.2) * (0.55 + 0.45 * THREE.MathUtils.smoothstep(1 - joint, 0.02, 0.12));
      const rock = (0.35 + 0.65 * medium[i]) * (0.35 + 0.65 * cracks) * (0.8 + 0.35 * fine[i]);
      data.set([255 * fine[i], 255 * medium[i], 255 * broad[i], Math.min(255, 255 * rock)], i * 4);
    }
  }
  return createDataTexture(data, size);
}

/** Pale stone slabs in running courses; one tile is 4 m. */
export function createPavingTexture(): THREE.CanvasTexture {
  const size = 512;
  const ctx = canvas2d(size, size);
  const noise = normalized(tileableNoise(size, 5, 5));
  const rows = 8;
  const height = size / rows;
  ctx.fillStyle = "#7d786d";
  ctx.fillRect(0, 0, size, size);
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < 4; column++) {
      const v = between(150, 172);
      ctx.fillStyle = `rgb(${v}, ${v * 0.965}, ${v * 0.9})`;
      const x = column * 128 + (row % 2) * 64;
      for (const wrapped of [x, x - size]) ctx.fillRect(wrapped + 1, row * height + 1, 126, height - 2);
    }
  }
  const image = ctx.getImageData(0, 0, size, size);
  for (let i = 0; i < size * size; i++) {
    const shade = 0.78 + 0.32 * noise[i] + between(-0.04, 0.04);
    for (let c = 0; c < 3; c++) image.data[i * 4 + c] *= shade;
  }
  ctx.putImageData(image, 0, 0);
  return colorTexture(ctx, true);
}

/** Coursed limestone blocks; one tile is 5 m. u runs up the wall, v along it. */
export function createStoneWallTextures(): { map: THREE.CanvasTexture; normalMap: THREE.DataTexture } {
  const size = 1024;
  const ctx = canvas2d(size, size);
  const height = new Float32Array(size * size);
  const noise = normalized(tileableNoise(size, 6, 6));
  const stains = normalized(tileableNoise(size, 3, 4));
  const image = ctx.createImageData(size, size);
  const courses = 12;
  const courseWidth = size / courses;
  const joints = Array.from({ length: courses }, () => {
    const cuts = [between(0, 60)];
    while (cuts[cuts.length - 1] < size - 90) cuts.push(cuts[cuts.length - 1] + between(75, 190));
    return cuts;
  });
  const tones = joints.map((cuts) => [...cuts, 0].map(() => between(0.78, 1.08)));
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const course = Math.floor(x / courseWidth);
      const cuts = joints[course];
      let block = cuts.findIndex((cut) => cut > y);
      if (block < 0) block = 0; // the last block continues at the start of the tile
      const before = block === 0 ? cuts[cuts.length - 1] - (y >= cuts[cuts.length - 1] ? 0 : size) : cuts[block - 1];
      const after = cuts[block] + (y >= cuts[cuts.length - 1] ? size : 0);
      const edge = Math.min(x % courseWidth, courseWidth - (x % courseWidth), y - before, after - y);
      const face = THREE.MathUtils.smoothstep(edge, 1, 7);
      const v = 178 * tones[course][block] * (0.72 + 0.42 * noise[i]) * (0.5 + 0.5 * face) * (0.75 + 0.35 * stains[i]);
      image.data.set([v, v * 0.93, v * 0.8, 255], i * 4);
      height[i] = 5 * face + 7 * noise[i];
    }
  }
  ctx.putImageData(image, 0, 0);
  return { map: colorTexture(ctx, true), normalMap: createDataTexture(bumps(height, size), size) };
}

/** Plastic barrier blocks strapped together, grey with a red one now and then; one tile is 12 m (eight blocks) along v. */
export function createSoftBarrierTexture(): THREE.CanvasTexture {
  const [w, h] = [256, 2048];
  const blocks = ["#7d8286", "#767b7f", "#83888b", "#787d81", "#7f8487", "#b3262e", "#7a7f83", "#81868a"];
  const ctx = canvas2d(w, h);
  const block = h / blocks.length;
  for (let i = 0; i < blocks.length; i++) {
    ctx.fillStyle = blocks[i];
    ctx.fillRect(0, i * block, w, block);
    ctx.fillStyle = "rgba(0, 0, 0, 0.55)";
    ctx.fillRect(0, i * block, w, 5);
    ctx.fillStyle = "rgba(0, 0, 0, 0.16)"; // molded ribs
    for (let y = 40; y < block - 20; y += 44) ctx.fillRect(22, i * block + y, w - 44, 9);
  }
  ctx.fillStyle = "#22262b"; // conveyor-belt facing holding the blocks together
  ctx.fillRect(w * 0.36, 0, w * 0.2, h);
  for (let i = 0; i < 140; i++) {
    ctx.fillStyle = `rgba(${pick(["20,20,22", "90,84,76"])}, ${between(0.04, 0.2)})`;
    ctx.fillRect(between(0, w), between(-80, h), between(2, 9), between(40, 260));
  }
  return colorTexture(ctx, true);
}

/** Wrought-iron balusters on a transparent ground; one tile is 1 m wide and the full height. */
export function createRailingTexture(): THREE.CanvasTexture {
  const size = 256;
  const ctx = canvas2d(size, size);
  ctx.fillStyle = "rgba(46, 48, 50, 0.02)";
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = ctx.strokeStyle = "#2e3032";
  ctx.fillRect(0, 0, size, 20);
  ctx.fillRect(0, size - 26, size, 12);
  ctx.lineWidth = 7;
  for (let i = 0; i < 8; i++) {
    const x = (i + 0.5) * 32;
    ctx.fillRect(x - 4, 0, 8, size - 16);
    if (i % 2) continue;
    ctx.beginPath();
    ctx.arc(x + 16, 118, 15, 0, Math.PI * 2);
    ctx.stroke();
  }
  return colorTexture(ctx, true);
}
