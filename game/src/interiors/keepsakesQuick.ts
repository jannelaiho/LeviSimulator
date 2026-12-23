import * as THREE from "three";
import { mats, plane, wpos, type Ctx } from "./buildKit";
import { GeoBag } from "./geo";
import type { Prop } from "./layoutTypes";
import type { Finish } from "./surfaces";
import { burgerMonarch, metroMap, noticeTexture, zeroDial } from "./keepsakeArt";

type Draw = (c: Ctx, p: Prop) => void;

const PLAIN: Finish = { surface: "none" };
const WOOL: Finish = { surface: "wool" };
const STONE: Finish = { surface: "plaster" };
const rim = new THREE.TorusGeometry(1, 0.07, 6, 36);
const tyre = new THREE.TorusGeometry(1, 0.34, 8, 20);

const inFrame = (c: Ctx, p: Prop, y: number, draw: () => void): void => {
  c.b.push(p.x, y, p.z, p.yaw);
  draw();
  c.b.pop();
};

const picture = (c: Ctx, p: Prop, map: THREE.Texture, off: number, w: number, h: number, transparent = false): void => {
  const [x, z] = wpos(p, 0, -off);
  plane(c, map, x, p.y ?? 1.8, z, p.yaw ?? 0, w, h, { transparent });
};

/** Something that runs along a wall for `w` metres, in at one end and out at the other. It moves along the prop's own x. */
function runner(c: Ctx, p: Prop, y: number, off: number, draw: (b: GeoBag) => void): { group: THREE.Group; place: (along: number) => void } {
  const bag = new GeoBag();
  bag.as(PLAIN, () => draw(bag));
  const group = bag.build(mats());
  group.rotation.y = p.yaw ?? 0;
  c.root.add(group);
  const yaw = p.yaw ?? 0,
    cos = Math.cos(yaw),
    sin = Math.sin(yaw);
  const place = (along: number): void => {
    group.position.set(p.x + along * cos - off * sin, y, p.z - along * sin - off * cos);
  };
  place(0);
  return { group, place };
}

const MUGS = ["#b5382c", "#e6dfcd", "#2f5f86", "#d9a233", "#3f6b4f", "#24272b", "#cfd3cf", "#b8683f", "#6d8ea0"];
/** A board of hooks with everybody's own coffee mug, `w` by `h` metres. */
const mugWall: Draw = (c, p) => {
  const b = c.b;
  const w = p.w ?? 4,
    h = p.h ?? 1.7;
  const cols = Math.floor(w / 0.27),
    rows = Math.floor(h / 0.3);
  inFrame(c, p, (p.y ?? 1.9) - h / 2, () => {
    b.box(0, -0.08, 0, w + 0.1, h + 0.12, 0.03, "#e3d3b0");
    b.as(PLAIN, () => {
      for (let j = 0; j < rows; j++)
        for (let i = 0; i < cols; i++) {
          const k = i * 7 + j * 5;
          if (k % 23 === 6) continue;
          const x = -w / 2 + (i + 0.5) * (w / cols),
            y = (j + 0.25) * (h / rows);
          const glaze = MUGS[(k + (k >> 3)) % MUGS.length],
            tall = 0.12 + 0.03 * (k % 3),
            r = 0.055 + 0.008 * (k % 2);
          b.box(x + 0.02, y + tall + 0.01, -0.04, 0.015, 0.015, 0.09, "#3c4043");
          b.cyl(x, y, -0.09, r, tall, glaze, 9, "solid", 1.08);
          b.box(x + r + 0.02, y + tall * 0.25, -0.09, 0.03, tall * 0.55, 0.02, glaze);
          if (k % 4 === 1) b.cyl(x, y + tall * 0.4, -0.09, r * 1.07, tall * 0.2, MUGS[(k + 4) % MUGS.length], 9);
        }
    });
  });
};

