import * as THREE from "three";
import { mats, plane, wpos, type Ctx } from "./buildKit";
import { GeoBag, type Vec3 } from "./geo";
import type { Prop } from "./layoutTypes";
import type { Finish } from "./surfaces";
import { dishBoard, sleepingFell, steerChart } from "./keepsakeArt";

type Draw = (c: Ctx, p: Prop) => void;

const PLAIN: Finish = { surface: "none" };
const STONE: Finish = { surface: "plaster" };
const SACKING: Finish = { surface: "weave" };
const CRAB = "#c4392a";
const ring = new THREE.TorusGeometry(1, 0.36, 6, 12);
const rim = new THREE.TorusGeometry(1, 0.07, 6, 36);

const shellShape = new THREE.SphereGeometry(1, 14, 9);

const inFrame = (c: Ctx, p: Prop, y: number, draw: () => void): void => {
  c.b.push(p.x, y, p.z, p.yaw);
  draw();
  c.b.pop();
};

/** Rye loaves with a hole, dried on a pole under the ceiling. The pole runs along x for `w` metres. */
const breadPole: Draw = (c, p) => {
  const b = c.b;
  const w = p.w ?? 4,
    y = p.y ?? 2.75,
    top = p.h ?? 3.2;
  b.rod([p.x - w / 2, y, p.z], [p.x + w / 2, y, p.z], 0.028, "#c9a878", 6);
  for (const s of [-1, 1]) b.box(p.x + s * (w / 2 - 0.25), y, p.z, 0.025, top - y, 0.025, "#6b5136");
  b.as(PLAIN, () => {
    for (let x = -w / 2 + 0.4, i = 0; x < w / 2 - 0.35; x += i % 7 === 6 ? 0.34 : 0.105, i++) {
      const loaf = ["#7a4a26", "#8c5a30", "#6a3f22"][i % 3];
      b.geo(ring, p.x + x, y - 0.11, p.z, loaf, "solid", Math.PI / 2 + ((i * 5) % 3) * 0.08, 0.135, 0.135, 0.1);
    }
  });
};

/** A long rag rug, woven in stripes. `n` moves the pattern on. */
const ragRug: Draw = (c, p) => {
  const w = p.w ?? 4,
    d = p.d ?? 0.8;
  const dyes = ["#9c3b32", "#e4dcc8", "#3f6480", "#d6a640", "#e4dcc8", "#57705a", "#2f3236"];
  c.b.as(SACKING, () =>
    inFrame(c, p, 0.006, () => {
      const n = Math.round(w / 0.13);
      for (let i = 0; i < n; i++) c.b.box(-w / 2 + (i + 0.5) * (w / n), 0, 0, w / n, 0.012, d, dyes[(i * 3 + (i >> 2) + (p.n ?? 0)) % dyes.length]);
    }),
  );
};

/** A whitewashed baking oven on the place of a fireplace, its fire behind the arch. */
const bakeOven: Draw = (c, p) => {
  const b = c.b;
  const top = p.h ?? 3.2;
  inFrame(c, p, 0, () => {
    b.as(STONE, () => {
      b.box(0, 0, 0.02, 1.85, 1.75, 0.86, "#ddd8ca");
      b.box(0, 1.75, 0.12, 1.5, 0.3, 0.66, "#ddd8ca");
      b.box(0.35, 2.05, 0.2, 0.7, top - 2.05, 0.5, "#d2ccbc");
      b.box(0, 0.72, -0.46, 1.5, 0.07, 0.22, "#8f8a80");
    });
    b.box(-0.05, 0.8, -0.415, 0.8, 0.42, 0.02, "#1c1512");
    b.cyl(-0.05, 1.22, -0.405, 0.4, 0.02, "#1c1512", 16, "solid", 1, -Math.PI / 2);
    b.box(-0.05, 0.82, -0.43, 0.56, 0.1, 0.01, "#ff8a2a", "glow");
    b.box(-0.12, 0.92, -0.43, 0.3, 0.1, 0.01, "#ffc04a", "glow");
    b.rod([0.72, 0.1, -0.5], [0.86, 1.95, -0.42], 0.018, "#b8905c");
    b.box(0.87, 1.9, -0.42, 0.26, 0.34, 0.02, "#b8905c");
    b.box(-0.6, 0.06, -0.42, 0.4, 0.4, 0.02, "#3a332c");
  });
};

