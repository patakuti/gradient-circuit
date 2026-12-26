/**
 * Sky and aerial haze.
 *
 * Design ref: 02_design.md section 6.7.3. One GLSL function gives the clear-
 * sky color for a direction; both the baked sky cubemap and the distance fog
 * use it, so distant scenery fades into exactly the sky behind it.
 */

import * as THREE from "three";
import type { CourseAtmosphere } from "../course/catalog";

export type AtmosphereParams = CourseAtmosphere;

const SKY_CUBE_SIZE = 1024;
const ENV_CUBE_SIZE = 256;

export function sunDirection(params: AtmosphereParams): THREE.Vector3 {
  const elevation = THREE.MathUtils.degToRad(params.sunElevationDeg);
  const azimuth = THREE.MathUtils.degToRad(params.sunAzimuthDeg);
  return new THREE.Vector3(
    Math.sin(azimuth) * Math.cos(elevation),
    Math.sin(elevation),
    Math.cos(azimuth) * Math.cos(elevation),
  );
}

function glslVec3(v: { x: number; y: number; z: number }): string {
  return `vec3(${v.x.toFixed(6)}, ${v.y.toFixed(6)}, ${v.z.toFixed(6)})`;
}

function glslColor(hex: number): string {
  const c = new THREE.Color(hex); // converted to the linear working space
  return glslVec3({ x: c.r, y: c.g, z: c.b });
}

/** `vec3 clearSky(vec3 dir)`: linear radiance without clouds or the sun disc. */
function clearSkyGlsl(params: AtmosphereParams): string {
  return /* glsl */ `
    vec3 clearSky(vec3 dir) {
      float up = max(dir.y, 0.0);
      vec3 sky = mix(${glslColor(params.horizonColor)}, ${glslColor(params.zenithColor)}, 1.0 - exp(-up * 4.5));
      float toSun = max(dot(dir, ${glslVec3(sunDirection(params))}), 0.0);
      float glow = 0.22 * pow(toSun, 6.0) + 0.55 * pow(toSun, 90.0);
      return sky + ${glslColor(params.glowColor)} * glow;
    }
  `;
}

const originalTonemappingFragment = THREE.ShaderChunk.tonemapping_fragment;

/**
 * Replaces three.js's fog with one that (a) takes its color from the sky
 * function in the view direction and (b) is applied *before* tone mapping.
 * Stock fog is mixed in after tone mapping, so its color would match neither
 * the tone-mapped sky nor itself between the direct and post-processed
 * paths. Must run before any material compiles.
 */
export function installSkyFog(params: AtmosphereParams): void {
  THREE.ShaderChunk.fog_pars_vertex = /* glsl */ `
    #ifdef USE_FOG
      varying vec3 vFogViewPosition;
    #endif
  `;
  THREE.ShaderChunk.fog_vertex = /* glsl */ `
    #ifdef USE_FOG
      vFogViewPosition = mvPosition.xyz;
    #endif
  `;
  THREE.ShaderChunk.fog_pars_fragment = /* glsl */ `
    #ifdef USE_FOG
      uniform float fogNear;
      uniform float fogFar;
      varying vec3 vFogViewPosition;
      ${clearSkyGlsl(params)}
    #endif
  `;
  THREE.ShaderChunk.fog_fragment = "";
  THREE.ShaderChunk.tonemapping_fragment =
    /* glsl */ `
    #ifdef USE_FOG
    {
      // v * mat3(viewMatrix) == transpose(viewMatrix) * v: view -> world rotation
      vec3 fogDir = normalize(vFogViewPosition * mat3(viewMatrix));
      fogDir = normalize(vec3(fogDir.x, max(fogDir.y, 0.0), fogDir.z));
      float fogAmount = smoothstep(fogNear, fogFar, length(vFogViewPosition));
      gl_FragColor.rgb = mix(gl_FragColor.rgb, clearSky(fogDir), fogAmount);
    }
    #endif
  ` + originalTonemappingFragment;
}

