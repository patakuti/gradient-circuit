/**
 * Road material: asphalt, rubbered line, joints and repairs, painted lines.
 *
 * Design ref: 02_design.md section 6.7.4. Everything is computed per pixel
 * from the position on the road, because no texture could cover kilometers
 * of track at close-up resolution. Only grain and mottling come from a
 * (tiling) texture.
 *
 * Installed through `ShaderChunk` plus a define rather than the material's
 * `onBeforeCompile`: the shadow cascades own that hook and delete it on every
 * quality change (render/environment.ts).
 */

import * as THREE from "three";
import type { CourseKind } from "../course/catalog";
import { createAsphaltTextures } from "./textures";

/** [m] one repeat of the grain; trackMesh.ts's `uv` is in these units. */
export const ASPHALT_TILE_M = 2.5;

interface PavementStyle {
  /** Average length of road laid in one go; neighbors differ slightly in tone. */
  sectionM: number;
  sectionContrast: number;
  /** One possible repair patch per this many meters. */
  patchCellM: number;
  patchProbability: number;
  /** City street furniture: filled cracks and manhole covers. */
  street: boolean;
}

const PAVEMENT: Record<CourseKind, PavementStyle> = {
  street: { sectionM: 85, sectionContrast: 0.34, patchCellM: 27, patchProbability: 0.4, street: true },
  circuit: { sectionM: 310, sectionContrast: 0.2, patchCellM: 120, patchProbability: 0.25, street: false },
};