/** Neckties cut off at the knot and pinned along a beam, for `w` metres of x. */
const ties: Draw = (c, p) => {
  const b = c.b;
  const w = p.w ?? 6,
    y = p.y ?? 3;
  const silks = ["#8c2f2f", "#2f4f74", "#d2a03a", "#e3dccb", "#3d6b50", "#5b3550", "#20242a", "#b8683f"];
  const n = Math.floor(w / 0.17);
  b.as(PLAIN, () => {
    for (let i = 0; i < n; i++) {
      const x = p.x - w / 2 + (i + 0.5) * (w / n);
      const silk = silks[(i * 5 + (i >> 3)) % silks.length],
        stripe = silks[(i * 3 + 2) % silks.length];
      const long = 0.36 + 0.06 * ((i * 7) % 4);
      const lean = (((i * 11) % 5) - 2) * 0.03;
      b.box(x, y - 0.07, p.z, 0.055, 0.07, 0.035, silk);
      b.boxC(x, y - 0.07 - long / 2, p.z, 0.085, long, 0.014, silk, "solid", 0, 0, lean);
      b.boxC(x + lean * long, y - 0.09 - long, p.z, 0.06, 0.06, 0.013, silk, "solid", 0, 0, Math.PI / 4);
      if (i % 2) for (const k of [0.3, 0.55, 0.8]) b.boxC(x, y - 0.07 - long * k, p.z, 0.087, 0.03, 0.018, stripe, "solid", 0, 0, 0.5);
    }
  });
};

/** The old return wheel of a drag lift, stood on its concrete block, and the T-bars still on the rope. */
const bullwheel: Draw = (c, p) => {
  const b = c.b;
  const top = p.h ?? 3.2,
    R = 1.22,
    y = 0.42 + R;
  b.as(PLAIN, () => {
    inFrame(c, p, 0, () => {
      b.box(0, 0, 0.1, 1.5, 0.4, 0.7, "#8f8d86");
      b.box(0, 0.4, 0.28, 0.26, R + 0.2, 0.18, "#3c4043");
      for (const [r, color] of [
        [R, "#d99a1e"],
        [R - 0.14, "#b87c14"],
      ] as const)
        b.geo(rim, 0, y, 0, color, "solid", 0, r, r, 1.6);
      for (let i = 0; i < 4; i++) {
        const a = (i * Math.PI) / 4 + 0.2;
        b.rod([Math.cos(a) * R, y + Math.sin(a) * R, 0], [-Math.cos(a) * R, y - Math.sin(a) * R, 0], 0.045, "#d99a1e", 6);
      }
      b.cyl(0, y, 0.12, 0.2, 0.26, "#3c4043", 12, "solid", 1, -Math.PI / 2);
    });
    const run = p.w ?? 6,
      line = top - 0.32;
    for (const s of [-1, 1]) b.rod([p.x, y + s * R, p.z], [p.x - 0.7, line, p.z + s * 0.25], 0.02, "#2c2e30");
    for (const s of [-1, 1]) b.rod([p.x - 0.7, line, p.z + s * 0.25], [p.x - run, line, p.z + s * 0.25], 0.02, "#2c2e30");
    for (let i = 0; i < 4; i++) {
      const x = p.x - 1.5 - (i * (run - 2)) / 4,
        z = p.z + (i % 2 ? 0.25 : -0.25);
      b.cyl(x, line - 0.12, z, 0.1, 0.16, "#b5382c", 10);
      b.box(x, line - 0.6, z, 0.03, 0.5, 0.03, "#5d6265");
      b.box(x, line - 0.66, z, 0.07, 0.06, 0.85, "#c79a5b");
    }
  });
};

function crab(b: GeoBag, x: number, y: number, z: number, k: number): void {
  b.sphere(x, y, z, 0.17 * k, CRAB, 9, "solid", 0.62);
  for (const s of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const out = (0.3 - i * 0.02) * k,
        dz = (i - 1) * 0.1 * k;
      const knee: Vec3 = [x + s * out * 0.72, y + 0.12 * k, z + dz];
      b.rod([x + s * 0.12 * k, y, z + dz * 0.6], knee, 0.02 * k, CRAB);
      b.rod(knee, [x + s * out, y - 0.12 * k, z + dz * 1.4], 0.015 * k, "#a02c20", 5, "solid", 0.4);
    }
    b.sphere(x + s * 0.2 * k, y + 0.03 * k, z - 0.17 * k, 0.055 * k, CRAB, 6);
    b.sphere(x + s * 0.05 * k, y + 0.12 * k, z - 0.12 * k, 0.022 * k, "#1d1a18", 5);
  }
}