function createSkyMaterial(params: AtmosphereParams): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    toneMapped: false,
    uniforms: { forEnvironment: { value: false } },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      const float ENV_NEUTRALIZE = 0.85;
      const float ENV_GAIN = 2.0;
      uniform bool forEnvironment;
      varying vec3 vDir;
      ${clearSkyGlsl(params)}

      float hash(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }
      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
        return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
                   mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
      }
      float fbm(vec2 p) {
        float sum = 0.0;
        float amplitude = 0.5;
        for (int i = 0; i < 7; i++) {
          sum += amplitude * noise(p);
          p = mat2(1.6, 1.2, -1.2, 1.6) * p + 17.3;
          amplitude *= 0.5;
        }
        return sum;
      }
      float cloudDensity(vec2 p) {
        float shape = fbm(p + 0.6 * vec2(fbm(p * 0.7), fbm(p * 0.7 + 9.1)));
        return smoothstep(${(0.78 - 0.4 * params.cloudCover).toFixed(3)}, ${(1.0 - 0.3 * params.cloudCover).toFixed(3)}, shape);
      }

      void main() {
        vec3 dir = normalize(vDir);
        vec3 sun = ${glslVec3(sunDirection(params))};
        vec3 color = clearSky(dir);

        if (dir.y > 0.01) {
          // Project onto a flat cloud layer; the offset keeps the horizon from
          // compressing into noise.
          vec2 p = dir.xz / (dir.y + 0.12) * 1.1;
          float density = cloudDensity(p);
          // One step toward the sun: thicker cloud on that side = darker here.
          float occlusion = cloudDensity(p + normalize(sun.xz) * 0.12);
          float toSun = max(dot(dir, sun), 0.0);
          vec3 lit = vec3(1.25, 1.2, 1.12) + ${glslColor(params.glowColor)} * pow(toSun, 8.0);
          vec3 shaded = mix(${glslColor(params.horizonColor)}, ${glslColor(params.zenithColor)}, 0.35) * 0.95;
          vec3 cloud = mix(lit, shaded, 0.75 * occlusion * density);
          color = mix(color, cloud, density * 0.92 * smoothstep(0.01, 0.16, dir.y));
        }

        if (forEnvironment) {
          // The sun itself is a DirectionalLight; including the disc here
          // would light everything twice.
          // Real shade is far less blue than the zenith (haze, bounce light
          // from sunlit surroundings), so the light is partly neutralized.
          color = mix(color, vec3(dot(color, vec3(0.2126, 0.7152, 0.0722))), ENV_NEUTRALIZE) * ENV_GAIN;
          color = mix(color, ${glslColor(params.groundBounceColor)}, smoothstep(0.02, -0.08, dir.y));
        } else {
          float toSun = dot(dir, sun);
          color += ${glslColor(params.sunColor)} * 40.0 * smoothstep(0.99985, 0.99993, toSun);
        }
        gl_FragColor = vec4(color, 1.0);
      }
    `,
  });
}

/**
 * Bakes the sky once at startup: a cubemap for the background (no per-frame
 * cloud cost) and a prefiltered one for image-based lighting/reflections.
 */
export function bakeSky(
  renderer: THREE.WebGLRenderer,
  params: AtmosphereParams,
): { background: THREE.CubeTexture; environment: THREE.Texture } {
  const scene = new THREE.Scene();
  const material = createSkyMaterial(params);
  const dome = new THREE.Mesh(new THREE.SphereGeometry(10, 64, 32), material);
  scene.add(dome);

  const render = (size: number): THREE.WebGLCubeRenderTarget => {
    const target = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType });
    new THREE.CubeCamera(0.1, 100, target).update(renderer, scene);
    return target;
  };
  const background = render(SKY_CUBE_SIZE);
  material.uniforms.forEnvironment.value = true;
  const environmentCube = render(ENV_CUBE_SIZE);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const environment = pmrem.fromCubemap(environmentCube.texture).texture;
  pmrem.dispose();
  environmentCube.dispose();
  dome.geometry.dispose();
  material.dispose();
  return { background: background.texture, environment };
}
