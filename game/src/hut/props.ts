import * as THREE from "three";
import { artMaterial } from "../art/hooks";
import type { Ctx } from "../interiors/buildKit";
import type { Prop } from "../interiors/layoutTypes";
import type { Finish } from "../interiors/surfaces";
import type { GeoBag } from "../interiors/geo";

const IRON: Finish = { surface: "none" };
const WOOL: Finish = { surface: "wool" };
const LOGS = ["#a9825a", "#b8946b", "#97714c", "#c2a27c"] as const;
const END = "#d9bd93";
const ROW = 4;

export function firewood(b: GeoBag, n: number, x0: number, y0: number, z: number, long: number): void {
  for (let i = 0; i < n; i++) {
    const row = Math.floor(i / ROW);
    const x = x0 + ((i % ROW) + (row % 2 ? 0.5 : 0)) * 0.13;
    const y = y0 + row * 0.1;
    b.cyl(x, y + 0.055, z - long / 2, 0.066, long, LOGS[(i * 7) % LOGS.length], 5, "solid", 1, Math.PI / 2);
    b.cyl(x, y + 0.055, z - long / 2 - 0.004, 0.052, 0.006, END, 5, "solid", 1, Math.PI / 2);
  }
}

function flames(c: Ctx, p: Prop, x: number, y: number, z: number): void {
  const g = new THREE.ConeGeometry(0.06, 0.24, 5).translate(0, 0.12, 0);
  const m = new THREE.MeshBasicMaterial({ color: "#ff9a3a", transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false });
  artMaterial("sparks", m);
  c.geos.push(g);
  c.materials.push(m);
  const holder = new THREE.Group();
  holder.position.set(p.x, 0, p.z);
  holder.rotation.y = p.yaw ?? 0;
  c.root.add(holder);
  for (let i = 0; i < 3; i++) {
    const cone = new THREE.Mesh(g, m);
    cone.position.set(x + (i - 1) * 0.08, y, z);
    holder.add(cone);
    c.anims.push(({ t }) => cone.scale.setY(0.8 + 0.35 * Math.sin(t * 9 + i * 2.1) * Math.sin(t * 5.3 + i)));
  }
}

