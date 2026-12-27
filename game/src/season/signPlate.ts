import * as THREE from "three";
import type { Box } from "../ui/tagSpots";

const middle = new THREE.Vector3();
const corner = new THREE.Vector3();

/** Where the sprite `sign` stands on a screen of `w` by `h`, or an empty box when it is not in the picture. */
export function onScreen(sign: THREE.Object3D, camera: THREE.Camera, w: number, h: number, out: Box): void {
  out.left = out.right = out.top = out.bottom = 0;
  if (!sign.visible) return;
  middle.copy(sign.position).applyMatrix4(camera.matrixWorldInverse);
  if (middle.z >= 0) return;
  corner.set(middle.x + sign.scale.x / 2, middle.y + sign.scale.y / 2, middle.z).applyMatrix4(camera.projectionMatrix);
  middle.applyMatrix4(camera.projectionMatrix);
  const x = (middle.x * 0.5 + 0.5) * w,
    y = (-middle.y * 0.5 + 0.5) * h;
  const halfW = ((corner.x - middle.x) * w) / 2,
    halfH = ((corner.y - middle.y) * h) / 2;
  out.left = x - halfW;
  out.right = x + halfW;
  out.top = y - halfH;
  out.bottom = y + halfH;
}
