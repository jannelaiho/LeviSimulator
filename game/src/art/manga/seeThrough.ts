import * as THREE from "three";
import { INK_PASS } from "./page";

const keeping = new WeakSet<THREE.Material>();

/** Name tags, quest marks and icons: they lie over the picture, or are sprites that no fog may dim. */
const isSign = (m: THREE.Material): boolean => !m.depthTest || (m instanceof THREE.SpriteMaterial && !m.fog);

/** Alpha carries the light level for the ink pass, so glass and smoke must leave the alpha under them alone. Added light may raise it: a beam is bare paper. */
function keepLight(this: THREE.Material): void {
  if (INK_PASS.value !== 1 || !this.transparent || isSign(this)) {
    // a team that has faded in is solid again, and solid things write their own light; so does a sign
    if (keeping.delete(this)) this.blending = THREE.NormalBlending;
    return;
  }
  if (this.blending !== THREE.NormalBlending) return;
  keeping.add(this);
  this.blending = THREE.CustomBlending;
  this.blendEquation = THREE.AddEquation;
  this.blendSrc = this.premultipliedAlpha ? THREE.OneFactor : THREE.SrcAlphaFactor;
  this.blendDst = THREE.OneMinusSrcAlphaFactor;
  this.blendSrcAlpha = THREE.ZeroFactor;
  this.blendDstAlpha = THREE.OneFactor;
}

/** Runs before each draw, so it also reaches materials made later, and only while the ink pass draws. */
export function keepLightUnderGlass(): void {
  THREE.Material.prototype.onBeforeRender = keepLight;
}
