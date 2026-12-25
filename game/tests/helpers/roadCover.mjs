const CELL = 8;
const key = (x, z) => `${Math.floor(x / CELL)},${Math.floor(z / CELL)}`;

/** Answers whether a drawn main road, street or service road covers a point. */
export function roadCover(group) {
  const cells = new Map();
  let triangles = 0;
  for (const mesh of group.children) {
    if (mesh.name !== "roads") continue;
    const p = mesh.geometry.getAttribute("position").array,
      kind = mesh.geometry.getAttribute("aR").array,
      index = mesh.geometry.getIndex().array;
    for (let i = 0; i < index.length; i += 3) {
      const ids = [index[i], index[i + 1], index[i + 2]];
      if (ids.some((v) => kind[v * 4 + 2] >= 2.95)) continue;
      triangles++;
      const t = ids.flatMap((v) => [p[v * 3], p[v * 3 + 2]]);
      const xs = [t[0], t[2], t[4]],
        zs = [t[1], t[3], t[5]];
      for (let cx = Math.floor(Math.min(...xs) / CELL); cx <= Math.floor(Math.max(...xs) / CELL); cx++)
        for (let cz = Math.floor(Math.min(...zs) / CELL); cz <= Math.floor(Math.max(...zs) / CELL); cz++) {
          const k = `${cx},${cz}`;
          if (!cells.has(k)) cells.set(k, []);
          cells.get(k).push(t);
        }
    }
  }
  const covers = (x, z) =>
    (cells.get(key(x, z)) ?? []).some(([ax, az, bx, bz, cx, cz]) => {
      const a = (bx - ax) * (z - az) - (bz - az) * (x - ax),
        b = (cx - bx) * (z - bz) - (cz - bz) * (x - bx),
        c = (ax - cx) * (z - cz) - (az - cz) * (x - cx);
      return (a >= 0 && b >= 0 && c >= 0) || (a <= 0 && b <= 0 && c <= 0);
    });
  const depth = (x, z) => {
    if (!covers(x, z)) return 0;
    for (let r = 0.1; r < 4; r += 0.1)
      for (let a = 0; a < 16; a++) if (!covers(x + Math.cos((a * Math.PI) / 8) * r, z + Math.sin((a * Math.PI) / 8) * r)) return Math.round(r * 10) / 10;
    return 4;
  };
  return { triangles, covers, depth };
}

export const edgePoints = (pts, step = 0.5) =>
  pts.flatMap(([x, z], i) => {
    const [ex, ez] = pts[(i + 1) % pts.length];
    const n = Math.max(1, Math.ceil(Math.hypot(ex - x, ez - z) / step));
    return Array.from({ length: n }, (_, k) => [x + ((ex - x) * k) / n, z + ((ez - z) * k) / n]);
  });

export const porchPoints = (d) => {
  const at = (s, o) => [d.x - d.nz * s + d.nx * (o - 0.4), d.z + d.nx * s + d.nz * (o - 0.4)];
  const { half, out } = d.porch;
  return edgePoints([at(-half, 0), at(half, 0), at(half, out), at(-half, out)]);
};
