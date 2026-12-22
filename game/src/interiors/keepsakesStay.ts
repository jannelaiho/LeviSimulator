import * as THREE from "three";
import { mats, plane, wpos, type Ctx } from "./buildKit";
import { GeoBag, type Vec3 } from "./geo";
import type { Prop } from "./layoutTypes";
import type { Finish } from "./surfaces";
import { fameWalk, lostMap, noteBoard, noticeTexture, signpost, sixClocks, sleepingFell } from "./keepsakeArt";

type Draw = (c: Ctx, p: Prop) => void;

const PLAIN: Finish = { surface: "none" };
const WOOL: Finish = { surface: "wool" };
const ball = new THREE.SphereGeometry(1, 16, 10);

const inFrame = (c: Ctx, p: Prop, y: number, draw: () => void): void => {
  c.b.push(p.x, y, p.z, p.yaw);
  draw();
  c.b.pop();
};

/** A picture with its middle at the prop's `y`, `w` by `h` metres, on a board of its own colour if it has one. */
const picture = (c: Ctx, p: Prop, map: THREE.Texture, w: number, h: number, board?: string): void => {
  if (board) c.b.as(PLAIN, () => inFrame(c, p, (p.y ?? 2) - h / 2, () => c.b.box(0, -0.05, 0, w + 0.1, h + 0.1, 0.04, board)));
  const [x, z] = wpos(p, 0, -0.035);
  plane(c, map, x, p.y ?? 2, z, p.yaw ?? 0, w, h, { transparent: !board });
};

/** A piece of a thing that moves by itself, in the thing's own frame. */
function moving(c: Ctx, p: Prop, at: Vec3, draw: (b: GeoBag) => void): THREE.Group {
  const bag = new GeoBag();
  bag.as(PLAIN, () => draw(bag));
  const piece = bag.build(mats());
  piece.position.set(...at);
  const frame = new THREE.Group();
  frame.position.set(p.x, 0, p.z);
  frame.rotation.y = p.yaw ?? 0;
  frame.add(piece);
  c.root.add(frame);
  return piece;
}

/** A savings pig as big as a real one. It has been broken once and glued. */
const savingsPig: Draw = (c, p) => {
  const b = c.b;
  const PINK = "#efc3b6",
    SHADE = "#d99a90",
    z = -0.72;
  b.as(PLAIN, () =>
    inFrame(c, p, 0, () => {
      for (const x of [-0.42, 0.36]) for (const s of [-1, 1]) b.cyl(x, 0, z + s * 0.24, 0.13, 0.5, SHADE, 10, "solid", 1.15);
      b.geo(ball, 0, 0.88, z, PINK, "solid", 0, 0.8, 0.56, 0.52);
      b.geo(ball, 0.68, 1.0, z, PINK, "solid", 0, 0.36, 0.36, 0.36);
      b.rod([0.95, 0.94, z], [1.12, 0.93, z], 0.15, SHADE, 12);
      for (const s of [-1, 1]) {
        b.sphere(1.115, 0.94, z + s * 0.055, 0.03, "#6b2f33", 6);
        b.sphere(0.95, 1.13, z + s * 0.17, 0.045, "#24272b", 8);
        b.rod([0.62, 1.26, z + s * 0.2], [0.72, 1.5, z + s * 0.27], 0.12, SHADE, 4, "solid", 0.1);
      }
      b.box(-0.05, 1.425, z, 0.34, 0.03, 0.06, "#4a2226");
      b.cyl(-0.05, 1.44, z, 0.13, 0.02, "#d9b13c", 14, "solid", 1, Math.PI / 2);
      for (const [x, y, tilt] of [
        [-0.35, 1.02, 0.5],
        [-0.12, 0.8, -0.6],
      ] as const) {
        b.boxC(x, y, z - 0.485, 0.3, 0.07, 0.05, "#efe3c4", "solid", 0, 0, tilt);
        b.boxC(x, y, z - 0.49, 0.07, 0.24, 0.05, "#efe3c4", "solid", 0, 0, tilt);
      }
      for (let i = 0; i < 9; i++) {
        const a = i * 0.9;
        b.sphere(-0.8 - i * 0.012, 0.98 + Math.sin(a) * 0.06, z + Math.cos(a) * 0.06, 0.028, SHADE, 5);
      }
      for (let i = 0; i < 12; i++) b.cyl(0.75 + ((i * 7) % 5) * 0.09, 0.012 * (i % 3), z - 0.42 + ((i * 3) % 4) * 0.06, 0.055, 0.014, "#d9b13c", 9);
    }),
  );
};