export const HUT_PROPS: Record<string, (c: Ctx, p: Prop) => void> = {
  hutPlatform(c, p) {
    const { b } = c;
    const w = p.w ?? 4;
    const d = p.d ?? 1;
    const h = p.h ?? 0.5;
    const boards = 5;
    for (let i = 0; i < boards; i++) b.box(p.x, h - 0.05, p.z - d / 2 + ((i + 0.5) * d) / boards, w, 0.05, d / boards - 0.012, i % 2 ? "#9a7d5d" : "#a58765");
    b.box(p.x, 0, p.z + d / 2 - 0.12, w, h - 0.05, 0.05, "#5f4a36");
    b.as(WOOL, () => {
      b.box(p.x - 1.35, h, p.z - 0.05, 0.85, 0.035, 0.8, "#8f867a", "solid", 0, 0.12);
      b.box(p.x - 1.3, h + 0.012, p.z - 0.08, 0.5, 0.035, 0.55, "#c9c2b4", "solid", 0, 0.12);
      b.box(p.x + 1.65, h, p.z - 0.2, 0.6, 0.16, 0.42, "#4d5a4a");
      b.box(p.x + 1.65, h + 0.165, p.z - 0.2, 0.6, 0.02, 0.1, "#c9bfa4");
    });
  },
  hutStove(c, p) {
    const { b } = c;
    const lit = p.s === "lit";
    const h = p.h ?? 2.2;
    b.push(p.x, 0, p.z, p.yaw);
    b.as({ surface: "plaster" }, () => b.box(0, 0, 0, 0.8, 0.04, 0.95, "#77736d"));
    b.as(IRON, () => {
      for (const [x, z] of [
        [-0.17, -0.24],
        [0.17, -0.24],
        [-0.17, 0.24],
        [0.17, 0.24],
      ])
        b.box(x, 0.04, z, 0.04, 0.16, 0.04, "#1d1d20");
      b.box(0, 0.2, 0, 0.42, 0.4, 0.62, "#2a2a2e");
      b.box(0, 0.6, 0, 0.48, 0.035, 0.68, "#38383d");
      b.box(0, 0.27, -0.32, 0.3, 0.22, 0.02, lit ? "#1a1411" : "#141416");
      b.box(0.17, 0.36, -0.34, 0.02, 0.07, 0.03, "#b08a4a");
      b.cyl(0, 0.63, 0.18, 0.065, h - 0.6, "#2f2f33", 8);
      b.cyl(0, 1.25, 0.18, 0.074, 0.03, "#4a4a50", 8);
      b.cyl(0, 0.635, -0.1, 0.1, 0.13, "#2c4a6b", 10, "solid", 0.85);
      b.cyl(0, 0.765, -0.1, 0.06, 0.02, "#23394f", 8);
      b.boxC(-0.13, 0.71, -0.1, 0.09, 0.02, 0.02, "#2c4a6b", "solid", 0, 0, -0.7);
      b.box(0, 0.86, -0.1, 0.15, 0.012, 0.012, "#1d1d20");
    });
    if (lit) b.box(0, 0.29, -0.334, 0.24, 0.05, 0.006, "#ff6a1e", "glow");
    b.pop();
    if (lit) flames(c, p, 0, 0.31, -0.35);
  },
  hutWoodBox(c, p) {
    const { b } = c;
    b.push(p.x, 0, p.z, p.yaw);
    b.box(0, 0, 0.22, 0.8, 0.5, 0.03, "#6d543b");
    b.box(0, 0, -0.22, 0.8, 0.22, 0.03, "#7a5f43");
    for (const s of [-1, 1]) b.box(s * 0.39, 0, 0, 0.03, 0.4, 0.44, "#6d543b");
    firewood(b, p.n ?? 0, -0.27, 0.02, 0.2, 0.38);
    b.pop();
  },
  hutTable(c, p) {
    const { b } = c;
    b.push(p.x, 0, p.z, p.yaw);
    for (const x of [-0.38, 0.38]) for (const z of [-0.2, 0.22]) b.box(x, 0, z, 0.05, 0.7, 0.05, "#5f4a36");
    b.box(0, 0.7, 0, 0.9, 0.04, 0.55, "#8f7253");
    b.as(IRON, () => {
      b.box(-0.1, 0.742, -0.03, 0.44, 0.012, 0.3, "#27435e");
      for (const s of [-1, 1]) b.boxC(-0.1 + s * 0.1, 0.762, -0.03, 0.19, 0.014, 0.27, "#e9e4d2", "solid", 0, 0, s * 0.06);
      for (let i = 0; i < 5; i++)
        for (const s of [-1, 1]) b.boxC(-0.1 + s * 0.1, 0.771, -0.12 + i * 0.04, 0.13, 0.002, 0.004, "#4a5b86", "solid", 0, 0, s * 0.06);
      b.cyl(0.18, 0.75, -0.1, 0.008, 0.15, "#d0a12c", 6, "solid", 1, Math.PI / 2);
      b.cyl(0.32, 0.74, 0.12, 0.045, 0.02, "#8d8f92", 9);
      b.cyl(0.32, 0.755, 0.12, 0.02, 0.09, "#ece5d0", 7);
    });
    if (p.s === "lit") b.sphere(0.32, 0.87, 0.12, 0.015, "#ffc060", 5, "glow", 1.8);
    b.pop();
  },
  hutLine(c, p) {
    const { b } = c;
    const y = p.y ?? 2;
    const w = p.w ?? 1.6;
    b.as(WOOL, () => {
      b.box(p.x, y, p.z, w, 0.008, 0.008, "#c9bfa4");
      for (const [i, colour] of ["#8c3a30", "#8c3a30", "#d8d2c2"].entries()) {
        const x = p.x - w * 0.3 + i * 0.2;
        b.box(x, y - 0.27, p.z, 0.09, 0.27, 0.03, colour);
        b.box(x, y - 0.3, p.z - 0.05, 0.09, 0.07, 0.13, i < 2 ? "#e4dcc8" : "#7d8791");
      }
    });
  },
  hutBroom(c, p) {
    const { b } = c;
    b.cyl(p.x, 0.25, p.z, 0.014, 1.15, "#a58765", 6, "solid", 1, 0, 0.05);
    b.cyl(p.x, 0, p.z, 0.1, 0.34, "#5a4330", 8, "solid", 0.3);
  },
};