/** A Finnish horse that looks over its half door, with its name `s` on a plate. `n` turns the head. */
const horse: Draw = (c, p) => {
  const b = c.b;
  const coat = "#a8622f",
    mane = "#e6cf9a";
  const turn = (p.n ?? 1) * 0.22;
  inFrame(c, p, 0, () => {
    b.box(0, 0, 0, 1.5, 2.45, 0.03, "#241d18");
    for (const s of [-1, 1]) b.box(s * 0.8, 0, -0.04, 0.12, 2.5, 0.14, "#e2d8c2");
    b.box(0, 2.45, -0.04, 1.72, 0.12, 0.14, "#e2d8c2");
    for (let i = 0; i < 6; i++) b.box(-0.62 + i * 0.248, 0.08, -0.09, 0.235, 1.12, 0.05, i % 2 ? "#8f5c34" : "#83532e");
    b.box(0, 1.18, -0.1, 1.5, 0.07, 0.12, "#6b4526");
    b.as(PLAIN, () => {
      b.rod([0, 1.05, -0.12], [0, 1.78, -0.32], 0.24, coat, 9, "solid", 0.68);
      b.rod([0, 1.86, -0.24], [turn, 1.55, -0.72], 0.155, coat, 9, "solid", 0.62);
      b.sphere(turn, 1.545, -0.71, 0.1, "#d9b48c", 8);
      b.rod([turn * 0.35, 1.87, -0.42], [turn * 0.85, 1.65, -0.725], 0.035, "#f2ead8", 5);
      for (const s of [-1, 1]) {
        b.rod([s * 0.085, 1.93, -0.22], [s * 0.12, 2.1, -0.24], 0.045, coat, 5, "solid", 0.2);
        b.sphere(turn * 0.35 + s * 0.125, 1.8, -0.4, 0.028, "#1d1a18", 6);
        b.sphere(turn + s * 0.045, 1.55, -0.795, 0.016, "#5a3a28", 5);
      }
      for (let i = 0; i < 7; i++) b.box(0.12 + i * 0.014, 1.8 - i * 0.1, -0.3 + i * 0.022, 0.09, 0.17, 0.14, mane);
      b.rod([0, 1.99, -0.26], [turn * 0.4, 1.8, -0.47], 0.06, mane, 6, "solid", 0.4);
    });
  });
  const [x, z] = wpos(p, 0, -0.12);
  plane(c, noticeTexture([p.s ?? ""], "#3a2416", "#e6cf9a", 3.6), x, 0.75, z, p.yaw ?? 0, 0.72, 0.2);
};

/** One old enamel coffee pot in a lit case, watched like a crown jewel. */
const guardedPot: Draw = (c, p) => {
  const b = c.b;
  inFrame(c, p, 0, () => {
    for (let i = 0; i < 9; i++) b.box(-1.0 + i * 0.25, 0.95, 0, 0.25, 1.75, 0.03, i % 2 ? "#e9e6da" : "#2f5f86");
    b.box(0, 0.95, -0.03, 1.5, 1.44, 0.05, "#241f2c");
    b.box(0, 0.95, -0.2, 1.1, 0.12, 0.36, "#8a2f2c");
    b.box(0, 2.32, -0.2, 1.1, 0.08, 0.36, "#c9a24a");
    for (const s of [-1, 1]) b.box(s * 0.53, 1.07, -0.36, 0.03, 1.26, 0.03, "#c9a24a");
    b.box(0, 2.29, -0.2, 0.8, 0.02, 0.2, "#fff1c8", "glow");
    b.as(PLAIN, () => {
      b.cyl(0, 1.1, -0.2, 0.17, 0.42, "#c4392a", 14, "solid", 0.72);
      b.cyl(0, 1.52, -0.2, 0.125, 0.06, "#24272b", 14, "solid", 0.6);
      b.sphere(0, 1.61, -0.2, 0.025, "#24272b", 6);
      b.rod([0.13, 1.28, -0.2], [0.3, 1.5, -0.2], 0.035, "#c4392a", 6, "solid", 0.6);
      b.rod([-0.12, 1.48, -0.2], [-0.27, 1.42, -0.2], 0.017, "#24272b", 5);
      b.rod([-0.27, 1.42, -0.2], [-0.16, 1.18, -0.2], 0.017, "#24272b", 5);
      for (const s of [-1, 1]) b.rod([s * 0.53, 1.35, -0.38], [0, 1.18, -0.4], 0.018, "#8a2f2c", 5);
    });
  });
  const [x, z] = wpos(p, 0, -0.39);
  plane(c, noticeTexture(["THE POT", "washed: never"], "#f1e6c8", "#24272b", 3.4), x, 0.99, z, p.yaw ?? 0, 0.62, 0.18);
};