/** A carpet with a labyrinth woven in it, `w` by `d` metres. Every knot of the grid has a line one way or the other. */
const mazeCarpet: Draw = (c, p) => {
  const b = c.b;
  const w = p.w ?? 2.8,
    d = p.d ?? 4.4,
    cell = 0.35;
  const cols = Math.floor((w - 0.2) / cell),
    rows = Math.floor((d - 0.2) / cell);
  const x0 = p.x - (cols * cell) / 2,
    z0 = p.z - (rows * cell) / 2;
  const line = "#d8c48c";
  b.as(WOOL, () => {
    b.box(p.x, 0.003, p.z, w, 0.008, d, "#7a3330");
    for (let j = 0; j < rows; j++)
      for (let i = 0; i < cols; i++) {
        const x = x0 + i * cell,
          z = z0 + j * cell;
        if (((i * 73) ^ (j * 151) ^ (i * j * 29)) % 7 < 3) b.box(x + cell / 2, 0.006, z, cell + 0.06, 0.008, 0.06, line);
        else b.box(x, 0.006, z + cell / 2, 0.06, 0.008, cell + 0.06, line);
      }
    b.box(p.x, 0.006, z0 + rows * cell, cols * cell + 0.06, 0.008, 0.06, line);
    b.box(x0 + cols * cell, 0.006, p.z, 0.06, 0.008, rows * cell + 0.06, line);
  });
};

const signs: Draw = (c, p) => {
  const w = p.w ?? 3;
  picture(c, p, signpost(), w, w * 0.62);
};

/** A cricket as long as a sofa, with its fiddle. */
const cricket: Draw = (c, p) => {
  const GREEN = "#4f7a35",
    DARK = "#33512a",
    z = -0.16;
  const insect = moving(c, p, [0, p.y ?? 1.75, 0], (b) => {
    b.rod([0.5, 0.2, z], [-0.95, -0.12, z], 0.23, GREEN, 10, "solid", 0.42);
    b.rod([0.35, 0.3, z - 0.1], [-1.15, 0.06, z - 0.06], 0.13, "#7f9a4a", 6, "solid", 0.3);
    b.sphere(0.68, 0.32, z, 0.23, GREEN, 12);
    b.sphere(0.78, 0.4, z - 0.17, 0.065, "#f0ead8", 8);
    b.sphere(0.8, 0.4, z - 0.22, 0.032, "#1f1e1d", 6);
    const feeler: Vec3[] = [
      [0.75, 0.5, z],
      [0.98, 0.86, z],
      [0.82, 1.12, z],
      [0.4, 1.16, z],
    ];
    for (const back of [0, 0.22])
      for (let i = 1; i < 4; i++) b.rod([feeler[i - 1][0] - back * (i - 1), feeler[i - 1][1], z], [feeler[i][0] - back * i, feeler[i][1], z], 0.016, DARK, 5);
    b.rod([-0.25, 0.02, z - 0.16], [-0.88, 0.82, z - 0.12], 0.11, GREEN, 8, "solid", 0.45);
    b.rod([-0.88, 0.82, z - 0.12], [-1.12, -0.5, z - 0.1], 0.032, DARK, 6);
    b.rod([-1.12, -0.5, z - 0.1], [-0.9, -0.56, z - 0.1], 0.028, DARK, 5);
    b.rod([0.1, 0.0, z - 0.1], [-0.05, -0.5, z - 0.08], 0.03, DARK, 5);
    b.rod([0.5, 0.12, z - 0.12], [0.95, -0.12, z - 0.3], 0.032, DARK, 5);
    b.rod([0.42, 0.1, z - 0.12], [0.28, -0.28, z - 0.36], 0.032, DARK, 5);
    for (const [x, y, r] of [
      [0.42, 0.02, 0.15],
      [0.62, -0.03, 0.12],
    ] as const)
      b.cyl(x, y, z - 0.2, r, 0.07, "#9c4f22", 14, "solid", 1, -Math.PI / 2);
    b.boxC(0.9, -0.1, z - 0.24, 0.5, 0.045, 0.04, "#2f2119", "solid", 0, 0, -0.25);
    b.boxC(0.4, -0.12, z - 0.34, 0.95, 0.022, 0.022, "#e9dfc6", "solid", 0, 0, 0.95);
  });
  insect.scale.setScalar(1.4);
};

