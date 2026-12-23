import * as THREE from "three";

/**
 * The shadow map three.js would make for a sun with soft shadows, but its colour picture, which nothing reads, takes one byte a pixel instead of four.
 * It starts cleared, without shadows: a map that no shadow pass has drawn yet may already be asked for.
 */
export function shadowTarget(renderer: THREE.WebGLRenderer, size: number): THREE.WebGLRenderTarget {
  const depth = new THREE.DepthTexture(size, size, THREE.UnsignedIntType);
  depth.compareFunction = THREE.LessEqualCompare;
  depth.minFilter = depth.magFilter = THREE.LinearFilter;
  const target = new THREE.WebGLRenderTarget(size, size, { format: THREE.RedFormat, depthTexture: depth });
  const was = renderer.getRenderTarget();
  renderer.setRenderTarget(target);
  renderer.clear();
  renderer.setRenderTarget(was);
  return target;
}
