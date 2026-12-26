/**
 * Mediterranean hillside, shaded per pixel: dry grass and soil where it is
 * level, pale limestone where it is steep, dark and wet at the waterline.
 *
 * Design ref: 02_design.md section 6.7.6. Installed through `ShaderChunk`
 * plus a define, for the same reason as render/roadSurface.ts.
 */

import * as THREE from "three";
import { createRockTexture } from "./cityTextures";

function installHillShader(seaLevel: number): void {
  THREE.ShaderChunk.uv_pars_vertex += /* glsl */ `
    #ifdef HILL_SURFACE
      attribute vec3 groundCover;
      varying float vTown;
      varying vec3 vHillPosition;
      varying vec3 vHillNormal;
    #endif
  `;
  THREE.ShaderChunk.uv_vertex = /* glsl */ `
    #ifdef HILL_SURFACE
      vTown = groundCover.x;
      vHillPosition = position;
      vHillNormal = normal;
      vMapUv = position.xz / 7.0;
    #else
      ${THREE.ShaderChunk.uv_vertex}
    #endif
  `;
  THREE.ShaderChunk.map_pars_fragment += /* glsl */ `
    #ifdef HILL_SURFACE
      varying float vTown; // built-up area
      varying vec3 vHillPosition;
      varying vec3 vHillNormal;
    #endif
  `;
  THREE.ShaderChunk.map_fragment = /* glsl */ `
    #ifdef HILL_SURFACE
    {
      vec3 p = vHillPosition;
      vec3 n = normalize(vHillNormal);
      // Rock is projected from the side it faces, so cliffs don't smear.
      float facing = smoothstep(0.3, 0.7, abs(n.x) / (abs(n.x) + abs(n.z) + 1e-4));
      vec4 cliff = mix(texture2D(map, p.xy / 9.0), texture2D(map, p.zy / 9.0), facing);
      vec4 cliffBroad = mix(texture2D(map, p.xy / 41.0), texture2D(map, p.zy / 41.0), facing);
      vec4 fine = texture2D(map, vMapUv);
      vec4 mid = texture2D(map, p.zx / 23.0);
      vec4 broad = texture2D(map, p.xz / 170.0);

      vec3 scrub = mix(vec3(0.075, 0.088, 0.032), vec3(0.17, 0.15, 0.078), smoothstep(0.3, 0.75, 0.5 * mid.g + 0.5 * broad.g));
      scrub = mix(scrub, vec3(0.036, 0.055, 0.02), smoothstep(0.5, 0.66, mid.b) * 0.8);
      scrub *= 0.55 + 0.9 * fine.r;
      scrub = mix(scrub, vec3(0.25, 0.23, 0.195) * (0.7 + 0.5 * fine.r), 0.55 * vTown * smoothstep(0.35, 0.6, broad.b));

      vec3 rock = mix(vec3(0.2, 0.175, 0.135), vec3(0.4, 0.37, 0.32), cliffBroad.g);
      rock *= 0.45 + 0.95 * cliff.a;
      rock = mix(rock, vec3(0.06, 0.075, 0.03), 0.75 * smoothstep(0.6, 0.78, cliffBroad.b + 0.25 * (cliff.g - 0.5))); // plants in the cracks

      float steep = smoothstep(0.2, 0.42, (1.0 - n.y) + 0.2 * (mid.r - 0.5));
      vec3 color = mix(scrub, rock, steep);
      color *= mix(0.3, 1.0, smoothstep(0.2, 1.6, p.y - ${seaLevel.toFixed(2)} + 0.8 * (mid.g - 0.5)));
      diffuseColor.rgb *= color;
    }
    #else
      ${THREE.ShaderChunk.map_fragment}
    #endif
  `;
}

let installed = false;

/** Must run before any material compiles. Geometry needs a `groundCover` attribute and must be in world space. */
export function createHillMaterial(seaLevel: number): THREE.MeshStandardMaterial {
  if (!installed) installHillShader(seaLevel);
  installed = true;
  const material = new THREE.MeshStandardMaterial({ map: createRockTexture(), roughness: 1 });
  material.defines = { ...material.defines, HILL_SURFACE: "" };
  return material;
}