const clocks: Draw = (c, p) => {
  const w = p.w ?? 3.8;
  picture(c, p, sixClocks(), w, w * 0.88);
};

/** Stars in the floor for the great names of the village, read on the way in from the door. */
const fame: Draw = (c, p) => {
  const w = p.w ?? 1.6,
    d = p.d ?? 6;
  const mesh = plane(c, fameWalk((p.s ?? "").split("|")), p.x, 0.012, p.z, 0, w, d, { lit: true });
  mesh.rotation.set(-Math.PI / 2, 0, 0);
};

/** The view as a play: a painted fell between theatre curtains, with footlights. */
const viewStage: Draw = (c, p) => {
  const b = c.b;
  const w = p.w ?? 4.8,
    h = p.h ?? 2.5;
  const folds = 5,
    side = w * 0.17;
  inFrame(c, p, 0, () => {
    b.as(PLAIN, () => {
      b.box(0, 0, -0.22, w, 0.42, 0.46, "#5a3a26");
      b.box(0, 0.42, -0.22, w + 0.08, 0.05, 0.52, "#c9a24a");
      b.box(0, 0.47 + h, -0.16, w + 0.1, 0.16, 0.3, "#c9a24a");
    });
    b.as(WOOL, () => {
      for (const s of [-1, 1])
        for (let i = 0; i < folds; i++)
          b.cyl(s * (w / 2 - (i + 0.5) * (side / folds)), 0.47, -0.14 - 0.03 * (i % 2), side / folds / 1.7, h, i % 2 ? "#7a1f26" : "#96303a", 8);
      const swags = 6;
      for (let i = 0; i < swags; i++)
        b.geo(ball, -w / 2 + ((i + 0.5) * w) / swags, 0.47 + h, -0.2, i % 2 ? "#96303a" : "#86262f", "solid", 0, w / swags / 1.9, 0.36, 0.1);
    });
    for (let i = 0; i < 7; i++) b.sphere(((i - 3) * w * 0.62) / 6, 0.5, -0.4, 0.05, "#fff0c0", 8, "glow");
  });
  const pw = w - side * 1.5;
  const [x, z] = wpos(p, 0, -0.05);
  plane(c, sleepingFell(pw / h), x, 0.47 + h / 2, z, p.yaw ?? 0, pw, h);
};

