const PLANE_GAP_M = 5e-4;
const CELL_M = 0.25;
const CRACK_M = 0.02;
const NEAR_FLOOR_M = 1.2;
const OUTER_WALL_M = 0.11;

const cross2 = (a, b, p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);

function sharedArea(a, b) {
  let poly = a;
  for (let i = 0; i < 3 && poly.length; i++) {
    const from = b[i];
    const to = b[(i + 1) % 3];
    const next = [];
    for (let k = 0; k < poly.length; k++) {
      const p = poly[k];
      const q = poly[(k + 1) % poly.length];
      const dp = cross2(from, to, p);
      const dq = cross2(from, to, q);
      if (dp >= 0) next.push(p);
      if (dp >= 0 !== dq >= 0) next.push([p[0] + ((q[0] - p[0]) * dp) / (dp - dq), p[1] + ((q[1] - p[1]) * dp) / (dp - dq)]);
    }
    poly = next;
  }
  return poly;
}

const areaOf = (poly) => poly.reduce((sum, p, i) => sum + p[0] * poly[(i + 1) % poly.length][1] - p[1] * poly[(i + 1) % poly.length][0], 0) / 2;

function spotsIn(poly) {
  const mid = [0, 1].map((k) => poly.reduce((sum, p) => sum + p[k], 0) / poly.length);
  return [mid, ...[0.45, 0.9].flatMap((t) => poly.map((p, i) => [0, 1].map((k) => mid[k] + ((p[k] + poly[(i + 1) % poly.length][k]) / 2 - mid[k]) * t)))];
}

/** Every flat face of a built room, in room metres. */
function facesOf(THREE, root) {
  const faces = [];
  const v = [0, 1, 2].map(() => new THREE.Vector3());
  const ab = new THREE.Vector3();
  const ac = new THREE.Vector3();
  const paint = new THREE.Color();
  const placed = new THREE.Matrix4();
  root.updateMatrixWorld(true);
  root.traverseVisible((o) => {
    if (!o.isMesh) return;
    const m = Array.isArray(o.material) ? o.material[0] : o.material;
    if (m.polygonOffset || m.transparent || m.blending === THREE.AdditiveBlending) return;
    const { position, color } = o.geometry.attributes;
    const index = o.geometry.index;
    const corners = index?.count ?? position.count;
    for (let copy = 0; copy < (o.isInstancedMesh ? o.count : 1); copy++) {
      placed.copy(o.matrixWorld);
      if (o.isInstancedMesh) {
        o.getMatrixAt(copy, placed);
        placed.premultiply(o.matrixWorld);
      }
      for (let i = 0; i < corners; i += 3) {
        const at = [0, 1, 2].map((k) => (index ? index.getX(i + k) : i + k));
        at.forEach((q, k) => v[k].fromBufferAttribute(position, q).applyMatrix4(placed));
        const n = ab.subVectors(v[1], v[0]).cross(ac.subVectors(v[2], v[0]));
        if (n.length() < 1e-8) continue;
        n.normalize();
        paint.copy(m.color ?? paint.setScalar(1));
        if (color) paint.multiply(new THREE.Color(color.getX(at[0]), color.getY(at[0]), color.getZ(at[0])));
        if (o.isInstancedMesh && o.instanceColor) paint.fromArray(o.instanceColor.array, copy * 3);
        faces.push({
          n: n.toArray(),
          v: v.map((p) => p.toArray()),
          paint: m.map ? `picture ${m.id}` : paint.getHexString(),
          closed: o.name.startsWith("interior-"),
        });
      }
    }
  });
  return faces;
}

const contrast = (a, b) => {
  if (a.startsWith("picture") || b.startsWith("picture")) return a === b ? 0 : 255;
  return Math.max(...[0, 2, 4].map((i) => Math.abs(parseInt(a.slice(i, i + 2), 16) - parseInt(b.slice(i, i + 2), 16))));
};

/** Columns of closed faces along one axis, to tell whether a spot is inside something solid. */
function columnsAlong(faces, axis) {
  const [u, w] = [0, 1, 2].filter((k) => k !== axis);
  const cells = new Map();
  for (const f of faces) {
    if (!f.closed || Math.abs(f.n[axis]) < 1e-4) continue;
    const [u0, u1] = [Math.min(...f.v.map((p) => p[u])), Math.max(...f.v.map((p) => p[u]))];
    const [w0, w1] = [Math.min(...f.v.map((p) => p[w])), Math.max(...f.v.map((p) => p[w]))];
    for (let i = Math.floor(u0 / CELL_M); i <= Math.floor(u1 / CELL_M); i++)
      for (let j = Math.floor(w0 / CELL_M); j <= Math.floor(w1 / CELL_M); j++) {
        const key = i * 100003 + j;
        if (!cells.has(key)) cells.set(key, []);
        cells.get(key).push(f);
      }
  }
  return (p) => cells.get(Math.floor(p[u] / CELL_M) * 100003 + Math.floor(p[w] / CELL_M)) ?? [];
}

