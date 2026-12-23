import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

const RIM = "#17202b";

function painted(g: THREE.BufferGeometry, color: string): THREE.BufferGeometry {
  const flat = g.index ? g.toNonIndexed() : g;
  const c = new THREE.Color(color);
  const n = flat.getAttribute("position").count;
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(colors, i * 3);
  return flat.setAttribute("color", new THREE.BufferAttribute(colors, 3));
}

const insideOut = (g: THREE.BufferGeometry): THREE.BufferGeometry => g.scale(-1, 1, 1);

/** Light dots with a dark rim, so the line of a throw shows on snow as well as on a dark wall. */
export function aimDots(count: number, radius: number): THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> {
  // the inside of a larger dark ball is hidden by the light one except at its edge
  const geo = mergeGeometries([
    painted(insideOut(new THREE.SphereGeometry(radius * 1.7, 6, 4)), RIM),
    painted(new THREE.SphereGeometry(radius, 6, 4), "#ffffff"),
  ]);
  const dots = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.9, depthWrite: false }), count);
  dots.name = "aim-dots";
  dots.frustumCulled = false;
  dots.renderOrder = 5;
  dots.count = 0;
  return dots;
}

export function aimRing(): THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial> {
  const flat = (from: number, to: number, color: string) => painted(new THREE.RingGeometry(from, to, 28).rotateX(-Math.PI / 2), color);
  const geo = mergeGeometries([flat(0.17, 0.21, RIM), flat(0.21, 0.28, "#ffffff"), flat(0.28, 0.32, RIM)]);
  const ring = new THREE.Mesh(
    geo,
    new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide }),
  );
  ring.name = "aim-ring";
  ring.renderOrder = 5;
  return ring;
}