/** A cuckoo clock as big as a shed. Out comes a Siberian jay, and it wants your sausage. */
const cuckooClock: Draw = (c, p) => {
  const b = c.b;
  const y = p.y ?? 1.35;
  inFrame(c, p, y, () => {
    for (let i = 0; i < 6; i++) b.box(0, i * 0.2, -0.2, 1.7, 0.19, 0.4, i % 2 ? "#8a5a32" : "#7d5029");
    for (let i = 0; i < 4; i++) b.box(0, 1.2 + i * 0.14, -0.2, 1.5 - i * 0.4, 0.14, 0.38, "#8a5a32");
    for (const s of [-1, 1]) b.boxC(s * 0.52, 1.47, -0.24, 1.3, 0.09, 0.62, "#4a3222", "solid", 0, 0, s * -0.6);
    b.as(PLAIN, () => {
      for (const s of [-1, 1]) b.boxC(s * 0.52, 1.545, -0.24, 1.26, 0.07, 0.6, "#eef1f2", "solid", 0, 0, s * -0.6);
      b.cyl(0, 0.5, -0.4, 0.42, 0.04, "#efe6cd", 26, "solid", 1, -Math.PI / 2);
      for (let i = 0; i < 12; i++)
        b.boxC(
          Math.sin((i * Math.PI) / 6) * 0.34,
          0.5 + Math.cos((i * Math.PI) / 6) * 0.34,
          -0.445,
          0.035,
          0.09,
          0.015,
          "#3a2416",
          "solid",
          0,
          0,
          (-i * Math.PI) / 6,
        );
      b.boxC(0.07, 0.6, -0.455, 0.04, 0.24, 0.015, "#3a2416", "solid", 0, 0, -0.6);
      b.boxC(-0.03, 0.66, -0.46, 0.03, 0.34, 0.015, "#3a2416", "solid", 0, 0, 0.1);
      b.box(0, 1.08, -0.385, 0.34, 0.36, 0.02, "#1f1712");
      for (const s of [-1, 1]) {
        b.boxC(s * 0.24, 1.26, -0.45, 0.02, 0.36, 0.16, "#b5382c");
        b.rod([s * 0.35, 0, -0.25], [s * 0.35, -0.55 - 0.18 * s, -0.25], 0.012, "#c9a24a");
        b.rod([s * 0.35, -0.55 - 0.18 * s, -0.25], [s * 0.35, -0.85 - 0.18 * s, -0.25], 0.055, "#6b5136", 8, "solid", 0.4);
      }
    });
  });
  const pendulum = moving(c, p, [0, y, -0.2], (bag) => {
    bag.box(0, -0.75, 0, 0.03, 0.75, 0.02, "#c9a24a");
    bag.cyl(0, -0.8, 0.02, 0.13, 0.04, "#d9b13c", 16, "solid", 1, -Math.PI / 2);
  });
  const jay = moving(c, p, [0, y + 1.16, -0.2], (bag) => {
    bag.rod([0, 0.1, 0.12], [0, 0.13, -0.12], 0.075, "#8b8378", 8, "solid", 0.85);
    bag.sphere(0, 0.18, -0.15, 0.07, "#5f564e", 8);
    bag.rod([0, 0.18, -0.21], [0, 0.165, -0.29], 0.018, "#24272b", 5, "solid", 0.2);
    bag.box(0, 0.08, 0.2, 0.07, 0.025, 0.2, "#b8622f");
    for (const s of [-1, 1]) bag.sphere(s * 0.05, 0.2, -0.19, 0.014, "#1f1e1d", 5);
  });
  c.anims.push(({ t }) => {
    pendulum.rotation.z = Math.sin(t * 2.6) * 0.16;
    const call = t % 9;
    jay.position.z = -0.2 - 0.36 * Math.min(1, Math.max(0, Math.min(call - 5, 8 - call) * 4));
  });
};

const map: Draw = (c, p) => {
  const w = p.w ?? 3.2;
  picture(c, p, lostMap(), w, w * 0.625, "#6b4a2c");
};

