import * as THREE from "three";
import { INK_PASS } from "./page";

/** Alpha carries the light level for the ink pass, so a see-through surface must leave the alpha under it alone. */
function keepLight(this: THREE.Material): void {
  if (INK_PASS.value !== 1 || !this.transparent) return;
  const adds = this.blending === THREE.AdditiveBlending;
  if (!adds && this.blending !== THREE.NormalBlending) return;
  this.blending = THREE.CustomBlending;
  this.blendEquation = THREE.AddEquation;
  this.blendSrc = this.premultipliedAlpha ? THREE.OneFactor : THREE.SrcAlphaFactor;
  this.blendDst = adds ? THREE.OneFactor : THREE.OneMinusSrcAlphaFactor;
  this.blendSrcAlpha = THREE.ZeroFactor;
  this.blendDstAlpha = THREE.OneFactor;
}

/** Runs before each draw, so it also reaches materials made later, and only while the ink pass draws. */
export function keepLightUnderGlass(): void {
  THREE.Material.prototype.onBeforeRender = keepLight;
}
