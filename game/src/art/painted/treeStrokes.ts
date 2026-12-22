import * as THREE from "three";

/** Collects a tree's strokes: each faces outward from the trunk, `up` of the way towards the sky, so light rolls over the crown. */
export function treeStrokes() {
  const pos: number[] = [],
    nor: number[] = [],
    col: number[] = [];
  const n = new THREE.Vector3();
  const put = (p: number[], c: THREE.Color, up: number) => {
    pos.push(p[0], p[1], p[2]);
    n.set(p[0], 0, p[2])
      .normalize()
      .multiplyScalar(1 - up);
    n.y += up;
    n.normalize();
    nor.push(n.x, n.y, n.z);
    col.push(c.r, c.g, c.b);
  };
  const tri = (a: number[], b: number[], c: number[], ca: THREE.Color, cb: THREE.Color, cc: THREE.Color, up: number) => {
    put(a, ca, up);
    put(b, cb, up);
    put(c, cc, up);
  };
  const done = (): THREE.BufferGeometry => {
    const out = new THREE.BufferGeometry();
    out.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    out.setAttribute("normal", new THREE.Float32BufferAttribute(nor, 3));
    out.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    out.computeBoundingSphere();
    return out;
  };
  return { tri, done };
}