const YARNS = ["#b5382c", "#2f5f86", "#d9a233", "#3f6b4f", "#e6dfcd", "#6b3f5a", "#24272b"];
/** Lost mittens on a line, `w` metres of them. No two make a pair. */
const mittens: Draw = (c, p) => {
  const b = c.b;
  const w = p.w ?? 3,
    n = Math.floor(w / 0.27);
  inFrame(c, p, p.y ?? 2.4, () => {
    b.rod([-w / 2, 0.02, -0.08], [w / 2, 0.02, -0.08], 0.008, "#d8cbb0");
    b.as(WOOL, () => {
      for (let i = 0; i < n; i++) {
        const x = -w / 2 + (i + 0.5) * (w / n),
          k = 0.85 + 0.12 * ((i * 5) % 4),
          yarn = YARNS[(i * 3 + (i >> 2)) % YARNS.length],
          thumb = i % 3 ? 1 : -1;
        b.box(x, -0.09 * k, -0.08, 0.13 * k, 0.09 * k, 0.05, YARNS[(i * 3 + 2) % YARNS.length]);
        b.geo(ball, x, -0.2 * k, -0.08, yarn, "solid", 0, 0.085 * k, 0.135 * k, 0.035);
        b.boxC(x + thumb * 0.085 * k, -0.16 * k, -0.08, 0.05 * k, 0.12 * k, 0.045, yarn, "solid", 0, 0, thumb * 0.5);
        b.box(x, -0.02, -0.085, 0.02, 0.07, 0.03, "#c9a878");
      }
    });
  });
};

const CAN = { r: 0.11, h: 0.24 };
/** Tins of pea soup, stacked as high as anyone dared. */
const soupTins: Draw = (c, p) => {
  const b = c.b;
  const n = p.n ?? 6,
    wide = n * CAN.r * 2 + 0.16;
  b.as(PLAIN, () =>
    inFrame(c, p, 0, () => {
      b.box(0, 0, -wide / 2, wide, 0.12, wide, "#b99a68");
      for (let level = 0; level < n; level++) {
        const side = n - level;
        for (let i = 0; i < side; i++)
          for (let j = 0; j < side; j++) {
            if (i > 0 && j > 0 && i < side - 1 && j < side - 1) continue;
            const x = (i - (side - 1) / 2) * CAN.r * 2,
              z = (j - (side - 1) / 2) * CAN.r * 2 - wide / 2,
              y = 0.12 + level * CAN.h;
            b.cyl(x, y, z, CAN.r * 0.98, CAN.h * 0.98, "#c3c7c6", 8);
            b.cyl(x, y + 0.04, z, CAN.r, CAN.h - 0.08, (level + i + j) % 5 ? "#4f7a35" : "#d9a233", 8);
          }
      }
    }),
  );
};

const SLED_GAP = 0.72;
/** Kick sleds left nose to the wall while their owners shop. */
const kickSleds: Draw = (c, p) => {
  const b = c.b;
  const n = p.n ?? 5;
  b.as(PLAIN, () =>
    inFrame(c, p, 0, () => {
      for (let i = 0; i < n; i++) {
        const x = (i - (n - 1) / 2) * SLED_GAP,
          paint = YARNS[(i * 2 + 1) % YARNS.length],
          back = -1.65 + 0.12 * (i % 3);
        for (const s of [-1, 1]) {
          b.rod([x + s * 0.19, 0.03, back], [x + s * 0.19, 0.03, -0.32], 0.014, "#6d7376");
          b.rod([x + s * 0.19, 0.03, -0.32], [x + s * 0.19, 0.2, -0.12], 0.014, "#6d7376");
          b.rod([x + s * 0.17, 0.03, back + 0.62], [x + s * 0.17, 0.95, back + 0.42], 0.016, paint);
          b.rod([x + s * 0.17, 0.4, back + 0.55], [x + s * 0.17, 0.05, -0.45], 0.014, paint);
        }
        b.rod([x - 0.25, 0.95, back + 0.42], [x + 0.25, 0.95, back + 0.42], 0.02, "#24272b");
        for (let k = 0; k < 3; k++) b.box(x, 0.42, back + 0.66 + k * 0.12, 0.36, 0.025, 0.09, "#d8b888");
        if (i % 2) b.box(x, 0.445, back + 0.78, 0.28, 0.24, 0.24, i === 1 ? "#e6dfcd" : "#b99a68");
      }
    }),
  );
};

const notes: Draw = (c, p) => {
  const w = p.w ?? 2.4;
  picture(c, p, noteBoard(), w, w * 0.6, "#6b4a2c");
};