/** A thermometer as tall as a person. The needle has not moved for years. */
const zeroMeter: Draw = (c, p) => {
  const r = (p.w ?? 2) / 2;
  c.b.as(PLAIN, () =>
    inFrame(c, p, p.y ?? 1.85, () => {
      c.b.cyl(0, 0, 0.03, r, 0.05, "#d6d8d2", 36, "solid", 1, -Math.PI / 2);
      c.b.geo(rim, 0, 0, -0.03, "#b5382c", "solid", 0, r, r, 1.2);
    }),
  );
  picture(c, p, zeroDial(), 0.045, r * 1.9, r * 1.9, true);
};

const PIZZA_GAP = 0.62;
/** Sine and cosine of how far the pizzas lean back, so that they show from the floor. */
const LEAN = [0.42, 0.9];
/** Pizzas on a conveyor along the wall. The belt ends inside the ovens, where a pizza may start over unseen. */
const pizzaLine: Draw = (c, p) => {
  const b = c.b;
  const w = p.w ?? 5,
    y = p.y ?? 1.75;
  b.as(PLAIN, () =>
    inFrame(c, p, y, () => {
      b.box(0, -0.12, -0.24, w - 0.02, 0.1, 0.46, "#3c4043");
      b.box(0, -0.02, -0.24, w - 0.02, 0.02, 0.42, "#2a2c2e");
      for (const z of [-0.01, -0.47]) b.box(0, -0.13, z, w - 0.02, 0.15, 0.03, "#d9a233");
      for (let x = -w / 2 + 0.3; x < w / 2; x += 0.9) b.box(x, -0.5, -0.12, 0.05, 0.38, 0.24, "#6b6f72");
      for (const s of [-1, 1]) {
        b.box(s * (w / 2 - 0.34), -0.18, -0.25, 0.68, 0.62, 0.5, s < 0 ? "#a8452f" : "#4f6b56");
        b.box(s * (w / 2 - 0.69), 0, -0.25, 0.02, 0.2, 0.4, "#1c1512");
        for (const k of [0, 1, 2]) b.cyl(s * (w / 2 - 0.2 - k * 0.14), 0.2, -0.51, 0.035, 0.02, k ? "#d9a233" : "#e9e6da", 8, "solid", 1, -Math.PI / 2);
      }
    }),
  );
  const belt = w - 0.7,
    n = Math.round(belt / PIZZA_GAP),
    gap = belt / n;
  const { place } = runner(c, p, y + 0.005, 0.24, (bag) => {
    for (let i = 0; i < n; i++) {
      const x = (i - (n - 1) / 2) * gap;
      const disc = (dx: number, up: number, r: number, from: number, to: number, ink: string, seg: number): void => {
        const at = (k: number): [number, number, number] => [x + dx, 0.18 + up * LEAN[1] + k * LEAN[0], up * LEAN[0] - k * LEAN[1]];
        bag.rod(at(from), at(to), r, ink, seg);
      };
      disc(0, 0, 0.2, 0, 0.025, "#b97f3c", 16);
      disc(0, 0, 0.17, 0.02, 0.034, "#e9bd55", 16);
      for (let k = 0; k < 6; k++) disc(Math.cos(k * 2.4) * 0.1, Math.sin(k * 2.4) * 0.1, 0.034, 0.03, 0.042, k % 3 ? "#a8302a" : "#4f6b3a", 7);
    }
  });
  c.anims.push(({ t }) => place(((t * 0.16) % gap) - gap / 2));
};