function hidden(p, axis, sign, faces) {
  const [u, w] = [0, 1, 2].filter((k) => k !== axis);
  let depth = 0;
  for (const f of faces) {
    const [a, b, c] = f.v.map((q) => [q[u], q[w]]);
    const at = [p[u] + 1.3e-5, p[w] + 0.7e-5];
    const side = [cross2(a, b, at), cross2(b, c, at), cross2(c, a, at)];
    if (!side.every((s) => s >= 0) && !side.every((s) => s <= 0)) continue;
    const hit = f.v[0][axis] - (f.n[u] * (at[0] - a[0]) + f.n[w] * (at[1] - a[1])) / f.n[axis];
    const away = (hit - p[axis]) * sign;
    if (away <= PLANE_GAP_M * 1.5) continue;
    const back = f.n[axis] * sign > 0;
    if (!back && away < CRACK_M) return true;
    depth += back ? 1 : -1;
  }
  return depth > 0;
}

/**
 * Differently coloured faces that lie in the same plane and look the same way, where somebody in the room can see them.
 * The graphics card picks one of them anew in every picture, so they flicker when the camera moves.
 */
export function overlaps(THREE, root, rooms, { minContrast = 20 } = {}) {
  const faces = facesOf(THREE, root);
  const columns = [0, 1, 2].map((axis) => columnsAlong(faces, axis));
  const planes = new Map();
  for (const f of faces) {
    const key = f.n.map((q) => Math.round(q * 500) + 0).join();
    if (!planes.has(key)) planes.set(key, []);
    planes.get(key).push(f);
  }
  const inRoom = ([x, y, z]) =>
    rooms.some(
      (r) => x > r.x0 - OUTER_WALL_M && x < r.x1 + OUTER_WALL_M && z > r.z0 - OUTER_WALL_M && z < r.z1 + OUTER_WALL_M && y < (r.outdoor ? 9 : r.h + 0.01),
    );
  const found = new Map();
  for (const group of planes.values()) {
    const n = group[0].n;
    const axis = [0, 1, 2].reduce((best, k) => (Math.abs(n[k]) > Math.abs(n[best]) ? k : best), 0);
    const sign = Math.sign(n[axis]);
    const right = new THREE.Vector3(...(axis === 1 ? [1, 0, 0] : [0, 1, 0])).cross(new THREE.Vector3(...n)).normalize();
    const up = new THREE.Vector3(...n).cross(right);
    const flat = group.map((f) => {
      const p = f.v.map((q) => [q[0] * right.x + q[1] * right.y + q[2] * right.z, q[0] * up.x + q[1] * up.y + q[2] * up.z]);
      const at = f.v[0][0] * n[0] + f.v[0][1] * n[1] + f.v[0][2] * n[2];
      return {
        f,
        p,
        at,
        x0: Math.min(p[0][0], p[1][0], p[2][0]),
        x1: Math.max(p[0][0], p[1][0], p[2][0]),
        y0: Math.min(p[0][1], p[1][1], p[2][1]),
        y1: Math.max(p[0][1], p[1][1], p[2][1]),
      };
    });
    flat.sort((a, b) => a.at - b.at);
    for (let i = 0; i < flat.length; i++)
      for (let j = i + 1; j < flat.length && flat[j].at - flat[i].at < PLANE_GAP_M; j++) {
        const [a, b] = [flat[i], flat[j]];
        if (a.x0 >= b.x1 || b.x0 >= a.x1 || a.y0 >= b.y1 || b.y0 >= a.y1) continue;
        if (contrast(a.f.paint, b.f.paint) < minContrast) continue;
        const poly = sharedArea(a.p, b.p);
        const cm2 = poly.length > 2 ? areaOf(poly) * 1e4 : 0;
        if (cm2 < 0.5) continue;
        const spots = spotsIn(poly).map(([x, y]) => [0, 1, 2].map((k) => right.getComponent(k) * x + up.getComponent(k) * y + n[k] * b.at));
        const seen = spots.filter((p) => inRoom(p) && !(n[1] < -0.5 && p[1] < NEAR_FLOOR_M) && !hidden(p, axis, sign, columns[axis](p)));
        if (!seen.length) continue;
        const key = `${n.map((q) => q.toFixed(2)).join(" ")} ${b.at.toFixed(3)} ${[a.f.paint, b.f.paint].sort().join("/")}`;
        const entry = found.get(key) ?? { cm2: 0, at: seen[0], facing: n, paints: [a.f.paint, b.f.paint] };
        entry.cm2 += (cm2 * seen.length) / spots.length;
        found.set(key, entry);
      }
  }
  return [...found.values()].sort((a, b) => b.cm2 - a.cm2);
}