/** Crutches for hire, by size, on the same kind of rack as the skis. */
const crutchRack: Draw = (c, p) => {
  const b = c.b;
  const w = p.w ?? 1.8,
    n = Math.floor(w / 0.26);
  b.as(PLAIN, () =>
    inFrame(c, p, 0, () => {
      b.box(0, 0.05, -0.2, w, 0.05, 0.34, "#2a5a8a");
      b.box(0, 0.95, -0.03, w, 0.06, 0.06, "#2a5a8a");
      for (let i = 0; i < n; i++) {
        const x = w / 2 - (i + 0.5) * (w / n),
          tall = 0.95 + 0.075 * i;
        b.rod([x, 0.1, -0.3], [x, tall, -0.1], 0.016, "#c3c7c6", 6);
        b.boxC(x, tall * 0.72, -0.2, 0.03, 0.035, 0.14, i % 3 ? "#24272b" : "#b5382c");
        b.cyl(x, tall, -0.1, 0.045, 0.09, i % 3 ? "#24272b" : "#b5382c", 8, "solid", 1.1);
        b.cyl(x, 0.08, -0.305, 0.026, 0.05, "#24272b", 6);
      }
    }),
  );
  const [x, z] = wpos(p, 0, -0.06);
  plane(c, noticeTexture(["RETURNS", "S  M  L  XL"], "#ffffff", "#2a5a8a", 2.6), x, 1.95, z, p.yaw ?? 0, Math.min(1.5, w), Math.min(1.5, w) / 2.6);
};

/** Birch whisks hung to dry, `w` metres of them. */
const whisks: Draw = (c, p) => {
  const b = c.b;
  const w = p.w ?? 2.2,
    n = Math.floor(w / 0.34);
  inFrame(c, p, p.y ?? 2.2, () => {
    b.box(0, 0.02, -0.03, w, 0.05, 0.05, "#5b4632");
    b.as(PLAIN, () => {
      for (let i = 0; i < n; i++) {
        const x = -w / 2 + (i + 0.5) * (w / n);
        const leaf = ["#5f7d3a", "#6f8a45", "#4f6b33"][i % 3];
        b.rod([x, 0.02, -0.1], [x, -0.24, -0.11], 0.035, "#d9cdb4", 6);
        b.box(x, -0.2, -0.11, 0.08, 0.035, 0.08, "#8a5a33");
        b.rod([x, -0.22, -0.11], [x, -0.72, -0.12], 0.05, leaf, 7, "solid", 3);
        for (let k = 0; k < 5; k++)
          b.geo(ball, x + (((k * 7) % 5) - 2) * 0.055, -0.66 - 0.05 * (k % 3), -0.12 - 0.03 * (k % 2), leaf, "solid", 0, 0.06, 0.08, 0.05);
      }
    });
  });
};

/** Felt sauna hats on their pegs. */
const saunaHats: Draw = (c, p) => {
  const b = c.b;
  const w = p.w ?? 2,
    n = Math.floor(w / 0.42);
  inFrame(c, p, p.y ?? 1.9, () => {
    b.box(0, 0, -0.02, w, 0.1, 0.03, "#5b4632");
    b.as(WOOL, () => {
      for (let i = 0; i < n; i++) {
        const x = -w / 2 + (i + 0.5) * (w / n);
        const felt = ["#cfc6b2", "#8a3b34", "#7f8a86", "#c79a4a", "#4c5f6e"][i % 5];
        b.cyl(x, -0.14, -0.15, 0.185, 0.05, felt, 12, "solid", 0.9);
        b.cyl(x, -0.1, -0.15, 0.15, 0.26, felt, 12, "solid", i % 2 ? 0.12 : 0.55);
        if (i % 2 === 0) b.sphere(x, 0.15, -0.15, 0.083, felt, 8, "solid", 0.6);
        b.cyl(x, -0.09, -0.15, 0.153, 0.035, i % 2 ? "#efe6cd" : "#3a2c24", 12);
      }
    });
  });
};