function installRoadShader(style: PavementStyle, trackLength: number): void {
  const chunks = {
    uvParsVertex: THREE.ShaderChunk.uv_pars_vertex,
    uvVertex: THREE.ShaderChunk.uv_vertex,
    mapParsFragment: THREE.ShaderChunk.map_pars_fragment,
    mapFragment: THREE.ShaderChunk.map_fragment,
    roughnessmapFragment: THREE.ShaderChunk.roughnessmap_fragment,
  };
  const f = (value: number): string => value.toFixed(4);

  THREE.ShaderChunk.uv_pars_vertex = /* glsl */ `
    ${chunks.uvParsVertex}
    #ifdef ROAD_SURFACE
      attribute vec2 roadPosition;
      attribute vec3 roadProfile;
      attribute vec2 roadEdgeLine;
      varying vec2 vRoadPosition;
      varying vec3 vRoadProfile;
      varying vec2 vRoadEdgeLine;
    #endif
  `;
  THREE.ShaderChunk.uv_vertex = /* glsl */ `
    ${chunks.uvVertex}
    #ifdef ROAD_SURFACE
      vRoadPosition = roadPosition;
      vRoadProfile = roadProfile;
      vRoadEdgeLine = roadEdgeLine;
    #endif
  `;
  THREE.ShaderChunk.map_pars_fragment = /* glsl */ `
    ${chunks.mapParsFragment}
    #ifdef ROAD_SURFACE
      varying vec2 vRoadPosition; // (meters left of the racing line, meters from the start)
      varying vec2 vRoadEdgeLine; // strength of the painted line at the (left, right) edge
      varying vec3 vRoadProfile;  // (left half width, right half width, rubber)

      float roadHash(float n) {
        return fract(sin(n * 12.9898 + 4.1414) * 43758.5453);
      }
      // Share of a pixel (footprint aa) covered by a stripe: thin lines fade
      // with distance instead of flickering.
      float roadStripe(float dist, float halfWidth, float aa) {
        float h = 0.5 * max(aa, 1e-4);
        return clamp((min(dist + h, halfWidth) - max(dist - h, -halfWidth)) / (2.0 * h), 0.0, 1.0);
      }
    #endif
  `;
  THREE.ShaderChunk.map_fragment = /* glsl */ `
    #ifdef ROAD_SURFACE
      float roadRoughness;
      {
        float d = vRoadPosition.x;
        float s = vRoadPosition.y;
        vec2 aa = fwidth(vRoadPosition);
        float edge = min(vRoadProfile.x - d, vRoadProfile.y + d); // [m] in from the road's edge
        float halfRoad = 0.5 * (vRoadProfile.x + vRoadProfile.y);
        float c = d - 0.5 * (vRoadProfile.x - vRoadProfile.y); // [m] left of the road's middle: what belongs to the road, not to the cars
        vec2 onRoad = vec2(c, s);

        float grain = texture2D(map, vMapUv).r;
        float blotch = texture2D(map, vRoadPosition / vec2(37.0, 53.0)).g;
        float mottle = texture2D(map, vRoadPosition.yx / vec2(9.0, 7.0)).b;
        // Stretched along the road: rubber is laid down in long streaks.
        float streak = texture2D(map, vec2(d / 2.3, s / 90.0)).b;

        // Pavement laid in sections, each with its own tone and paver joint.
        float cell = floor(s / ${f(style.sectionM)});
        float boundary = (cell + 0.2 + 0.6 * roadHash(cell)) * ${f(style.sectionM)};
        float section = cell + step(boundary, s);
        float tone = 1.0 + ${f(style.sectionContrast)} * (roadHash(section + 31.0) - 0.5);
        float jointAt = 0.7 + 1.1 * roadHash(section + 57.0);
        float joint = max(roadStripe(s - boundary, 0.03, aa.y), 0.8 * roadStripe(c - jointAt, 0.018, aa.x));

        // Rectangular repairs with a sealed border.
        float patchCell = floor(s / ${f(style.patchCellM)});
        vec4 r = vec4(roadHash(patchCell + 0.17), roadHash(patchCell + 0.39), roadHash(patchCell + 0.61), roadHash(patchCell + 0.83));
        vec2 patchHalf = vec2(0.5 + 0.9 * r.y, 0.8 + 3.5 * r.z);
        vec2 patchAt = vec2((r.w - 0.5) * 1.25 * halfRoad, (patchCell + 0.5) * ${f(style.patchCellM)});
        vec2 toPatch = abs(onRoad - patchAt) - patchHalf; // < 0 inside
        float exists = step(r.x, ${f(style.patchProbability)});
        vec2 inPatch = clamp(0.5 - toPatch / max(aa, vec2(1e-4)), 0.0, 1.0);
        float patchMask = exists * inPatch.x * inPatch.y;
        vec2 inRim = clamp(0.5 - (toPatch - 0.05) / max(aa, vec2(1e-4)), 0.0, 1.0);
        joint = max(joint, exists * inRim.x * inRim.y * (1.0 - inPatch.x * inPatch.y));
        tone *= mix(1.0, mix(0.72, 1.12, r.w), patchMask);

        vec3 color = vec3(0.072, 0.071, 0.071) * tone;
        color *= (0.45 + 1.1 * grain) * (0.8 + 0.4 * blotch) * (0.85 + 0.3 * mottle);

        // Dust and grit where nobody drives, thickest along the edges.
        float dust = (1.0 - exp(-d * d / 5.0)) * 0.3 + 0.35 * exp(-max(edge, 0.0) / 0.5);
        color = mix(color, vec3(0.15, 0.139, 0.124) * (0.6 + 0.8 * grain), dust * (0.35 + 0.9 * blotch));
        roadRoughness = 0.94;

        ${
          style.street
            ? /* glsl */ `
        // Cracks filled with tar, wandering along the road.
        float crackCell = floor(s / 41.0);
        float along = fract(s / 41.0);
        float crackAt = (roadHash(crackCell + 0.7) - 0.5) * 1.25 * halfRoad + 1.8 * (texture2D(map, vec2(s / 23.0, 0.37)).a - 0.5);
        float crack = step(roadHash(crackCell + 0.3), 0.45) * smoothstep(0.1, 0.13, along) * smoothstep(0.9, 0.87, along);
        joint = max(joint, crack * roadStripe(c - crackAt, 0.022, aa.x));

        float coverCell = floor(s / 58.0);
        vec2 cover = onRoad - vec2((roadHash(coverCell + 0.9) - 0.5) * 1.25 * halfRoad, (coverCell + 0.5) * 58.0);
        if (roadHash(coverCell + 0.4) < 0.6 && abs(cover.y) < 1.0) {
          float radius = length(cover);
          float soft = max(length(aa), 1e-3);
          float rim = clamp((0.41 - radius) / soft + 0.5, 0.0, 1.0);
          float lid = clamp((0.33 - radius) / soft + 0.5, 0.0, 1.0);
          float ribs = 0.75 + 0.25 * sin(cover.x * 90.0) * sin(cover.y * 90.0) * clamp(1.0 - soft * 30.0, 0.0, 1.0);
          color = mix(color, mix(vec3(0.04), vec3(0.11, 0.105, 0.1) * ribs, lid), rim);
          roadRoughness = mix(roadRoughness, 0.55, lid);
        }`
            : ""
        }
        color = mix(color, vec3(0.022), 0.8 * joint);
        roadRoughness = mix(roadRoughness, 0.7, joint);

        // Rubber: a band as wide as cars scatter, darkest in the two wheel paths.
        float band = exp(-d * d / 3.2);
        float wheelPath = (abs(d) - 0.88) / 0.3;
        float rubber = vRoadProfile.z * (0.5 * band + 0.42 * exp(-wheelPath * wheelPath)) * (0.45 + 1.1 * streak);
        rubber = clamp(rubber, 0.0, 0.9);

        // Paint: edge lines, the start/finish line, grid slots.
        float paint = roadStripe(edge - 0.15, 0.1, aa.x) * (c > 0.0 ? vRoadEdgeLine.x : vRoadEdgeLine.y);
        float fromLine = s > ${f(trackLength / 2)} ? s - ${f(trackLength)} : s;
        paint = max(paint, roadStripe(fromLine, 0.25, aa.y) * step(0.0, edge));
        float behind = -fromLine - 8.0; // the front row starts here
        if (behind > -1.0 && behind < 175.0) {
          float slot = floor((behind + 1.0) / 8.0);
          float depth = behind - slot * 8.0;
          float row = 0.42 * halfRoad;
          float across = c - (mod(slot, 2.0) < 0.5 ? row : -row);
          paint = max(paint, roadStripe(depth, 0.1, aa.y) * roadStripe(across, 1.25, aa.x));
          paint = max(paint, roadStripe(depth - 0.75, 0.75, aa.y) * roadStripe(abs(across) - 1.18, 0.07, aa.x));
        }
        paint *= 0.72 + 0.4 * smoothstep(0.25, 0.6, grain) * (0.6 + 0.6 * blotch);
        paint = min(paint, 1.0);
        color = mix(color, vec3(0.62, 0.62, 0.59), paint);
        roadRoughness = mix(roadRoughness, 0.6, paint);

        color = mix(color, vec3(0.014, 0.014, 0.015), rubber * (1.0 - 0.45 * paint));
        roadRoughness = mix(roadRoughness, 0.84, rubber);
        diffuseColor.rgb *= color;
      }
    #else
      ${chunks.mapFragment}
    #endif
  `;
  THREE.ShaderChunk.roughnessmap_fragment = /* glsl */ `
    ${chunks.roughnessmapFragment}
    #ifdef ROAD_SURFACE
      roughnessFactor = roadRoughness;
    #endif
  `;
}

/** Must run before any material compiles. The geometry comes from render/trackMesh.ts. */
export function createRoadMaterial(courseKind: CourseKind, trackLength: number): THREE.MeshStandardMaterial {
  installRoadShader(PAVEMENT[courseKind], trackLength);
  const { detail, normal } = createAsphaltTextures();
  const material = new THREE.MeshStandardMaterial({
    map: detail,
    normalMap: normal,
    normalScale: new THREE.Vector2(0.7, 0.7),
    vertexColors: true, // tunnel darkness (design 6.7.3)
  });
  material.defines = { ...material.defines, ROAD_SURFACE: "" };
  return material;
}
