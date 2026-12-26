/**
 * Scene environment: sky, sun with shadows, image-based light, fog, ground
 * plane.
 *
 * Design ref: 02_design.md sections 6.7 / 6.7.3.
 */

import * as THREE from "three";
import { CSM } from "three/addons/csm/CSM.js";
import type { Track } from "../sim/track";
import { bakeSky, installSkyFog, sunDirection, type AtmosphereParams } from "./atmosphere";
import type { QualityPreset } from "./quality";

// Exported so render/embankment.ts's downward strip matches the ground
// plane's color exactly (single source of truth, not a second copy).
export const GROUND_COLOR = 0x2a2f26;
const GROUND_MARGIN_M = 20.0; // how far below the lowest track point the ground plane sits
const FOG_NEAR_FRACTION = 0.3;
const FOG_FAR_FRACTION = 1.0;

// Shadow tuning (design 6.7.3). Both offsets are in shadow texels, so every
// cascade gets just enough to avoid acne. The near cascade holds the car,
// where larger offsets visibly detach the tires' shadows from their contact
// patches; farther ones can afford a safer margin.
const NEAR_SHADOW_BIAS_TEXELS = { depth: 0.5, normal: 0.8 };
const WALL_NORMAL_BIAS_SCALE = 3;
const FAR_SHADOW_BIAS_TEXELS = { depth: 1.5, normal: 2.0 };
// [m] end of the first cascade: just past the car as seen from the chase
// camera (7.5 m back), so the car's own shadow gets the finest texels.
const SHADOW_NEAR_CASCADE_M = 14;
const SHADOW_LIGHT_MARGIN_M = 150; // casters this far outside the view, toward the sun, still count
const SHADOW_LIGHT_FAR_M = 900;

const originalShadowmapVertex = THREE.ShaderChunk.shadowmap_vertex;

export interface TrackBounds {
  minY: number;
  radius: number;
  centerX: number;
  centerZ: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/**
 * Track's horizontal extent and lowest point, used to size the ground
 * plane. Exported so render/terrain.ts (P29) can size its heightfield grid
 * from the same single scan instead of walking every sample a second time.
 */
export function trackBounds(track: Track): TrackBounds {
  let minY = Infinity;
  let minX = Infinity, maxX = -Infinity;
  let minZ = Infinity, maxZ = -Infinity;
  for (let i = 0; i < track.count; i++) {
    const p = track.sampleAt(i * track.ds).position;
    if (p.y < minY) minY = p.y;
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.z < minZ) minZ = p.z;
    if (p.z > maxZ) maxZ = p.z;
  }
  const centerX = (minX + maxX) / 2;
  const centerZ = (minZ + maxZ) / 2;
  const radius = Math.max(maxX - minX, maxZ - minZ) * 0.75 + 200;
  return { minY, radius, centerX, centerZ, minX, maxX, minZ, maxZ };
}

/**
 * three.js offsets shadow lookups along the vertex normal. The course is
 * mostly double-sided strips whose normal may point away from the lit side,
 * which would push the lookup *into* the surface and self-shadow it. Flip
 * the offset toward the sun instead; faces turned away from the sun get no
 * direct light, so their lookup doesn't matter.
 *
 * Upright surfaces also get a larger offset: walls catch the sun at grazing
 * angles and need it, while the road must keep the small one (see
 * NEAR_SHADOW_BIAS_TEXELS).
 */
function installSunFacingNormalBias(sun: THREE.Vector3): void {
  const marker = "vec4 shadowWorldPosition;";
  const chunk = originalShadowmapVertex;
  if (!chunk.includes(marker)) throw new Error("three.js shadowmap_vertex chunk changed; update installSunFacingNormalBias");
  THREE.ShaderChunk.shadowmap_vertex = chunk.replace(
    marker,
    `if (dot(shadowWorldNormal, vec3(${sun.x.toFixed(6)}, ${sun.y.toFixed(6)}, ${sun.z.toFixed(6)})) < 0.0) shadowWorldNormal = -shadowWorldNormal;
    shadowWorldNormal *= mix(${WALL_NORMAL_BIAS_SCALE.toFixed(1)}, 1.0, abs(shadowWorldNormal.y));
    ${marker}`,
  );
}

/** Cascade ends as fractions of `far`: the car first, the rest spaced geometrically. */
function splitCascades(cascades: number, _near: number, far: number, breaks: number[]): void {
  for (let i = 0; i < cascades - 1; i++) {
    breaks.push((SHADOW_NEAR_CASCADE_M / far) ** (1 - i / (cascades - 1)));
  }
  breaks.push(1);
}

export class Environment {
  /** Ground plane's Y, exposed so render/embankment.ts can connect the road edge down to it without a second copy of GROUND_MARGIN_M. */
  readonly groundY: number;
  /** Prefiltered sky, for materials that need their own reflection strength (the car, in tunnels). */
  readonly envMap: THREE.Texture;
  private readonly sunDir: THREE.Vector3;
  private csm: CSM | null = null;
  /**
   * What the cascades are fitted to: follows the real camera but keeps the
   * widest field of view it can take. Refitting whenever the speed effect
   * changes the view would resize the shadow texels and make edges crawl.
   */
  private readonly shadowCamera = new THREE.PerspectiveCamera();
  private plainSun: THREE.DirectionalLight | null = null;

