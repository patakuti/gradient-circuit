/**
 * Graphics quality presets (plain data).
 *
 * Design ref: 02_design.md section 6.7.3. Everything not listed here (sky,
 * image-based light, tone mapping, contact shadow, tunnel darkness) is cheap
 * enough to stay on at every level.
 */

export type QualityId = "low" | "medium" | "high";

export interface QualityPreset {
  id: QualityId;
  label: string;
  /** Shadow cascades around the camera; 0 = no shadow maps. */
  shadowCascades: number;
  shadowMapSize: number; // [px] per cascade
  shadowFar: number; // [m] how far from the camera shadows are drawn
  /** Render through the HDR post-processing chain (bloom) instead of straight to the canvas. */
  postProcessing: boolean;
  maxPixelRatio: number;
  /** Most puffs of tire smoke, dust and flying turf alive at once. */
  smokePuffs: number;
  /** The cockpit mirrors are redrawn one at a time, every this many frames. */
  mirrorInterval: number;
  /** Fraction of the trees and long grass drawn. */
  foliage: number;
}

export const QUALITY_PRESETS: QualityPreset[] = [
  { id: "low", label: "Low", shadowCascades: 0, shadowMapSize: 0, shadowFar: 0, postProcessing: false, maxPixelRatio: 2, smokePuffs: 112, mirrorInterval: 3, foliage: 0.5 },
  { id: "medium", label: "Medium", shadowCascades: 2, shadowMapSize: 1024, shadowFar: 120, postProcessing: false, maxPixelRatio: 2, smokePuffs: 256, mirrorInterval: 1, foliage: 0.8 },
  { id: "high", label: "High", shadowCascades: 3, shadowMapSize: 2048, shadowFar: 260, postProcessing: true, maxPixelRatio: 2, smokePuffs: 512, mirrorInterval: 1, foliage: 1 },
];

export function qualityPreset(id: string | null): QualityPreset | undefined {
  return QUALITY_PRESETS.find((preset) => preset.id === id);
}
