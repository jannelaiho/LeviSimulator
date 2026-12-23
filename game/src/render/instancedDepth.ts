import * as THREE from "three";

const plain = new THREE.MeshDepthMaterial();
const coloured = new THREE.MeshDepthMaterial();

/**
 * Gives an instanced mesh that casts a shadow a depth material of its kind. three.js draws every shadow with one material,
 * and works out its shader again at each switch between a mesh, an instanced mesh and one with a colour per instance.
 */
export function shareDepth(mesh: THREE.Mesh): void {
  const m = mesh as THREE.InstancedMesh;
  if (!m.isInstancedMesh || (m.customDepthMaterial && m.customDepthMaterial !== plain && m.customDepthMaterial !== coloured)) return;
  m.customDepthMaterial = m.instanceColor ? coloured : plain;
}
