import * as THREE from "three";
import type { PlayerState } from "../sim";

const _tq = new THREE.Quaternion(),
  _tq2 = new THREE.Quaternion(),
  _tv = new THREE.Vector3(),
  _tc = new THREE.Vector3();
const _UP = new THREE.Vector3(0, 1, 0);
export function applyTrickRotation(root: THREE.Object3D, p: PlayerState): void {
  const t = p.trick;
  if (!t || p.grounded || (p.mode !== "ski" && p.mode !== "walk") || (Math.abs(t.flip) < 1e-3 && Math.abs(t.spin) < 1e-3)) return;
  _tv.set(Math.cos(p.yaw), 0, -Math.sin(p.yaw));
  _tq.setFromAxisAngle(_UP, t.spin).multiply(_tq2.setFromAxisAngle(_tv, t.flip));
  root.quaternion.copy(_tq);
  _tc.set(0, 0.95, 0);
  root.position.add(_tc).sub(_tc.clone().applyQuaternion(_tq));
}
