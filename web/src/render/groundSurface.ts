/**
 * Grass, dry patches, bare soil and forest floor, shaded per pixel.
 *
 * Design ref: 02_design.md section 6.7.5. The mown verge and the open land
 * share this material and are textured by world position, so no seam shows
 * where their meshes meet. Installed through `ShaderChunk` plus a define,
 * for the same reason as render/roadSurface.ts.
 */

import * as THREE from "three";
import { createGrassTextures } from "./circuitTextures";

function installGroundShader(): void {
  THREE.ShaderChunk.uv_pars_vertex += /* glsl */ `
    #ifdef GROUND_SURFACE
      attribute vec3 groundCover;
      varying vec3 vGroundCover;
      varying vec2 vGroundPosition;
    #endif
  `;
  THREE.ShaderChunk.uv_vertex = /* glsl */ `
    #ifdef GROUND_SURFACE
      vGroundCover = groundCover;
      vGroundPosition = position.xz;
      vMapUv = position.xz / 1.9;
      vNormalMapUv = vMapUv;
    #else
      ${THREE.ShaderChunk.uv_vertex}
    #endif
  `;
  THREE.ShaderChunk.map_pars_fragment += /* glsl */ `
    #ifdef GROUND_SURFACE
      varying vec3 vGroundCover; // (0 mown .. 1 wild, forest, how easily soil shows)
      varying vec2 vGroundPosition;
    #endif
  `;
  THREE.ShaderChunk.map_fragment = /* glsl */ `
    #ifdef GROUND_SURFACE
    {
      vec2 p = vGroundPosition;
      float blades = texture2D(map, vMapUv).r;
      float tufts = texture2D(map, p.yx / 5.3).r;
      float mid = texture2D(map, p / 13.0).b;
      float patches = texture2D(map, p.yx / 71.0).g;
      float broad = texture2D(map, p / 390.0).g;
      float wild = vGroundCover.x;

      vec3 mown = mix(vec3(0.052, 0.098, 0.022), vec3(0.092, 0.135, 0.034), patches);
      vec3 rough = mix(vec3(0.045, 0.082, 0.02), vec3(0.135, 0.142, 0.05), smoothstep(0.25, 0.8, 0.5 * patches + 0.5 * broad));
      vec3 color = mix(mown, rough, wild);
      color = mix(color, vec3(0.17, 0.155, 0.075), 0.55 * smoothstep(0.62, 0.9, mid) * (0.35 + 0.65 * wild));
      color *= (0.42 + 1.05 * blades) * (0.72 + 0.5 * tufts);

      float soil = smoothstep(0.62, 0.86, vGroundCover.z + 0.75 * (mid - 0.5) + 0.35 * (tufts - 0.5));
      color = mix(color, vec3(0.135, 0.1, 0.066) * (0.65 + 0.7 * blades), 0.85 * soil);
      vec3 undergrowth = vec3(0.032, 0.048, 0.016) * (0.5 + blades);
      color = mix(color, undergrowth, 0.85 * vGroundCover.y);
      diffuseColor.rgb *= color;
    }
    #else
      ${THREE.ShaderChunk.map_fragment}
    #endif
  `;
}

let installed = false;

/** Must run before any material compiles. Geometry needs a `groundCover` attribute and must be in world space. */
export function createGroundMaterial(): THREE.MeshStandardMaterial {
  if (!installed) installGroundShader();
  installed = true;
  const { map, normalMap } = createGrassTextures();
  const material = new THREE.MeshStandardMaterial({
    map,
    normalMap,
    normalScale: new THREE.Vector2(0.8, 0.8),
    roughness: 1,
    side: THREE.DoubleSide,
  });
  material.defines = { ...material.defines, GROUND_SURFACE: "" };
  return material;
}

/** Fills `groundCover` from each vertex's texture u (sweeps count it outward). */
export function setGroundCover(
  geometry: THREE.BufferGeometry,
  coverAt: (u: number) => [number, number, number],
): THREE.BufferGeometry {
  const uv = geometry.getAttribute("uv");
  const cover = new Float32Array(uv.count * 3);
  for (let i = 0; i < uv.count; i++) cover.set(coverAt(uv.getX(i)), i * 3);
  geometry.setAttribute("groundCover", new THREE.BufferAttribute(cover, 3));
  return geometry;
}
