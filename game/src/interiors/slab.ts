import * as THREE from "three";

type Outline = readonly (readonly [number, number])[];

/** A flat piece cut to an outline (x, y; anticlockwise, bulging outwards all round), `thick` deep with its front at z 0 facing -z. */
export function slab(outline: Outline, thick: number): THREE.BufferGeometry {
  const spots: number[] = [];
  const normals: number[] = [];
  const faces: number[] = [];
  const put = (x: number, y: number, z: number, nx: number, ny: number, nz: number) => {
    spots.push(x, y, z);
    normals.push(nx, ny, nz);
  };
  const n = outline.length;
  for (const [x, y] of outline) put(x, y, 0, 0, 0, -1);
  for (const [x, y] of outline) put(x, y, thick, 0, 0, 1);
  for (let i = 1; i < n - 1; i++) faces.push(0, i + 1, i, n, n + i, n + i + 1);
  outline.forEach(([x, y], i) => {
    const [x1, y1] = outline[(i + 1) % n];
    const run = Math.hypot(x1 - x, y1 - y);
    const nx = (y1 - y) / run;
    const ny = (x - x1) / run;
    const at = spots.length / 3;
    put(x, y, 0, nx, ny, 0);
    put(x1, y1, 0, nx, ny, 0);
    put(x1, y1, thick, nx, ny, 0);
    put(x, y, thick, nx, ny, 0);
    faces.push(at, at + 1, at + 2, at, at + 2, at + 3);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(spots, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  g.setIndex(faces);
  return g;
}

/** A corner at a time, anticlockwise from the bottom right; `rx` and `ry` are how far the rounding reaches along each side. */
export function roundedBox(w: number, h: number, rx: number, ry: number, steps = 3): Outline {
  const out: [number, number][] = [];
  const corners = [
    [w / 2 - rx, ry, -Math.PI / 2],
    [w / 2 - rx, h - ry, 0],
    [-w / 2 + rx, h - ry, Math.PI / 2],
    [-w / 2 + rx, ry, Math.PI],
  ];
  for (const [x, y, from] of corners)
    for (let i = 0; i <= steps; i++) {
      const a = from + (i / steps) * (Math.PI / 2);
      const spot: [number, number] = [x + Math.cos(a) * rx, y + Math.sin(a) * ry];
      const last = out.at(-1);
      if (!last || Math.hypot(last[0] - spot[0], last[1] - spot[1]) > 1e-6) out.push(spot);
    }
  return out;
}
