import type * as THREE from "three";

export interface WeaponModel {
  obj: THREE.Group;
  grip: THREE.Vector3;
  axis: THREE.Vector3;
  rest: "lean" | "flat" | "stand";
  hold?: THREE.Vector3;
  muzzle?: THREE.Vector3;
  twoHand?: boolean;
}
