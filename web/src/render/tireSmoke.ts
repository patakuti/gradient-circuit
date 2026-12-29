/**
 * Smoke from sliding tires and dust from grass and gravel: camera-facing puffs that
 * stay behind in the world and drift.
 *
 * Design ref: 02_design.md section 6.7.4. A puff's motion is computed in the
 * vertex shader from its birth values, so the CPU only touches new ones.
 */

import * as THREE from "three";
import { createSmokeTexture } from "./textures";

export type PuffKind = "smoke" | "dust" | "spray" | "clod" | "stone";

interface PuffStyle {
  colors: THREE.Color[];
  opacity: number;
  perSecond: number; // per wheel at full strength with FULL_CAPACITY
  life: number; // [s]
  size: [number, number]; // [m] at birth, when fully spread
  /** Share of the car's velocity a puff starts with, and how fast the air stops it [1/s]. */
  carry: number;
  drag: number;
  rise: number; // [m/s] upward at birth
  spread: number; // [m/s] random sideways
  gravity: number; // [m/s^2]
  /** [m] from the camera: invisible at the first, fully visible at the second. */
  nearFade: [number, number];
}

const STYLES: Record<PuffKind, PuffStyle> = {
  smoke: {
    colors: [new THREE.Color(0xd9dadd)],
    opacity: 0.32, perSecond: 45, life: 1.5, size: [0.4, 2.4],
    carry: 0.3, drag: 3, rise: 0.35, spread: 1.6, gravity: 0, nearFade: [0.6, 5],
  },
  // The cloud left hanging behind the car.
  dust: {
    colors: [new THREE.Color(0xa88f64), new THREE.Color(0x94805a), new THREE.Color(0xb9a27a)],
    opacity: 0.24, perSecond: 45, life: 1.8, size: [0.45, 3.6],
    carry: 0.55, drag: 2, rise: 1, spread: 3, gravity: 0, nearFade: [0.6, 4],
  },
  // Thrown up right at the tire and swept along with the car; the cloud
  // above is behind the driver before it could be seen from the cockpit.
  spray: {
    colors: [new THREE.Color(0xa88f64), new THREE.Color(0x94805a)],
    opacity: 0.28, perSecond: 55, life: 0.6, size: [0.45, 2.4],
    carry: 1, drag: 0.7, rise: 2.2, spread: 3, gravity: 0, nearFade: [0.3, 1.5],
  },
  // Bits of turf and soil thrown up by the tires.
  clod: {
    colors: [new THREE.Color(0x3c5226), new THREE.Color(0x4a3a24), new THREE.Color(0x2f2618)],
    opacity: 1, perSecond: 16, life: 1, size: [0.05, 0.09],
    carry: 0.9, drag: 0.5, rise: 3.5, spread: 2.5, gravity: 9.8, nearFade: [0.3, 0.8],
  },
  // The same from a gravel bed.
  stone: {
    colors: [new THREE.Color(0xa79c8a), new THREE.Color(0x7d7468), new THREE.Color(0xc0b6a4)],
    opacity: 1, perSecond: 26, life: 0.9, size: [0.03, 0.05],
    carry: 0.85, drag: 0.4, rise: 3, spread: 3, gravity: 9.8, nearFade: [0.3, 0.8],
  },
};
const FULL_CAPACITY = 512;

// look = rgb + opacity; birth = (time, seed, life); shape = (size at birth, spread size, drag, gravity); near = nearFade
const PER_PUFF = { origin: 3, velocity: 3, look: 4, birth: 3, shape: 4, near: 2 } as const;

export class TireSmoke {
  readonly mesh: THREE.Mesh;
  private readonly geometry = new THREE.InstancedBufferGeometry();
  private readonly material: THREE.ShaderMaterial;
  private readonly attributes = {} as Record<keyof typeof PER_PUFF, THREE.InstancedBufferAttribute>;
  private capacity = FULL_CAPACITY;
  private next = 0;
  private time = 0;
  private readonly owed = new Map<string, number>(); // fractional puffs per emitter and kind

