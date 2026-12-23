import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

const shared = new Map<number, THREE.MeshLambertMaterial>();

function paint(glow: number): THREE.MeshLambertMaterial {
  let m = shared.get(glow);
  if (!m) shared.set(glow, (m = new THREE.MeshLambertMaterial({ vertexColors: true, emissive: glow })));
  return m;
}

function plain(o: THREE.Object3D): o is THREE.Mesh<THREE.BufferGeometry, THREE.MeshLambertMaterial> {
  const m = (o as THREE.Mesh).material as THREE.MeshLambertMaterial | undefined;
  return !!m?.isMeshLambertMaterial && !(o as THREE.InstancedMesh).isInstancedMesh && !m.transparent && !m.map && !m.vertexColors && m.side === THREE.FrontSide;
}

/** Turns the plain coloured parts of a thing that keeps its shape into one mesh, or one for each glow: a draw call saved for every part. */
export function fuse<T extends THREE.Object3D>(root: T): T {
  root.updateWorldMatrix(false, true);
  const toRoot = root.matrixWorld.clone().invert();
  const parts: THREE.Mesh<THREE.BufferGeometry, THREE.MeshLambertMaterial>[] = [];
  root.traverse((o) => {
    if (o !== root && plain(o) && !o.children.length) parts.push(o);
  });
  if (parts.length < 2) return root;
  const byGlow = new Map<number, THREE.BufferGeometry[]>();
  for (const part of parts) {
    const from = part.geometry.index ? part.geometry.toNonIndexed() : part.geometry.clone();
    for (const k of Object.keys(from.attributes)) if (k !== "position" && k !== "normal") from.deleteAttribute(k);
    from.applyMatrix4(part.matrixWorld.clone().premultiply(toRoot));
    const { color, emissive } = part.material;
    const n = from.attributes.position.count;
    const c = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) color.toArray(c, i * 3);
    from.setAttribute("color", new THREE.BufferAttribute(c, 3));
    const glow = emissive.getHex();
    const list = byGlow.get(glow);
    if (list) list.push(from);
    else byGlow.set(glow, [from]);
    part.removeFromParent();
  }
  for (const [glow, list] of byGlow) {
    const g = mergeGeometries(list, false);
    if (!g) throw new Error("fuse: the parts do not fit together");
    const m = new THREE.Mesh(g, paint(glow));
    m.castShadow = parts[0].castShadow;
    m.receiveShadow = parts[0].receiveShadow;
    root.add(m);
  }
  return root;
}