  /** Must be constructed before any material is compiled (installs the fog shader). */
  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly scene: THREE.Scene,
    private readonly camera: THREE.PerspectiveCamera,
    track: Track,
    private readonly atmosphere: AtmosphereParams,
    private readonly maxFovDeg: number,
  ) {
    installSkyFog(atmosphere);
    const sky = bakeSky(renderer, atmosphere);
    scene.background = sky.background;
    scene.environment = sky.environment;
    this.envMap = sky.environment;
    this.sunDir = sunDirection(atmosphere);
    installSunFacingNormalBias(this.sunDir);

    const bounds = trackBounds(track);
    // The color is unused (atmosphere.ts's fog reads the sky instead).
    scene.fog = new THREE.Fog(0xffffff, bounds.radius * FOG_NEAR_FRACTION, bounds.radius * FOG_FAR_FRACTION);

    this.groundY = bounds.minY - GROUND_MARGIN_M;
    const groundGeometry = new THREE.CircleGeometry(bounds.radius, 64);
    groundGeometry.rotateX(-Math.PI / 2);
    const ground = new THREE.Mesh(
      groundGeometry,
      new THREE.MeshStandardMaterial({ color: GROUND_COLOR, roughness: 1.0 }),
    );
    ground.position.set(bounds.centerX, this.groundY, bounds.centerZ);
    ground.receiveShadow = true;
    ground.name = "ground";
    scene.add(ground);

    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  }

  /**
   * (Re)builds the sun for a quality level. Call after the whole scene is
   * assembled: cascaded shadows need every lit material set up.
   */
  setQuality(preset: QualityPreset): void {
    this.removeSun();
    this.fitShadowCamera();
    if (preset.shadowCascades > 0) {
      const csm = new CSM({
        camera: this.shadowCamera,
        parent: this.scene,
        cascades: preset.shadowCascades,
        maxFar: preset.shadowFar,
        mode: "custom",
        customSplitsCallback: splitCascades,
        shadowMapSize: preset.shadowMapSize,
        lightDirection: this.sunDir.clone().negate(),
        lightIntensity: this.atmosphere.sunIntensity,
        lightNear: 1,
        lightFar: SHADOW_LIGHT_FAR_M,
        lightMargin: SHADOW_LIGHT_MARGIN_M,
      });
      for (const light of csm.lights) light.color.set(this.atmosphere.sunColor);
      this.csm = csm;
      this.applyShadowBias();
      for (const material of this.litMaterials()) csm.setupMaterial(material);
    } else {
      const sun = new THREE.DirectionalLight(this.atmosphere.sunColor, this.atmosphere.sunIntensity);
      sun.position.copy(this.sunDir);
      this.scene.add(sun, sun.target);
      this.plainSun = sun;
    }
    this.renderer.shadowMap.enabled = this.csm !== null;
    // Drop the renderer's cached state rather than set needsUpdate: when the
    // new shader matches the old one, needsUpdate keeps the old uniforms, and
    // CSM.dispose() has just deleted its entries from those.
    for (const material of this.litMaterials()) material.dispose();
  }

  /** Call whenever the camera's aspect ratio changes. */
  resize(): void {
    this.fitShadowCamera();
    if (!this.csm) return;
    this.csm.updateFrustums();
    this.applyShadowBias();
  }

  /**
   * Call every frame once the camera is placed.
   * @param tunnelDepth 0 outside .. 1 deep inside (render/tunnelShade.ts)
   */
  update(tunnelDepth: number): void {
    // Without shadow maps nothing stops the sun at the tunnel roof, so fade it instead.
    if (this.plainSun) this.plainSun.intensity = this.atmosphere.sunIntensity * (1 - tunnelDepth);
    if (!this.csm) return;
    this.camera.updateMatrixWorld();
    this.shadowCamera.matrixWorld.copy(this.camera.matrixWorld);
    this.csm.update();
  }

  private fitShadowCamera(): void {
    const { near, far, aspect } = this.camera;
    Object.assign(this.shadowCamera, { near, far, aspect, fov: this.maxFovDeg });
    this.shadowCamera.updateProjectionMatrix();
  }

  private applyShadowBias(): void {
    for (const [cascade, light] of (this.csm?.lights ?? []).entries()) {
      const bias = cascade === 0 ? NEAR_SHADOW_BIAS_TEXELS : FAR_SHADOW_BIAS_TEXELS;
      const { left, right } = light.shadow.camera;
      const texel = (right - left) / light.shadow.mapSize.width; // [m]
      light.shadow.normalBias = texel * bias.normal;
      light.shadow.bias = (-texel * bias.depth) / SHADOW_LIGHT_FAR_M; // normalized depth
    }
  }

  private removeSun(): void {
    if (this.csm) {
      this.csm.remove();
      this.csm.dispose();
      for (const light of this.csm.lights) light.dispose(); // frees the shadow maps
      this.csm = null;
    }
    if (this.plainSun) {
      this.scene.remove(this.plainSun, this.plainSun.target);
      this.plainSun.dispose();
      this.plainSun = null;
    }
  }

  private litMaterials(): Set<THREE.Material> {
    const materials = new Set<THREE.Material>();
    this.scene.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
        if (material instanceof THREE.MeshStandardMaterial) materials.add(material);
      }
    });
    return materials;
  }
}