/** Small gondolas that carry crabs across the room and in through the wall, `w` metres along x. */
const crabLift: Draw = (c, p) => {
  const w = p.w ?? 12,
    y = p.y ?? 3,
    gap = 0.8;
  const b = c.b;
  b.as(PLAIN, () => {
    for (const s of [-1, 1]) {
      b.rod([p.x - w / 2, y, p.z + (s * gap) / 2], [p.x + w / 2, y, p.z + (s * gap) / 2], 0.014, "#2c2e30");
      for (const e of [-1, 1]) b.box(p.x + e * (w / 2 - 0.02), y - 0.82, p.z + (s * gap) / 2, 0.04, 0.9, 0.62, "#241d18");
    }
  });
  const cabins: { mesh: THREE.Group; dir: number; at: number }[] = [];
  const paints = ["#e2ddcd", "#2f5f86", "#d9a233"];
  for (let i = 0; i < 6; i++) {
    const bag = new GeoBag();
    const paint = paints[i % 3];
    bag.as(PLAIN, () => {
      bag.box(0, -0.12, 0, 0.03, 0.14, 0.03, "#3c4043");
      bag.box(0, -0.2, 0, 0.52, 0.05, 0.42, "#3c4043");
      bag.box(0, -0.68, 0, 0.56, 0.17, 0.44, paint);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) bag.box(sx * 0.255, -0.52, sz * 0.195, 0.03, 0.34, 0.03, paint);
      crab(bag, 0, -0.4, 0, 0.82);
    });
    const mesh = bag.build(mats());
    const dir = i % 2 ? 1 : -1;
    mesh.position.set(p.x, y, p.z + (dir * gap) / 2);
    c.root.add(mesh);
    cabins.push({ mesh, dir, at: i / 6 });
  }
  const span = w + 0.8;
  c.anims.push(({ t }) => {
    for (const k of cabins) {
      const along = (k.at + t * 0.022) % 1;
      k.mesh.position.x = p.x + k.dir * (along - 0.5) * span;
      k.mesh.rotation.z = Math.sin(t * 0.9 + k.at * 20) * 0.03;
    }
  });
};

/** Fells along the wall that turn out to be somebody asleep. */
const fellMural: Draw = (c, p) => {
  const w = p.w ?? 5,
    h = p.h ?? 1;
  const [x, z] = wpos(p, 0, -0.02);
  plane(c, sleepingFell(w / h), x, p.y ?? 2.5, z, p.yaw ?? 0, w, h);
};

const dishes: Draw = (c, p) => {
  const w = p.w ?? 5,
    h = p.h ?? 0.9;
  const [x, z] = wpos(p, 0, -0.045);
  inFrame(c, p, (p.y ?? 2.5) - h / 2, () => c.b.box(0, -0.05, 0, w + 0.1, h + 0.1, 0.05, "#6b4a2c"));
  plane(c, dishBoard((p.s ?? "").split("|"), w / h), x, p.y ?? 2.5, z, p.yaw ?? 0, w, h);
};

const steer: Draw = (c, p) => {
  const w = p.w ?? 2.8,
    h = p.h ?? w * 0.55;
  const [x, z] = wpos(p, 0, -0.03);
  inFrame(c, p, (p.y ?? 2) - h / 2, () => {
    for (const s of [0, 1]) c.b.box(0, s * h - 0.04, 0, w + 0.12, 0.08, 0.05, "#4a3222");
  });
  plane(c, steerChart(), x, p.y ?? 2, z, p.yaw ?? 0, w, h);
};

