/**
 * How a frame gets to the canvas: directly, or through the HDR
 * post-processing chain, plus the eye-adaptation exposure.
 *
 * Design ref: 02_design.md section 6.7.3.
 */

import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { MotionBlurPass } from "./motionBlurPass";
import type { QualityPreset } from "./quality";

const BASE_EXPOSURE = 1.0;
const TUNNEL_EXPOSURE_GAIN = 0.7; // extra exposure once adapted to a tunnel
const ADAPT_TIME_CONSTANT_S = 0.5;

const BLOOM_STRENGTH = 0.18;
const BLOOM_RADIUS = 0.6;
const BLOOM_THRESHOLD = 1.3; // [linear radiance] only the sun, glints and lamps

const MSAA_SAMPLES = 4;

export class RenderPipeline {
  private composer: EffectComposer | null = null;
  private motionBlur: MotionBlurPass | null = null;
  private motionBlurEnabled = true;
  private adaptation = 0; // [0, 1] how far the "eye" has adapted to a tunnel

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly scene: THREE.Scene,
    private readonly camera: THREE.PerspectiveCamera,
    /** The player's car, kept sharp by the motion blur. */
    private readonly car: { object: THREE.Object3D; localBounds: THREE.Box3 },
  ) {
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = BASE_EXPOSURE;
  }

  setQuality(preset: QualityPreset): void {
    this.composer?.passes.forEach((pass) => pass.dispose());
    this.composer?.dispose();
    this.composer = null;
    this.motionBlur = null;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, preset.maxPixelRatio));
    if (preset.postProcessing) {
      const target = new THREE.WebGLRenderTarget(1, 1, {
        type: THREE.HalfFloatType,
        samples: MSAA_SAMPLES,
        depthTexture: new THREE.DepthTexture(1, 1, THREE.UnsignedIntType), // read by the motion blur
      });
      const composer = new EffectComposer(this.renderer, target);
      composer.addPass(new RenderPass(this.scene, this.camera));
      this.motionBlur = new MotionBlurPass(this.camera, this.car.localBounds);
      composer.addPass(this.motionBlur);
      composer.addPass(new UnrealBloomPass(new THREE.Vector2(1, 1), BLOOM_STRENGTH, BLOOM_RADIUS, BLOOM_THRESHOLD));
      composer.addPass(new OutputPass());
      this.composer = composer;
    }
    this.resize();
  }

  setMotionBlurEnabled(enabled: boolean): void {
    this.motionBlurEnabled = enabled;
  }

  resize(): void {
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.composer?.setPixelRatio(this.renderer.getPixelRatio());
    this.composer?.setSize(window.innerWidth, window.innerHeight);
  }

  /** @param tunnelDepth 0 outside .. 1 deep inside (render/tunnelShade.ts) */
  render(tunnelDepth: number, dt: number): void {
    this.adaptation += (tunnelDepth - this.adaptation) * (1 - Math.exp(-dt / ADAPT_TIME_CONSTANT_S));
    this.renderer.toneMappingExposure = BASE_EXPOSURE * (1 + TUNNEL_EXPOSURE_GAIN * this.adaptation);
    if (this.motionBlur) {
      this.motionBlur.enabledBySettings = this.motionBlurEnabled;
      this.motionBlur.carMatrixWorld.copy(this.car.object.matrixWorld);
    }
    if (this.composer) this.composer.render(dt);
    else this.renderer.render(this.scene, this.camera);
  }
}
