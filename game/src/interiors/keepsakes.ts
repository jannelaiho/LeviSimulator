import type { Prop } from "./layoutTypes";
import { plane, wpos, type Ctx } from "./buildKit";
import { DINING_KEEPSAKES } from "./keepsakesDining";
import { QUICK_KEEPSAKES } from "./keepsakesQuick";
import { STAY_KEEPSAKES } from "./keepsakesStay";
import type { Finish } from "./surfaces";
import { noticeTexture, portraitRow } from "./keepsakeArt";

type Draw = (c: Ctx, p: Prop) => void;

const PLAIN: Finish = { surface: "none" };
const SACKING: Finish = { surface: "weave" };
const COPPER = "#c06a35";
const COPPER_DARK = "#8a4522";
const SKI_PAINTS = ["#b5382c", "#e6dfcd", "#2f5f86", "#d9a233", "#3f6b4f", "#7c4a2a", "#24272b", "#cfd3cf"];

const inFrame = (c: Ctx, p: Prop, y: number, draw: () => void): void => {
  c.b.push(p.x, y, p.z, p.yaw);
  draw();
  c.b.pop();
};

/** Two copper kettles as wide as a fireplace. A pipe goes up and along the ceiling to the taps at `w`, `d` (metres from the kettles, room axes). */
const kettles: Draw = (c, p) => {
  const b = c.b;
  const top = p.h ?? 3.4;
  b.as(PLAIN, () => {
    inFrame(c, p, 0, () => {
      b.box(0, 0, 0, 1.9, 0.35, 0.95, "#8d4a38");
      for (const s of [-1, 1]) {
        const x = s * 0.47;
        b.cyl(x, 0.35, 0, 0.43, 1.15, COPPER, 18);
        for (const y of [0.42, 1.42]) b.cyl(x, y, 0, 0.445, 0.05, "#d9b35a", 18);
        b.cyl(x, 1.5, 0, 0.43, 0.42, COPPER, 18, "solid", 0.28);
        b.cyl(x, 1.9, 0, 0.11, top - 1.9, COPPER_DARK, 10);
        b.cyl(x, 1.0, -0.4, 0.12, 0.07, "#d9b35a", 12, "solid", 1, -Math.PI / 2);
        b.cyl(x, 1.0, -0.45, 0.085, 0.04, "#ffcf70", 12, "glow", 1, -Math.PI / 2);
      }
      b.box(0, 0.6, -0.47, 0.06, 0.06, 0.06, "#d9b35a");
    });
    const run = p.w ?? 0,
      side = p.d ?? 0;
    const y = top - 0.34;
    for (const [i, dy] of [0, 0.1].entries()) {
      const z = p.z + side + i * 0.12;
      b.boxC(p.x, y + dy, p.z + side / 2, 0.06, 0.06, Math.abs(side), COPPER);
      b.boxC(p.x + run / 2, y + dy, z, run, 0.06, 0.06, COPPER);
      b.box(p.x + run + i * 0.12, 1.5, z, 0.06, y + dy - 1.5, 0.06, COPPER);
    }
  });
};

/** Silver cups in a row, `w` metres of them: always second place. */
const cups: Draw = (c, p) => {
  const b = c.b;
  const w = p.w ?? 2;
  const n = Math.floor(w / 0.3);
  b.as(PLAIN, () =>
    inFrame(c, p, p.y ?? 2.4, () => {
      for (let i = 0; i < n; i++) {
        const x = -w / 2 + (i + 0.5) * (w / n);
        const k = [1.5, 1.05, 1.9, 1.3, 1.65][i % 5];
        const metal = i % 4 === 2 ? "#aeb8be" : "#d3d9dc";
        b.box(x, 0, 0, 0.11 * k, 0.06, 0.11 * k, "#2c2420");
        b.cyl(x, 0.06, 0, 0.018, 0.09 * k, metal, 6);
        b.cyl(x, 0.06 + 0.08 * k, 0, 0.045 * k, 0.15 * k, metal, 10, "solid", 1.5);
        for (const s of [-1, 1]) b.boxC(x + s * 0.085 * k, 0.06 + 0.17 * k, 0, 0.025, 0.09 * k, 0.02, metal);
      }
    }),
  );
};

