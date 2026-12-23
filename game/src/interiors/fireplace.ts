import * as THREE from "three";
import { wpos, type Ctx } from "./buildKit";
import type { Prop } from "./layoutTypes";
import type { Finish } from "./surfaces";

const STONE: Finish = { surface: "plaster" };
const PLAIN: Finish = { surface: "none" };
const STONES = ["#8a8580", "#6f6a66", "#9c968f", "#7c7670"];
const TONGUE = [
  [0.02, 0],
  [0.075, 0.07],
  [0.09, 0.15],
  [0.07, 0.26],
  [0.035, 0.38],
  [0.001, 0.5],
] as const;
/** Along the fire, in towards the chimney, height, width, and how far into its own flicker it starts. */
const TONGUES = {
  outer: [
    [-0.24, 0.1, 0.72, 1.05, 0],
    [-0.06, 0.12, 1.1, 1.35, 2.1],
    [0.15, 0.1, 0.88, 1.15, 4.4],
  ],
  inner: [
    [-0.13, 0.02, 0.62, 0.7, 1.2],
    [0.08, 0.02, 0.74, 0.75, 3.3],
  ],
} as const;

/** One lick of flame: round at the foot, its tip bent aside. */
function tongueShape(): THREE.BufferGeometry {
  const g = new THREE.LatheGeometry(
    TONGUE.map(([r, y]) => new THREE.Vector2(r, y)),
    7,
  );
  const pos = g.getAttribute("position");
  for (let i = 0; i < pos.count; i++) pos.setX(i, pos.getX(i) + 0.35 * pos.getY(i) ** 2);
  return g;
}

function burn(c: Ctx, p: Prop): void {
  const g = tongueShape();
  c.geos.push(g);
  const flames: { mesh: THREE.Mesh; high: number; start: number }[] = [];
  for (const [kind, color] of [
    ["outer", "#f0641e"],
    ["inner", "#ffc050"],
  ] as const) {
    const m = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
    c.materials.push(m);
    TONGUES[kind].forEach(([along, deep, high, wide, start], i) => {
      const mesh = new THREE.Mesh(g, m);
      const [x, z] = wpos(p, along, deep);
      mesh.position.set(x, 0.13, z);
      mesh.rotation.y = (p.yaw ?? 0) + (i % 2 ? Math.PI : 0);
      mesh.scale.set(wide, high, wide);
      c.root.add(mesh);
      flames.push({ mesh, high, start });
    });
  }
  c.anims.push(({ t }) => {
    for (const { mesh, high, start } of flames) {
      mesh.scale.y = high * (1 + 0.16 * Math.sin(t * 6.1 + start) + 0.1 * Math.sin(t * 9.7 + start * 2));
      mesh.rotation.z = 0.13 * Math.sin(t * 3.3 + start) + 0.06 * Math.sin(t * 7.9 + start * 3);
    }
  });
}

export function fireplace(c: Ctx, p: Prop): void {
  const b = c.b;
  b.push(p.x, 0, p.z, p.yaw);
  b.as(STONE, () => {
    for (let y = 0; y < 1.3; y += 0.22)
      for (let x = -0.9; x < 0.9; x += 0.3) {
        if (y < 0.85 && Math.abs(x + 0.15) < 0.5) continue;
        b.box(x + 0.15 + ((y * 10) % 2 ? 0.07 : 0), y, 0.1, 0.29, 0.21, 0.7, c.r.pick(STONES));
      }
    b.box(0, 1.42, 0.3, 1.1, 2.0, 0.4, "#77716b");
    b.box(0, 0, -0.1, 1.6, 0.06, 0.5, "#6f6a66");
  });
  b.box(0, 1.3, 0.05, 2.0, 0.12, 0.85, "#4a2e1a");
  b.as(PLAIN, () => {
    b.box(0, 0.01, 0.26, 1.34, 0.9, 0.3, "#141010");
    b.rod([-0.4, 0.11, 0.04], [0.32, 0.11, -0.01], 0.055, "#2a201a", 8);
    b.rod([-0.3, 0.12, -0.08], [0.4, 0.13, -0.05], 0.05, "#d9d2c2", 8);
    for (const [x, y, wide] of [
      [-0.21, 0.135, 0.07],
      [-0.06, 0.115, 0.035],
      [0.09, 0.14, 0.05],
      [0.17, 0.11, 0.03],
      [0.31, 0.135, 0.06],
    ])
      b.box(x, y, -0.121, wide, 0.007, 0.03, "#2a201a");
    b.cyl(-0.7, 1.42, 0, 0.03, 0.15, "#f4f0e0", 6);
    b.cyl(0.7, 1.42, 0, 0.03, 0.2, "#f4f0e0", 6);
  });
  for (const [x, z, r] of [
    [-0.26, 0.07, 0.06],
    [-0.1, 0.02, 0.05],
    [0.06, 0.08, 0.07],
    [0.22, 0.03, 0.055],
  ])
    b.sphere(x, 0.09, z, r, "#ff5a1a", 6, "glow", 0.7);
  b.box(0.25, 1.42, 0, 0.18, 0.1, 0.06, "#8a6a4a");
  b.pop();
  burn(c, p);
}
