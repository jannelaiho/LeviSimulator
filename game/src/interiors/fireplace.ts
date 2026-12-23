import { flameMesh } from "../world/flame";
import { wpos, type Ctx } from "./buildKit";
import type { Prop } from "./layoutTypes";
import type { Finish } from "./surfaces";

const STONE: Finish = { surface: "plaster" };
const PLAIN: Finish = { surface: "none" };
const STONES = ["#8a8580", "#6f6a66", "#9c968f", "#7c7670"];
/** Along the fire, in towards the chimney, half its width, height, and its place in its own flicker (below 0: no wind indoors). */
const FLAMES = [
  [-0.12, -0.04, 0.17, 0.42, -0.9],
  [0.13, -0.05, 0.19, 0.55, -0.35],
] as const;

function burn(c: Ctx, p: Prop): void {
  for (const [along, deep, r, h, seed] of FLAMES) {
    const flame = flameMesh(r, h, seed);
    const [x, z] = wpos(p, along, deep);
    flame.position.set(x, 0.1, z);
    flame.renderOrder = 1; // before the glass of the room, which is 2
    c.root.add(flame);
    c.geos.push(flame.geometry);
  }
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