/** One picture holds a whole row of framed regulars. `n` picks which of them, `s` names the one who is not there. */
const portraits: Draw = (c, p) => {
  const w = p.w ?? 3,
    h = p.h ?? 0.62;
  const [x, z] = wpos(p, 0, -0.02);
  plane(c, portraitRow(Math.max(1, Math.round(w / (h * 0.86))), p.n ?? 0, p.s), x, p.y ?? 2.9, z, p.yaw ?? 0, w, h, { transparent: true });
};

/** Words on a board, one line for each part between "|". */
const notice: Draw = (c, p) => {
  const w = p.w ?? 1.6,
    h = p.h ?? 0.8;
  const [x, z] = wpos(p, 0, -0.02);
  plane(c, noticeTexture((p.s ?? "").split("|"), p.c ?? "#3a2416", p.c2 ?? "#e8dcc0", w / h), x, p.y ?? 2, z, p.yaw ?? 0, w, h);
};

/** A sack full of light on a rope from the beams. */
const lightSack: Draw = (c, p) => {
  const b = c.b;
  const top = p.h ?? 3.2,
    y = p.y ?? 2.35;
  b.box(p.x, y + 0.3, p.z, 0.025, top - y - 0.3, 0.025, "#8a7a5c");
  b.as(SACKING, () => {
    b.cyl(p.x, y - 0.32, p.z, 0.25, 0.42, "#b39b70", 9, "solid", 0.86);
    b.cyl(p.x, y + 0.1, p.z, 0.215, 0.12, "#a48b60", 9, "solid", 0.5);
    b.cyl(p.x, y + 0.24, p.z, 0.11, 0.1, "#b39b70", 9, "solid", 1.6);
  });
  b.sphere(p.x, y - 0.33, p.z, 0.25, "#b39b70", 9, "solid", 0.45);
  b.cyl(p.x, y + 0.2, p.z, 0.115, 0.05, "#8a3b2c", 9);
  b.cyl(p.x, y + 0.335, p.z, 0.15, 0.03, "#ffe9a6", 9, "glow");
  b.sphere(p.x, y + 0.36, p.z, 0.1, "#fff3c4", 8, "glow", 0.8);
};

/** Old skis stood side by side like the ski fences of the village yards. Every fifth one is broken. */
const skiFence: Draw = (c, p) => {
  const b = c.b;
  const w = p.w ?? 3,
    h = p.h ?? 1.9;
  const n = Math.floor(w / 0.115);
  inFrame(c, p, p.y ?? 0.1, () => {
    b.as(PLAIN, () => {
      for (let i = 0; i < n; i++) {
        const x = -w / 2 + (i + 0.5) * (w / n);
        const paint = SKI_PAINTS[(i * 5 + (i >> 2) * 3) % SKI_PAINTS.length];
        const tall = h * (0.9 + 0.1 * ((i * 7) % 4) * 0.33);
        if (i % 5 === 3 && h > 1.2) {
          b.box(x, 0, -0.02, 0.085, tall * 0.62, 0.022, paint);
          b.boxC(x + 0.03, tall * 0.62 + 0.03, -0.03, 0.05, 0.12, 0.018, "#e2c48f", "solid", 0, 0, 0.35);
          continue;
        }
        b.box(x, 0, -0.02, 0.085, tall - 0.12, 0.022, paint);
        b.boxC(x, tall - 0.07, -0.045, 0.07, 0.16, 0.02, paint, "solid", 0.42);
        if (h > 1.2 && i % 3 === 0) b.box(x, tall * 0.42, -0.04, 0.08, 0.16, 0.03, "#2b2d30");
      }
      for (const y of [0.22, 0.78]) b.box(0, h * y, 0.005, w, 0.05, 0.02, "#4a3a2c");
    });
  });
};

export const KEEPSAKES: Record<string, Draw> = {
  ...DINING_KEEPSAKES,
  ...QUICK_KEEPSAKES,
  ...STAY_KEEPSAKES,
  kettles,
  cups,
  portraits,
  notice,
  lightSack,
  skiFence,
};