/** An old mail plane on skis under the roof of the hall. Nose to the prop's own +x, middle of the hull at `y`, wires up to `h`. */
const mailPlane: Draw = (c, p) => {
  const b = c.b;
  const y = p.y ?? 3.2,
    top = (p.h ?? 4.4) - y;
  const RED = "#b5382c",
    CREAM = "#e9e0c8";
  inFrame(c, p, y, () => {
    b.as(PLAIN, () => {
      b.rod([1.35, 0, 0], [-0.4, 0.02, 0], 0.4, RED, 12);
      b.rod([-0.4, 0.02, 0], [-2.5, 0.14, 0], 0.4, RED, 12, "solid", 0.28);
      b.rod([1.35, 0, 0], [1.75, 0, 0], 0.41, "#3c4043", 12, "solid", 0.72);
      b.sphere(0.12, 0.38, 0, 0.17, "#7c4a2a", 10);
      b.boxC(0.42, 0.45, 0, 0.03, 0.2, 0.42, "#c8dbe0", "solid", 0, 0, 0.4);
      for (const [wy, span, x] of [
        [-0.16, 5.4, 0.45],
        [0.86, 6.2, 0.7],
      ] as const) {
        b.box(x, wy, 0, 1.0, 0.06, span, CREAM);
        for (const s of [-1, 1]) b.box(x, wy - 0.003, s * (span / 2 - 0.45), 1.01, 0.067, 0.42, RED);
      }
      for (const s of [-1, 1]) {
        for (const x of [0.25, 0.95]) {
          b.rod([x, -0.12, s * 2.0], [x + 0.12, 0.88, s * 2.15], 0.025, "#6b4a2c");
          b.rod([x, 0.3, s * 0.25], [x + 0.12, 0.88, s * 0.5], 0.022, "#6b4a2c");
          b.rod([x, -0.3, s * 0.2], [0.62, -0.62, s * 0.62], 0.03, "#3c4043");
        }
        b.box(0.6, -0.68, s * 0.62, 1.5, 0.04, 0.17, "#8a5a33");
        b.boxC(1.42, -0.6, s * 0.62, 0.26, 0.035, 0.17, "#8a5a33", "solid", 0, 0, 0.7);
        b.rod([0.7, 0.92, s * 2.2], [0.7, top, s * 2.2], 0.01, "#6d7376");
      }
      b.rod([-1.9, 0.3, 0], [-1.9, top, 0], 0.01, "#6d7376");
      b.box(-2.35, 0.14, 0, 0.62, 0.045, 1.9, CREAM);
      b.box(-2.4, 0.14, 0, 0.56, 0.72, 0.05, CREAM);
      b.box(-2.62, 0.18, 0, 0.14, 0.66, 0.055, RED);
      b.box(-1.0, 0.3, 0.05, 0.5, 0.3, 0.34, "#b39b70");
    });
  });
  const cos = Math.cos(p.yaw ?? 0),
    sin = Math.sin(p.yaw ?? 0);
  for (const s of [-1, 1]) {
    const lx = -0.75,
      lz = s * 0.375;
    plane(
      c,
      noticeTexture(["OH-NO"], CREAM, RED, 3),
      p.x + lx * cos + lz * sin,
      y + 0.06,
      p.z - lx * sin + lz * cos,
      (p.yaw ?? 0) + (s > 0 ? Math.PI : 0),
      0.96,
      0.32,
    );
  }
  const propeller = moving(c, p, [1.8, y, 0], (bag) => {
    bag.sphere(0, 0, 0, 0.1, "#c9a24a", 8);
    bag.box(0, -0.72, 0, 0.05, 1.44, 0.13, "#7c4a2a");
  });
  c.anims.push(({ t }) => {
    propeller.rotation.x = t * 0.5;
  });
};

export const STAY_KEEPSAKES: Record<string, Draw> = {
  savingsPig,
  mazeCarpet,
  signs,
  cricket,
  clocks,
  fame,
  viewStage,
  cuckooClock,
  map,
  mittens,
  soupTins,
  kickSleds,
  notes,
  crutchRack,
  whisks,
  saunaHats,
  mailPlane,
};
