/**
 * Door mirrors that show what is behind the car (design 6.8.3): a camera on
 * each side draws the scene into a small texture on the glass.
 */

import * as THREE from "three";
import { backFace, type Section } from "./loft";
import type { CarMaterials } from "./materials";

const GLASS_INSET_M = 0.007;
const TEXTURE_WIDTH = 384;
// Convex glass: wider than a flat mirror this size would show.
const VIEW_WIDTH_DEG = 40;
const TURNED_OUT_RAD = 0.19;
const TILTED_DOWN_RAD = 0.02;
const FAR_M = 500;

/** The housing's cross-sections, front to back; the glass closes the last one. Low enough for the driver to see it under the halo. */
export function mirrorHousing(side: number): Section[] {
  const x = side * 0.57;
  return [
    { z: 0.87, x, halfWidth: 0.055, bottom: 0.69, top: 0.735, power: 2.4 },
    { z: 0.82, x, halfWidth: 0.1, bottom: 0.671, top: 0.753, power: 3.2 },
    { z: 0.74, x, halfWidth: 0.114, bottom: 0.665, top: 0.759, power: 4.5 },
  ];
}

interface Mirror {
  glass: THREE.Mesh;
  image: THREE.MeshBasicMaterial;
  camera: THREE.PerspectiveCamera;
  target: THREE.WebGLRenderTarget;
}

export class Mirrors {
  readonly group = new THREE.Group();
  /** One mirror is redrawn every this many frames. */
  interval = 1;
  private readonly mirrors: Mirror[];
  private active = false;
  private frame = 0;

  constructor(private readonly materials: CarMaterials) {
    this.mirrors = [1, -1].map((side) => {
      const rim = mirrorHousing(side)[2];
      const width = (rim.halfWidth - GLASS_INSET_M) * 2;
      const height = rim.top - rim.bottom - GLASS_INSET_M * 2;
      const aspect = width / height;

      const bezel = new THREE.Mesh(backFace(rim, 0.002).translate(0, 0, -0.0015), materials.black);
      const geometry = backFace(rim, GLASS_INSET_M).translate(0, 0, -0.003);
      const position = geometry.getAttribute("position");
      const uv = geometry.getAttribute("uv");
      for (let i = 0; i < position.count; i++) {
        // The camera looks back, so its right is the car's left (+x): a mirror image to the driver.
        uv.setXY(i, (position.getX(i) - (rim.x ?? 0)) / width + 0.5, (position.getY(i) - rim.bottom - GLASS_INSET_M) / height);
      }
      const target = new THREE.WebGLRenderTarget(TEXTURE_WIDTH, Math.round(TEXTURE_WIDTH / aspect), {
        type: THREE.HalfFloatType, // unexposed light, so it brightens and dims with the rest of the picture
        samples: 4,
      });
      const image = new THREE.MeshBasicMaterial({ map: target.texture, color: 0xd8dde2, fog: false });
      const glass = new THREE.Mesh(geometry, materials.mirror);

      const viewHeight = 2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(VIEW_WIDTH_DEG) / 2) / aspect);
      // Unrotated, a camera looks along -z: straight back.
      const camera = new THREE.PerspectiveCamera(THREE.MathUtils.radToDeg(viewHeight), aspect, 0.05, FAR_M);
      camera.rotation.set(-TILTED_DOWN_RAD, -side * TURNED_OUT_RAD, 0, "YXZ");
      camera.position.set(rim.x ?? 0, (rim.top + rim.bottom) / 2, rim.z - 0.01);
      this.group.add(bezel, glass, camera);
      return { glass, image, camera, target };
    });
  }

  /** Off (other views), the glass just reflects the sky and costs nothing. */
  setActive(active: boolean): void {
    if (active === this.active) return;
    this.active = active;
    this.frame = 0;
    for (const { glass, image } of this.mirrors) glass.material = active ? image : this.materials.mirror;
  }

  /** Call every frame before the main picture is drawn. */
  render(renderer: THREE.WebGLRenderer, scene: THREE.Scene): void {
    if (!this.active) return;
    const frame = this.frame++;
    // Both at once when the view opens, then in turns.
    if (frame === 0) for (const mirror of this.mirrors) this.draw(mirror, renderer, scene);
    else if (frame % this.interval === 0) this.draw(this.mirrors[(frame / this.interval) % 2], renderer, scene);
  }

  private draw({ glass, camera, target }: Mirror, renderer: THREE.WebGLRenderer, scene: THREE.Scene): void {
    const previousTarget = renderer.getRenderTarget();
    const previousAutoUpdate = renderer.shadowMap.autoUpdate;
    renderer.shadowMap.autoUpdate = false; // reuse the main picture's shadows
    glass.visible = false; // it can't show the texture being drawn
    renderer.setRenderTarget(target);
    renderer.render(scene, camera);
    glass.visible = true;
    renderer.setRenderTarget(previousTarget);
    renderer.shadowMap.autoUpdate = previousAutoUpdate;
  }
}
