import * as THREE from "three";
import { artMaterial } from "../art/hooks";

export interface UfoRig {
  root: THREE.Group;
  lights: THREE.Mesh;
  beam: THREE.Mesh;
}

export function makeUfo(): UfoRig {
  const root = new THREE.Group();
  root.name = "ufo";
  // a real one would be huge; at several hundred metres this is what keeps it readable
  root.scale.setScalar(2);
  const hull = new THREE.Mesh(
    new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.01, -1.4),
        new THREE.Vector2(5, -0.9),
        new THREE.Vector2(13, -0.2),
        new THREE.Vector2(14, 0.2),
        new THREE.Vector2(9, 1),
        new THREE.Vector2(0.01, 1.2),
      ],
      28,
    ),
    artMaterial("things", new THREE.MeshStandardMaterial({ color: 0x9aa4ad, metalness: 0.8, roughness: 0.35 })),
  );
  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(5, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2),
    artMaterial("sparks", new THREE.MeshBasicMaterial({ color: 0x9dffd8, transparent: true, opacity: 0.55 })),
  );
  dome.position.y = 1;
  const lights = new THREE.Mesh(new THREE.TorusGeometry(12, 0.6, 6, 28), artMaterial("sparks", new THREE.MeshBasicMaterial({ color: 0xffe9a0 })));
  lights.rotation.x = Math.PI / 2;
  lights.position.y = -0.1;
  const beam = new THREE.Mesh(
    new THREE.CylinderGeometry(3, 16, 90, 20, 1, true),
    artMaterial("lampPools", new THREE.MeshBasicMaterial({ color: 0xa8ffe0, transparent: true, opacity: 0.12, depthWrite: false, side: THREE.DoubleSide })),
  );
  beam.position.y = -46;
  root.add(hull, dome, lights, beam);
  for (const m of [hull, dome, lights, beam]) m.frustumCulled = false;
  return { root, lights, beam };
}
