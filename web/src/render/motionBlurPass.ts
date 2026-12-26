/**
 * Camera motion blur: the scenery streaks past, the player's car stays sharp.
 *
 * Design ref: 02_design.md section 6.6.1. Each pixel's position is recovered
 * from the depth buffer and reprojected with the previous frame's camera;
 * the difference is the streak. Pixels inside the car's bounding box neither
 * blur nor bleed into their surroundings.
 */

import * as THREE from "three";
import { FullScreenQuad, Pass } from "three/addons/postprocessing/Pass.js";

const SHUTTER_S = 1 / 90; // exposure time the streak length corresponds to
const MAX_STREAK = 0.05; // [screen fraction] cap, e.g. right after a camera switch
const SAMPLES = 10;

export class MotionBlurPass extends Pass {
  /** World transform and local bounds of the car that must stay sharp. */
  carMatrixWorld = new THREE.Matrix4();
  enabledBySettings = true;

  private readonly previousViewProjection = new THREE.Matrix4();
  private hasPrevious = false;
  private readonly material: THREE.ShaderMaterial;
  private readonly quad: FullScreenQuad;

  constructor(
    private readonly camera: THREE.PerspectiveCamera,
    carBounds: THREE.Box3,
  ) {
    super();
    this.material = new THREE.ShaderMaterial({
      uniforms: {
        colorMap: { value: null },
        depthMap: { value: null },
        clipToPreviousClip: { value: new THREE.Matrix4() },
        clipToCar: { value: new THREE.Matrix4() },
        carMin: { value: carBounds.min },
        carMax: { value: carBounds.max },
        strength: { value: 0 },
      },
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.0, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D colorMap;
        uniform highp sampler2D depthMap;
        uniform mat4 clipToPreviousClip;
        uniform mat4 clipToCar;
        uniform vec3 carMin;
        uniform vec3 carMax;
        uniform float strength;
        varying vec2 vUv;

        vec4 clipAt(vec2 uv) {
          return vec4(vec3(uv, texture2D(depthMap, uv).x) * 2.0 - 1.0, 1.0);
        }
        bool onCar(vec4 clip) {
          vec4 p = clipToCar * clip;
          p.xyz /= p.w;
          return all(greaterThan(p.xyz, carMin)) && all(lessThan(p.xyz, carMax));
        }

        void main() {
          vec4 center = texture2D(colorMap, vUv);
          gl_FragColor = center;
          vec4 clip = clipAt(vUv);
          if (strength <= 0.0 || onCar(clip)) return;

          vec4 previous = clipToPreviousClip * clip;
          if (previous.w <= 0.0) return;
          vec2 streak = (vUv - (previous.xy / previous.w * 0.5 + 0.5)) * strength;
          float size = length(streak);
          if (size < 0.0005) return;
          streak *= min(1.0, ${MAX_STREAK} / size);

          vec3 sum = center.rgb;
          float weight = 1.0;
          // Per-pixel offset turns banding between samples into fine grain.
          float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
          for (int i = 0; i < ${SAMPLES}; i++) {
            vec2 uv = vUv + streak * ((float(i) + jitter) / float(${SAMPLES}) - 0.5);
            if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0))) || onCar(clipAt(uv))) continue;
            sum += texture2D(colorMap, uv).rgb;
            weight += 1.0;
          }
          gl_FragColor.rgb = sum / weight;
        }
      `,
    });
    this.quad = new FullScreenQuad(this.material);
  }

  override render(
    renderer: THREE.WebGLRenderer,
    writeBuffer: THREE.WebGLRenderTarget,
    readBuffer: THREE.WebGLRenderTarget,
    deltaTime: number,
  ): void {
    // Combined on the CPU in double precision: world coordinates reach
    // kilometers, too coarse for per-frame differences in shader floats.
    const viewProjection = new THREE.Matrix4().multiplyMatrices(
      this.camera.projectionMatrix,
      this.camera.matrixWorldInverse,
    );
    const clipToWorld = viewProjection.clone().invert();
    const u = this.material.uniforms;
    u.colorMap.value = readBuffer.texture;
    u.depthMap.value = readBuffer.depthTexture;
    u.clipToPreviousClip.value.multiplyMatrices(this.previousViewProjection, clipToWorld);
    u.clipToCar.value.copy(this.carMatrixWorld).invert().multiply(clipToWorld);
    u.strength.value = this.enabledBySettings && this.hasPrevious && deltaTime > 0 ? SHUTTER_S / deltaTime : 0;
    this.previousViewProjection.copy(viewProjection);
    this.hasPrevious = true;

    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.quad.render(renderer);
  }

  override dispose(): void {
    this.material.dispose();
    this.quad.dispose();
  }
}
