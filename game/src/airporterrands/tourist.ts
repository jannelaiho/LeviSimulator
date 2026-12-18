import * as THREE from "three";

const mats = {
  coat: new THREE.MeshLambertMaterial({ color: "#2f7d6b" }),
  skin: new THREE.MeshLambertMaterial({ color: "#e0ac8a" }),
  hat: new THREE.MeshLambertMaterial({ color: "#d94f3a" }),
  case: new THREE.MeshLambertMaterial({ color: "#3a3f8f" }),
};

export function buildTourist(): THREE.Group {
  const g = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => {
    const o = new THREE.Mesh(geo, m);
    o.position.set(x, y, z);
    o.castShadow = true;
    g.add(o);
  };
  add(new THREE.BoxGeometry(0.5, 0.8, 0.3), mats.coat, 0, 1.1, 0);
  add(new THREE.BoxGeometry(0.4, 0.7, 0.26), mats.coat, 0, 0.35, 0);
  add(new THREE.SphereGeometry(0.15, 10, 8), mats.skin, 0, 1.68, 0);
  add(new THREE.SphereGeometry(0.17, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), mats.hat, 0, 1.72, 0);
  add(new THREE.BoxGeometry(0.4, 0.55, 0.2), mats.case, 0.5, 0.28, 0.05);
  return g;
}