const PLOUGH: [number, number][] = [
  [0, 0],
  [1.05, 0.22],
  [1.9, 0.12],
  [2.75, 0.32],
  [3.05, 1.0],
  [4.25, 0.92],
  [4.3, 0.1],
];
/** Brass stars on threads under a dark ceiling, with the Plough strung up across the room. `w` by `d` metres. */
const starCeiling: Draw = (c, p) => {
  const b = c.b;
  const w = p.w ?? 10,
    d = p.d ?? 8,
    top = p.h ?? 3.2;
  const star = (x: number, y: number, z: number, r: number) => {
    b.boxC(x, y, z, r * 2, r * 0.42, 0.015, "#ffd98a", "glow");
    b.boxC(x, y, z, r * 0.42, r * 2, 0.015, "#ffd98a", "glow");
    b.boxC(x, y, z, r * 0.85, r * 0.85, 0.02, "#ffd98a", "glow", 0, 0, Math.PI / 4);
    b.box(x, y + r, z, 0.004, top - y - r, 0.004, "#8b8468");
  };
  for (let i = 0; i < 60; i++) {
    const u = (i * 0.6180339) % 1,
      v = (i * 0.7548776) % 1;
    star(p.x + (u - 0.5) * w, top - 0.12 - 0.09 * ((i * 5) % 5), p.z + (v - 0.5) * d, 0.04 + 0.018 * ((i * 7) % 4));
  }
  const at = PLOUGH.map(([x, y]): Vec3 => [p.x - 1.6 + x, top - 0.12 - y * 0.55, p.z - 1.3]);
  at.forEach((q, i) => {
    star(q[0], q[1], q[2], 0.12);
    if (i) b.rod(at[i - 1], q, 0.012, "#ffd98a", 4, "glow");
  });
  b.rod(at[6], at[3], 0.012, "#ffd98a", 4, "glow");
};

const STRAW = "#e0bd62";
function octahedron(b: GeoBag, x: number, y: number, z: number, r: number, thick: number): void {
  const top: Vec3 = [x, y + r * 1.25, z],
    foot: Vec3 = [x, y - r * 1.25, z];
  const belt = [0, 1, 2, 3].map((i): Vec3 => [x + Math.cos((i * Math.PI) / 2 + 0.5) * r, y, z + Math.sin((i * Math.PI) / 2 + 0.5) * r]);
  belt.forEach((q, i) => {
    b.rod(q, belt[(i + 1) % 4], thick, STRAW, 4);
    b.rod(q, top, thick, STRAW, 4);
    b.rod(q, foot, thick, STRAW, 4);
  });
}
/** A himmeli: a mobile of rye straw, `w` metres across. */
const himmeli: Draw = (c, p) => {
  const b = c.b;
  const r = (p.w ?? 0.9) / 2,
    y = p.y ?? 2.5,
    top = p.h ?? 3.2;
  b.as(PLAIN, () => {
    octahedron(b, p.x, y, p.z, r, 0.014);
    octahedron(b, p.x, y, p.z, r * 0.5, 0.01);
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + 0.5;
      octahedron(b, p.x + Math.cos(a) * r, y - r * 0.55, p.z + Math.sin(a) * r, r * 0.34, 0.009);
    }
    b.rod([p.x, y + r * 1.25, p.z], [p.x, top, p.z], 0.005, "#6b5136", 4);
  });
};

/** Sheaves of rye in a row, `w` metres. */
const sheaves: Draw = (c, p) => {
  const b = c.b;
  const w = p.w ?? 2,
    n = Math.round(w / 0.42);
  b.as(PLAIN, () =>
    inFrame(c, p, p.y ?? 0, () => {
      for (let i = 0; i < n; i++) {
        const x = -w / 2 + (i + 0.5) * (w / n);
        const tone = i % 2 ? "#d8b35a" : "#c79f48";
        b.cyl(x, 0, -0.16, 0.13, 0.42, tone, 8, "solid", 0.55);
        b.cyl(x, 0.42, -0.16, 0.075, 0.42, tone, 8, "solid", 2.4);
        b.cyl(x, 0.38, -0.16, 0.085, 0.07, "#8a5a2c", 8);
      }
      b.box(0, -0.05, -0.16, w, 0.05, 0.32, "#6f5a42");
    }),
  );
};