  constructor() {
    const quad = new THREE.PlaneGeometry(1, 1);
    this.geometry.index = quad.index;
    this.geometry.setAttribute("position", quad.getAttribute("position"));
    this.geometry.setAttribute("uv", quad.getAttribute("uv"));
    for (const key of Object.keys(PER_PUFF) as (keyof typeof PER_PUFF)[]) {
      const attribute = new THREE.InstancedBufferAttribute(new Float32Array(FULL_CAPACITY * PER_PUFF[key]), PER_PUFF[key]);
      if (key === "birth") attribute.array.fill(-1000); // long gone
      this.attributes[key] = attribute;
      this.geometry.setAttribute(key, attribute);
    }
    this.material = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: { map: { value: createSmokeTexture() }, time: { value: 0 } },
      vertexShader: /* glsl */ `
        attribute vec3 origin;
        attribute vec3 velocity;
        attribute vec4 look;
        attribute vec3 birth;
        attribute vec4 shape;
        attribute vec2 near;
        uniform float time;
        varying vec2 vPuffUv;
        varying vec4 vLook;
        varying float vSolid;
        void main() {
          float t = time - birth.x;
          float age = t / max(birth.z, 0.01);
          if (age < 0.0 || age >= 1.0) {
            gl_Position = vec4(2.0, 2.0, 2.0, 1.0); // outside the view
            return;
          }
          float size = mix(shape.x, shape.y, 1.0 - exp(-2.4 * t)) * (0.8 + 0.4 * birth.y);
          vec3 center = origin + velocity * (1.0 - exp(-shape.z * t)) / shape.z;
          center.y += 0.28 * size - 0.5 * shape.w * t * t;
          float turn = birth.y * 6.2832 + (birth.y - 0.5) * 1.5 * t;
          vec2 corner = position.xy * size;
          vec4 view = viewMatrix * vec4(center, 1.0);
          view.xy += mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * corner;
          gl_Position = projectionMatrix * view;
          // Up close a flat puff cutting through a wheel or wall shows as a hard
          // edge, so there it is depth-tested as if it were nearer.
          float depth = -view.z;
          float pulled = max(depth - 1.5 * (1.0 - smoothstep(3.0, 6.0, depth)), min(depth, 0.15));
          vec4 nearer = projectionMatrix * vec4(view.xy, -pulled, 1.0);
          gl_Position.z = nearer.z / nearer.w * gl_Position.w;
          vPuffUv = uv;
          vSolid = shape.w > 0.0 ? 1.0 : 0.0;
          // Fade near the camera, or driving through one's own smoke would blind the driver.
          float visible = smoothstep(near.x, near.y, -view.z);
          vLook = vec4(look.rgb, look.a * visible * smoothstep(0.0, 0.05, t) * pow(1.0 - age, 1.5));
        }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D map;
        varying vec2 vPuffUv;
        varying vec4 vLook;
        varying float vSolid;
        void main() {
          vec4 puff = texture2D(map, vPuffUv);
          gl_FragColor = vec4(vLook.rgb * (0.7 + 0.45 * puff.r), vLook.a * mix(puff.a, smoothstep(0.25, 0.4, puff.a), vSolid));
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }
      `,
    });
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1; // over the tire marks and contact shadows
    this.mesh.name = "tireSmoke";
  }

  /** @param capacity most puffs alive at once (render/quality.ts) */
  setCapacity(capacity: number): void {
    this.capacity = Math.min(capacity, FULL_CAPACITY);
    this.geometry.instanceCount = this.capacity;
    this.next = 0;
  }

  /** Call once per frame, before emit(). */
  advance(dt: number): void {
    this.time += dt;
    this.material.uniforms.time.value = this.time;
  }

  /**
   * @param emitter distinguishes the wheels, so each keeps its own rate
   * @param strength [0, 1]
   * @param light brightness of the surroundings (render/tunnelShade.ts)
   */
  emit(
    emitter: number,
    kind: PuffKind,
    strength: number,
    position: THREE.Vector3,
    velocity: THREE.Vector3,
    light: number,
    dt: number,
  ): void {
    const style = STYLES[kind];
    const key = `${emitter}${kind}`;
    if (strength <= 0) {
      this.owed.delete(key);
      return;
    }
    const share = this.capacity / FULL_CAPACITY;
    let owed = (this.owed.get(key) ?? 0) + style.perSecond * share * (0.35 + 0.65 * strength) * dt;
    // Fewer puffs on lower settings are made up for by thicker ones.
    const opacity = Math.min(1, style.opacity * strength ** 0.6 * share ** -0.4);
    const random = (range: number) => (Math.random() - 0.5) * range;
    for (; owed >= 1; owed--) {
      const back = Math.random() * dt; // spread along the way covered this frame
      const i = this.next;
      this.next = (this.next + 1) % this.capacity;
      const color = style.colors[Math.floor(Math.random() * style.colors.length)];
      this.attributes.origin.setXYZ(i, position.x - velocity.x * back, position.y - velocity.y * back, position.z - velocity.z * back);
      this.attributes.velocity.setXYZ(
        i,
        velocity.x * style.carry + random(style.spread),
        velocity.y * style.carry + style.rise * (0.4 + 1.2 * Math.random()),
        velocity.z * style.carry + random(style.spread),
      );
      this.attributes.look.setXYZW(i, color.r * light, color.g * light, color.b * light, opacity);
      this.attributes.birth.setXYZ(i, this.time - back, Math.random(), style.life);
      this.attributes.shape.setXYZW(i, style.size[0], style.size[1], style.drag, style.gravity);
      this.attributes.near.setXY(i, style.nearFade[0], style.nearFade[1]);
      for (const attribute of Object.values(this.attributes)) {
        attribute.addUpdateRange(i * attribute.itemSize, attribute.itemSize);
        attribute.needsUpdate = true;
      }
    }
    this.owed.set(key, owed);
  }
}