const burger = (b: GeoBag, x: number, y: number, k: number): void => {
  b.cyl(x, y, 0, 0.13 * k, 0.05 * k, "#c98f4a", 12);
  b.cyl(x, y + 0.05 * k, 0, 0.145 * k, 0.04 * k, "#5a3426", 12);
  b.cyl(x, y + 0.09 * k, 0, 0.15 * k, 0.015 * k, "#e3b04a", 12);
  b.cyl(x, y + 0.105 * k, 0, 0.155 * k, 0.02 * k, "#6fa04a", 12);
  b.sphere(x, y + 0.12 * k, 0, 0.14 * k, "#c98f4a", 10, "solid", 0.72);
};
const TUNNEL = 0.76;
const TRAIN = 1.45;
/** An express train of burgers on a shelf along the wall, through a tunnel at each end. */
const burgerTrain: Draw = (c, p) => {
  const b = c.b;
  const w = p.w ?? 9,
    y = p.y ?? 1.95;
  inFrame(c, p, y, () => {
    b.box(0, -0.06, -0.19, w, 0.05, 0.4, "#6b4a2c");
    b.as(PLAIN, () => {
      for (let x = -w / 2 + 0.1; x < w / 2; x += 0.2) b.box(x, -0.01, -0.19, 0.05, 0.015, 0.26, "#3b2c20");
      for (const z of [-0.11, -0.27]) b.box(0, 0.005, z, w, 0.02, 0.02, "#aeb4b7");
      for (const s of [-1, 1]) {
        b.box(s * (w / 2 - TUNNEL / 2), 0, -0.2, TUNNEL, 0.62, 0.4, "#8f8d86");
        b.box(s * (w / 2 - TUNNEL / 2), 0.62, -0.2, TUNNEL + 0.06, 0.07, 0.44, "#eef1f2");
        b.box(s * (w / 2 - TUNNEL), 0.01, -0.19, 0.02, 0.56, 0.3, "#1c1512");
      }
    });
  });
  const engine = runner(c, p, y + 0.03, 0.19, (bag) => {
    bag.box(0, 0.04, 0, 0.46, 0.05, 0.17, "#24272b");
    bag.rod([0, 0.17, 0], [0.24, 0.17, 0], 0.075, "#b5382c", 10);
    bag.box(-0.14, 0.08, 0, 0.17, 0.24, 0.17, "#b5382c");
    bag.box(-0.14, 0.32, 0, 0.21, 0.02, 0.2, "#24272b");
    bag.cyl(0.16, 0.22, 0, 0.025, 0.13, "#24272b", 7, "solid", 1.5);
    for (const x of [-0.14, 0.02, 0.17]) for (const z of [-0.09, 0.09]) bag.rod([x, 0.035, z - 0.01], [x, 0.035, z + 0.01], 0.04, "#d9a233", 8);
  });
  const cars = ["#2f5f86", "#d9a233", "#3f6b4f"].map((paint) =>
    runner(c, p, y + 0.03, 0.19, (bag) => {
      bag.box(0, 0.05, 0, 0.35, 0.05, 0.19, paint);
      for (const x of [-0.11, 0.11]) for (const z of [-0.09, 0.09]) bag.rod([x, 0.03, z - 0.01], [x, 0.03, z + 0.01], 0.03, "#24272b", 8);
      burger(bag, 0, 0.1, 0.92);
    }),
  );
  const train = [engine, ...cars];
  for (const { group } of train) group.scale.setScalar(TRAIN);
  const lit = w / 2 - TUNNEL / 2;
  const span = w + 2.2;
  c.anims.push(({ t }) => {
    const front = ((t * 0.55 + span * 0.62) % span) - w / 2;
    for (let i = 0; i < train.length; i++) {
      const at = front - i * 0.44 * TRAIN;
      train[i].group.visible = Math.abs(at) < lit;
      train[i].place(at);
    }
  });
};

/** His Majesty in oils, between curtains. */
const kingPortrait: Draw = (c, p) => {
  const w = p.w ?? 1.35,
    h = w * 1.25;
  const b = c.b;
  inFrame(c, p, (p.y ?? 2.15) - h / 2, () => {
    b.as(PLAIN, () => b.box(0, -0.08, 0, w + 0.18, h + 0.16, 0.05, "#c9a24a"));
    b.as(WOOL, () => {
      for (const s of [-1, 1]) for (let i = 0; i < 4; i++) b.cyl(s * (w / 2 + 0.2 + i * 0.1), -0.12, -0.03, 0.065, h + 0.3, i % 2 ? "#7a1f26" : "#8f2830", 7);
      b.box(0, h + 0.12, -0.05, w + 1.15, 0.12, 0.14, "#8f2830");
    });
  });
  picture(c, p, burgerMonarch(), 0.03, w, h);
};