/** Two millstones on a timber frame; the shaft turns a wooden crown wheel under the ceiling. */
const mill: Draw = (c, p) => {
  const b = c.b;
  const top = p.h ?? 3.2,
    crown = top - 0.62;
  inFrame(c, p, 0, () => {
    for (const x of [-0.75, 0.75]) for (const z of [-0.3, 0.35]) b.box(x, 0, z, 0.13, 0.62, 0.13, "#6e5338");
    b.box(0, 0.5, 0.02, 1.7, 0.12, 0.85, "#7f6242");
    b.as(STONE, () => {
      b.cyl(0, 0.62, 0, 0.44, 0.2, "#a5a097", 20);
      b.cyl(0, 0.85, 0, 0.44, 0.2, "#8f8a81", 20);
    });
    b.as(SACKING, () => {
      for (const [x, y, lean] of [
        [-0.72, 0.62, 0.1],
        [0.72, 0.62, -0.12],
      ] as const) {
        b.cyl(x, y, 0.1, 0.17, 0.42, "#e2dbc8", 8, "solid", 0.8, 0, lean);
        b.cyl(x - lean * 0.4, y + 0.42, 0.1, 0.1, 0.1, "#d2c9b2", 8, "solid", 1.3);
      }
    });
  });
  const turning = new GeoBag();
  turning.box(0, 1.05, 0, 0.14, crown - 1.0, 0.14, "#6e5338");
  turning.box(0, 1.06, 0, 0.6, 0.06, 0.08, "#3c4043");
  turning.cyl(0, crown, 0, 0.72, 0.12, "#8a6a45", 20);
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2;
    turning.box(Math.cos(a) * 0.62, crown - 0.16, Math.sin(a) * 0.62, 0.07, 0.17, 0.07, "#caa66d");
  }
  for (const a of [0, Math.PI / 2]) turning.boxC(0, crown + 0.14, 0, 1.3, 0.05, 0.12, "#6e5338", "solid", 0, a);
  const wheel = turning.build(mats());
  const [x, z] = wpos(p, 0, 0);
  wheel.position.set(x - Math.sin(p.yaw ?? 0) * 0.3, 0, z - Math.cos(p.yaw ?? 0) * 0.3);
  c.root.add(wheel);
  c.anims.push(({ t }) => {
    wheel.rotation.y = t * 0.35;
  });
};

/** Her Majesty, as wide as the wall allows, with a crown. */
const crabQueen: Draw = (c, p) => {
  const b = c.b;
  const k = (p.w ?? 2.6) / 2.6;
  b.as(PLAIN, () =>
    inFrame(c, p, p.y ?? 2.4, () => {
      b.geo(shellShape, 0, 0, -0.08, CRAB, "solid", 0, 0.44 * k, 0.33 * k, 0.13);
      for (let i = 0; i < 9; i++) b.sphere(Math.cos(i * 2.4) * 0.27 * k, Math.sin(i * 2.4) * 0.18 * k, -0.18, 0.03 * k, "#e8785a", 5);
      for (const s of [-1, 1]) {
        for (let i = 0; i < 3; i++) {
          const rise = (0.3 - i * 0.3) * k;
          const knee: Vec3 = [s * (0.86 - i * 0.05) * k, rise + 0.13 * k, -0.1];
          b.rod([s * 0.36 * k, rise * 0.4, -0.06], knee, 0.045 * k, CRAB, 6);
          b.rod(knee, [s * (1.3 - i * 0.16) * k, rise - 0.2 * k, -0.06], 0.036 * k, "#a02c20", 6, "solid", 0.35);
        }
        b.rod([s * 0.22 * k, -0.24 * k, -0.1], [s * 0.5 * k, -0.42 * k, -0.14], 0.05 * k, CRAB, 6);
        b.sphere(s * 0.6 * k, -0.42 * k, -0.14, 0.12 * k, CRAB, 7);
        b.rod([s * 0.6 * k, -0.38 * k, -0.14], [s * 0.8 * k, -0.34 * k, -0.14], 0.05 * k, CRAB, 5, "solid", 0.2);
        b.sphere(s * 0.13 * k, 0.12 * k, -0.24, 0.05 * k, "#f3ecdc", 6);
        b.sphere(s * 0.13 * k, 0.12 * k, -0.285, 0.024 * k, "#1d1a18", 5);
      }
      b.box(0, 0.3 * k, -0.1, 0.44 * k, 0.09 * k, 0.12, "#d9ab3c");
      for (const i of [-2, -1, 0, 1, 2])
        b.rod([i * 0.095 * k, 0.38 * k, -0.1], [i * 0.115 * k, (0.54 + (i % 2 ? 0 : 0.05)) * k, -0.1], 0.036 * k, "#d9ab3c", 5, "solid", 0.2);
    }),
  );
};

/** A reindeer's bones on wires, at a gallop along x. */
const bones: Draw = (c, p) => {
  const b = c.b;
  const y = p.y ?? 2.62,
    top = p.h ?? 3.2,
    bone = "#e9e2cf";
  const leg = (points: Vec3[], r: number) => {
    for (let i = 1; i < points.length; i++) b.rod(points[i - 1], points[i], r * (1 - i * 0.16), bone, 5);
    for (const q of points.slice(0, -1)) b.sphere(q[0], q[1], q[2], r * 1.7, bone, 5);
  };
  b.as(PLAIN, () =>
    inFrame(c, p, y, () => {
      for (let i = 0; i < 15; i++) {
        const x = -0.85 + i * 0.12;
        b.box(x, 0.1 + 0.05 * Math.sin(i * 0.35), 0, 0.075, 0.1, 0.06, bone);
      }
      for (let i = 0; i < 8; i++) {
        const x = -0.42 + i * 0.115,
          deep = 0.4 - Math.abs(i - 4.5) * 0.028;
        for (const s of [-1, 1]) {
          b.rod([x, 0.14, s * 0.03], [x - 0.02, 0.02, s * 0.17], 0.014, bone, 4);
          b.rod([x - 0.02, 0.02, s * 0.17], [x - 0.05, 0.12 - deep, s * 0.07], 0.012, bone, 4);
        }
      }
      b.rod([-0.45, -0.27, 0], [0.32, -0.24, 0], 0.022, bone, 5);
      b.rod([-0.85, 0.12, 0], [-1.18, 0.36, 0], 0.045, bone, 6);
      b.rod([-1.16, 0.4, 0], [-1.52, 0.22, 0], 0.085, bone, 7, "solid", 0.5);
      b.rod([-1.2, 0.27, 0], [-1.46, 0.14, 0], 0.03, bone, 5);
      for (const s of [-1, 1]) {
        b.sphere(-1.24, 0.38, s * 0.07, 0.026, "#1d1a18", 5);
        b.rod([-1.12, 0.44, s * 0.05], [-0.9, 0.5, s * 0.3], 0.026, "#b9a27c", 5);
        b.rod([-0.9, 0.5, s * 0.3], [-1.12, 0.52, s * 0.52], 0.02, "#b9a27c", 5, "solid", 0.5);
        b.rod([-1.05, 0.46, s * 0.12], [-1.36, 0.52, s * 0.2], 0.018, "#b9a27c", 5, "solid", 0.5);
        leg(
          [
            [-0.55, 0, s * 0.12],
            [-0.85, -0.22, s * 0.14],
            [-1.12, -0.3 - s * 0.05, s * 0.13],
            [-1.36, -0.2, s * 0.13],
          ],
          0.034,
        );
        leg(
          [
            [0.75, 0.05, s * 0.12],
            [0.88, -0.2, s * 0.14],
            [1.2, -0.24 - s * 0.05, s * 0.13],
            [1.46, -0.4, s * 0.13],
          ],
          0.036,
        );
      }
      for (const x of [-0.8, 0.6]) b.rod([x, 0.18, 0], [x, top - y, 0], 0.006, "#2c2e30", 4);
    }),
  );
};

/** The moon behind paper, with a pine branch bent under snow across it. */
const paperMoon: Draw = (c, p) => {
  const b = c.b;
  const r = (p.w ?? 2) / 2;
  b.as(PLAIN, () =>
    inFrame(c, p, p.y ?? 1.8, () => {
      b.cyl(0, 0, 0.02, r, 0.03, "#e9dcb4", 36, "glow", 1, -Math.PI / 2);
      b.geo(rim, 0, 0, -0.01, "#2a2622", "solid", 0, r, r, 0.6);
      const path: Vec3[] = [
        [r * 1.05, r * 0.45, -0.05],
        [r * 0.55, r * 0.42, -0.06],
        [r * 0.05, r * 0.2, -0.06],
        [-r * 0.45, -r * 0.15, -0.06],
      ];
      for (let i = 1; i < path.length; i++) b.rod(path[i - 1], path[i], 0.03 / i, "#2a2622", 5);
      for (let i = 0; i < 13; i++) {
        const t = 0.2 + (i / 13) * 2.75,
          k = Math.min(2, Math.floor(t)),
          f = t - k;
        const x = path[k][0] + (path[k + 1][0] - path[k][0]) * f,
          y = path[k][1] + (path[k + 1][1] - path[k][1]) * f;
        b.rod([x, y, -0.06], [x - 0.12 * r, y - 0.24 * r, -0.06], 0.016, "#2f4a3a", 4, "solid", 0.3);
        if (i % 3) b.boxC(x, y + 0.035, -0.065, 0.13 * r, 0.05, 0.05, "#f4f3ec", "solid", 0, 0, 0.45);
      }
    }),
  );
};

export const DINING_KEEPSAKES: Record<string, Draw> = {
  breadPole,
  ragRug,
  bakeOven,
  ties,
  bullwheel,
  crabLift,
  fellMural,
  dishes,
  steer,
  starCeiling,
  himmeli,
  sheaves,
  mill,
  crabQueen,
  bones,
  paperMoon,
};