/** A red carpet with gold edges, `w` by `d` metres. */
const redCarpet: Draw = (c, p) => {
  const w = p.w ?? 1.4,
    d = p.d ?? 5;
  c.b.as(WOOL, () => {
    c.b.box(p.x, 0.004, p.z, w, 0.008, d, "#8f2830");
    for (const s of [-1, 1]) c.b.box(p.x + s * (w / 2 - 0.08), 0.006, p.z, 0.05, 0.009, d, "#c9a24a");
  });
};

const metro: Draw = (c, p) => {
  const w = p.w ?? 4,
    h = w * 0.375;
  inFrame(c, p, (p.y ?? 2.1) - h / 2, () => c.b.as(PLAIN, () => c.b.box(0, -0.04, 0, w + 0.08, h + 0.08, 0.04, "#3f6b4f")));
  picture(c, p, metroMap(), 0.03, w, h);
};

/** A fuel pump of the 1960s that serves coffee. */
const coffeePump: Draw = (c, p) => {
  const b = c.b;
  inFrame(c, p, 0, () => {
    b.as(STONE, () => b.box(0, 0, -0.2, 0.7, 0.12, 0.42, "#8f8d86"));
    b.as(PLAIN, () => {
      b.box(0, 0.12, -0.2, 0.58, 1.35, 0.34, "#c4392a");
      b.box(0, 0.95, -0.375, 0.46, 0.36, 0.02, "#f1eee2");
      b.box(0, 0.22, -0.375, 0.46, 0.55, 0.02, "#e6dfcd");
      b.cyl(0, 1.47, -0.2, 0.06, 0.12, "#3c4043", 8);
      b.sphere(0, 1.8, -0.2, 0.23, "#f6e6b8", 12, "glow");
      b.rod([0.31, 1.2, -0.2], [0.42, 0.7, -0.24], 0.022, "#24272b");
      b.rod([0.42, 0.7, -0.24], [0.33, 0.95, -0.36], 0.022, "#24272b");
      b.box(0.33, 0.93, -0.37, 0.05, 0.16, 0.07, "#3c4043");
    });
  });
  const [x, z] = wpos(p, 0, -0.392);
  plane(c, noticeTexture(["KAHVI 95", "KAHVI 98"], "#24272b", "#f1eee2", 1.3), x, 1.13, z, p.yaw ?? 0, 0.42, 0.32);
};

/** Studded winter tyres on the wall, `w` metres of them. */
const tyres: Draw = (c, p) => {
  const b = c.b;
  const w = p.w ?? 4,
    n = Math.floor(w / 0.78);
  b.as(PLAIN, () =>
    inFrame(c, p, p.y ?? 2.1, () => {
      for (let i = 0; i < n; i++) {
        const x = -w / 2 + (i + 0.5) * (w / n);
        b.geo(tyre, x, 0, -0.1, "#24272b", "solid", 0, 0.27, 0.27, 0.27);
        b.cyl(x, 0, -0.06, 0.18, 0.05, i % 2 ? "#aeb4b7" : "#d9a233", 14, "solid", 1, -Math.PI / 2);
        for (let k = 0; k < 5; k++) b.boxC(x + Math.cos(k * 1.257) * 0.1, Math.sin(k * 1.257) * 0.1, -0.12, 0.05, 0.05, 0.015, "#3c4043");
        b.box(x, -0.02, -0.02, 0.05, 0.05, 0.06, "#3c4043");
      }
    }),
  );
};

export const QUICK_KEEPSAKES: Record<string, Draw> = {
  mugWall,
  horse,
  guardedPot,
  zeroMeter,
  pizzaLine,
  burgerTrain,
  kingPortrait,
  redCarpet,
  metro,
  coffeePump,
  tyres,
};
