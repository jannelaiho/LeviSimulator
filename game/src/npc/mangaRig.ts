import * as THREE from "three";
import { BODY, MANGA } from "../render/manga/mode";
import { bassistHead, mangaCap, mangaHead, mangaLowHead } from "./mangaHead";
import { ACC, FARM, FEAT, fixed, INST, loft, merge, prep, rough, setPartStyle, shade, SHIN, THIGH, TWO, UARM, WHITE, WOBBLE } from "./rig";

type G = THREE.BufferGeometry;
const S = THREE.SphereGeometry;

function ball(x: number, y: number, z: number, w: number, h: number, d: number, seg = 14): G {
  return new S(1, seg, Math.max(6, Math.round(seg * 0.7))).scale(w, h, d).translate(x, y, z);
}

function beanieGeo(): G {
  const rows: [number, number, number, number][] = [
    [0.47, 0.232, 0, 0],
    [0.53, 0.236, 0, 0],
    [0.6, 0.215, 0.005, 0.01],
    [0.67, 0.175, 0.022, 0.03],
    [0.73, 0.13, 0.05, 0.06],
    [0.77, 0.085, 0.085, 0.095],
    [0.785, 0.04, 0.115, 0.12],
  ];
  const dome = loft(
    rows.map(([y, r, cx, cz]) => ({ y, w: r, d: r * 0.96, cx, cz })),
    30,
    null,
    0.004,
  );
  const p = dome.getAttribute("position");
  for (let i = 0; i < p.count - 1; i++) {
    const [, r, cx, cz] = rows[Math.floor(i / 30)]!;
    const a = Math.atan2(p.getZ(i) - cz, p.getX(i) - cx);
    const k = 1 + 0.05 * Math.cos(a * 10) * Math.min(1, r / 0.15);
    p.setX(i, cx + (p.getX(i) - cx) * k);
    p.setZ(i, cz + (p.getZ(i) - cz) * k);
  }
  dome.computeVertexNormals();
  const cuff = new THREE.TorusGeometry(0.215, 0.05, 12, 40);
  const cp = cuff.getAttribute("position");
  for (let i = 0; i < cp.count; i++) {
    const a = Math.atan2(cp.getY(i), cp.getX(i));
    const k = 1 + 0.02 * Math.cos(a * 20);
    cp.setXYZ(i, cp.getX(i) * k, cp.getY(i) * k, cp.getZ(i) * 1.15);
  }
  cuff.computeVertexNormals();
  return rough(
    merge(
      prep(dome),
      prep(cuff, 0xf4f4f4, TWO)
        .rotateX(Math.PI / 2 - 0.06)
        .translate(0, 0.505, 0.005),
      prep(new THREE.TorusGeometry(0.205, 0.022, 8, 30), WHITE, ACC, FEAT.STRIPE)
        .rotateX(Math.PI / 2)
        .translate(0.008, 0.61, 0.013),
      prep(new THREE.IcosahedronGeometry(0.095, 3), WHITE, ACC, 0, WOBBLE, 0.7).translate(0.15, 0.775, 0.15),
      ...goggles(FEAT.GOGGLES_UP, 0.56),
    ),
    0.95,
  );
}

function goggles(feat: number, y: number): G[] {
  return [
    fixed(new THREE.TorusGeometry(0.225, 0.022, 6, 28).scale(1, 1, 1.6).rotateX(Math.PI / 2), 0x22222c, feat).translate(0, y, 0.01),
    fixed(ball(0, 0, 0, 0.17, 0.075, 0.06, 18), 0x22222c, feat)
      .rotateX(-0.25)
      .translate(0, y, -0.2),
    rough(fixed(ball(0, 0, 0, 0.145, 0.055, 0.05, 18), 0xff9a2e, feat), 0.1, true)
      .rotateX(-0.25)
      .translate(0, y + 0.003, -0.222),
    fixed(ball(-0.06, 0.025, -0.045, 0.03, 0.01, 0.008, 8), 0xfff2c8, feat)
      .rotateX(-0.25)
      .translate(0, y + 0.003, -0.222),
  ];
}

function helmetGeo(): G {
  const shell = new S(1, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.52).scale(0.285, 0.3, 0.285).translate(0, 0.44, 0.02);
  const rim = new THREE.TorusGeometry(0.278, 0.024, 8, 28).rotateX(Math.PI / 2).translate(0, 0.435, 0.02);
  const stripe = new THREE.TorusGeometry(0.296, 0.03, 6, 20, Math.PI)
    .scale(1, 1, 1.6)
    .rotateY(Math.PI / 2)
    .translate(0, 0.44, 0.02);
  const pads = [-1, 1].map((s) => prep(ball(s * 0.265, 0.34, 0.03, 0.045, 0.11, 0.09, 12), 0x4a4a55));
  return rough(merge(prep(shell), prep(rim, 0x9a9aa0), prep(stripe, WHITE, ACC), ...pads, ...goggles(0, 0.53)), 0.35);
}

const TORSO: [number, number, number, number][] = [
  [-0.23, 0.22, 0.21, -0.01],
  [-0.15, 0.32, 0.3, -0.045],
  [-0.03, 0.35, 0.345, -0.075],
  [0.1, 0.33, 0.32, -0.06],
  [0.24, 0.285, 0.25, -0.01],
  [0.35, 0.24, 0.2, 0.025],
  [0.43, 0.17, 0.155, 0.02],
  [0.5, 0.11, 0.11, 0],
];
function torsoAt(y: number): [number, number, number] {
  let i = 0;
  while (i < TORSO.length - 2 && TORSO[i + 1]![0] < y) i++;
  const a = TORSO[i]!,
    b = TORSO[i + 1]!;
  const t = Math.min(1, Math.max(0, (y - a[0]) / (b[0] - a[0])));
  return [a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, a[3] + (b[3] - a[3]) * t];
}
function torsoBand(y0: number, y1: number, grow: number, tilt = 0): G {
  const rows = [y0, (y0 + y1) / 2, y1].map((y) => {
    const [w, d, cz] = torsoAt(y);
    return { y, w: w + grow, d: d + grow, cz };
  });
  return loft(rows, 26, null, null).rotateZ(tilt);
}
function brace(x: number): G {
  const pos: number[] = [],
    idx: number[] = [];
  const n = 10;
  for (let i = 0; i <= n; i++) {
    const y = 0.06 + (0.36 * i) / n,
      [w, d, cz] = torsoAt(y);
    for (const dx of [-0.027, 0.027]) {
      const q = x * (1 - 0.25 * (i / n)) + dx;
      pos.push(q, y, cz - (d + 0.02) * Math.sqrt(Math.max(0, 1 - (q / (w + 0.02)) ** 2)));
    }
    if (i) idx.push(i * 2 - 2, i * 2, i * 2 - 1, i * 2 - 1, i * 2, i * 2 + 1, i * 2 - 2, i * 2 - 1, i * 2, i * 2 - 1, i * 2 + 1, i * 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const nor = g.getAttribute("normal");
  for (let i = 0; i < nor.count; i++) nor.setXYZ(i, x * 2, 0.3, -1);
  return g;
}
function torsoGeo(): G {
  const rows: { y: number; w: number; d: number; cz: number; p: number }[] = [];
  for (let y = -0.23; y <= 0.501; y += 0.03) {
    const [w, d, cz] = torsoAt(y);
    const sag = y < 0.02 ? 1 + 0.035 * Math.sin(y * 55) : 1;
    rows.push({ y, w: w * sag, d: d * sag, cz, p: 2.15 });
  }
  const [, zd, zc] = torsoAt(0.1);
  return rough(
    merge(
      prep(loft(rows, 26, 0.02, 0.01)),
      fixed(torsoBand(-0.02, 0.06, 0.022, 0.05), 0xffffff, FEAT.REFLECT),
      fixed(brace(-0.13), 0xffffff, FEAT.REFLECT),
      fixed(brace(0.13), 0xffffff, FEAT.REFLECT),
      prep(new THREE.TorusGeometry(0.14, 0.06, 8, 20))
        .rotateX(Math.PI / 2 - 0.12)
        .translate(0, 0.43, 0.005),
      prep(new THREE.BoxGeometry(0.1, 0.09, 0.02), 0xffffff, TWO, FEAT.POCKETS)
        .rotateZ(-0.06)
        .translate(0.01, 0.17, zc - zd - 0.0),
      prep(ball(0, 0.14, 0.31, 0.19, 0.24, 0.12, 14), WHITE, ACC, FEAT.BACKPACK),
    ),
    0.6,
  );
}
function scarfGeo(): G {
  return prep(new THREE.TorusGeometry(0.15, 0.05, 8, 22))
    .rotateX(Math.PI / 2 + 0.1)
    .translate(0, 0.45, -0.01);
}

function limb(len: number, r0: number, r1: number, puffs: number, puff: number, src = INST): G {
  const rows: { y: number; w: number; d: number }[] = [];
  const n = 22;
  for (let k = 1; k < 4; k++) {
    const a = (k / 4) * (Math.PI / 2);
    rows.push({ y: -len - r1 * 0.55 * Math.cos(a), w: r1 * Math.sin(a), d: r1 * Math.sin(a) });
  }
  for (let i = 0; i <= n; i++) {
    const t = 1 - i / n;
    const r = r0 + (r1 - r0) * t + puff * Math.abs(Math.sin(Math.PI * t * puffs)) ** 0.7;
    rows.push({ y: -len * t, w: r, d: r });
  }
  for (let k = 3; k >= 1; k--) {
    const a = (k / 4) * (Math.PI / 2);
    rows.push({ y: r0 * 0.6 * Math.cos(a), w: r0 * Math.sin(a), d: r0 * Math.sin(a) });
  }
  const g = prep(loft(rows, 16, 0.01, 0.01), WHITE, src);
  return shade(g, (_x, y) => (y > 0 || y < -len || puff === 0 ? 1 : 0.76 + 0.24 * Math.min(1, Math.abs(Math.sin((Math.PI * -y * puffs) / len)) * 2.4)));
}

function gloveGeo(): G {
  return rough(
    merge(
      prep(new THREE.TorusGeometry(0.072, 0.034, 8, 20), 0xffffff, TWO)
        .rotateX(Math.PI / 2)
        .translate(0, -FARM + 0.02, 0),
      prep(ball(0, -FARM - 0.085, -0.004, 0.078, 0.108, 0.1, 16)),
      prep(ball(0, 0, 0, 0.036, 0.062, 0.04, 10))
        .rotateX(-0.75)
        .translate(0.004, -FARM - 0.05, -0.1),
    ),
    0.8,
  );
}

function bootGeo(): G {
  const parts = [
    prep(ball(0, 0.0, 0.015, 0.108, 0.1, 0.115, 16)),
    prep(ball(0, -0.012, -0.12, 0.118, 0.088, 0.15, 16)),
    prep(new THREE.TorusGeometry(0.095, 0.036, 8, 20), 0xffffff, TWO)
      .rotateX(Math.PI / 2)
      .translate(0, 0.075, 0.01),
    fixed(
      loft(
        [
          { y: -0.108, w: 0.118, d: 0.215, p: 2.4 },
          { y: -0.09, w: 0.13, d: 0.23, p: 2.4 },
          { y: -0.062, w: 0.13, d: 0.23, p: 2.4 },
          { y: -0.05, w: 0.115, d: 0.21, p: 2.4 },
        ],
        24,
        0.001,
        0.001,
      ),
      0x2a2430,
    ).translate(0, 0, -0.06),
  ];
  for (let i = 0; i < 2; i++)
    parts.push(
      fixed(new THREE.CapsuleGeometry(0.013, 0.09, 3, 8).rotateZ(Math.PI / 2), 0xffffff, FEAT.LACES)
        .rotateY(i ? 0.25 : -0.25)
        .translate(0, 0.075 - i * 0.022, -0.1 - i * 0.055),
    );
  return rough(merge(...parts), 0.45);
}

function skiGeo(): G {
  const rows: { y: number; w: number; d: number; cz: number }[] = [];
  const N = 26;
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const z = 0.68 - t * 1.5;
    const tip = Math.max(0, (t - 0.76) / 0.24);
    const tail = Math.max(0, (0.1 - t) / 0.1);
    const w = 0.082 * Math.sqrt(Math.max(0.02, 1 - tip ** 3 * 0.9 - tail ** 2 * 0.6)) + 0.012 * Math.sin(t * Math.PI * 2 + 1.2);
    rows.push({ y: z, w, d: 0.024, cz: -0.13 + 0.27 * tip ** 2 + 0.05 * tail ** 2 });
  }
  const g = loft(rows.slice().reverse(), 10, 0.01, 0.01);
  const p = g.getAttribute("position");
  for (let i = 0; i < p.count; i++) p.setXYZ(i, p.getX(i), p.getZ(i), p.getY(i));
  const ix = g.index!;
  for (let i = 0; i < ix.count; i += 3) {
    const a = ix.getX(i + 1);
    ix.setX(i + 1, ix.getX(i + 2));
    ix.setX(i + 2, a);
  }
  g.computeVertexNormals();
  const stripes = [-0.36, -0.47].map((z) => fixed(ball(0, -0.105, z, 0.07, 0.008, 0.03, 10), 0xffffff));
  return merge(prep(g), fixed(ball(0, -0.108, -0.06, 0.09, 0.03, 0.2, 12), 0x2a2430), ...stripes);
}

function poleGeo(): G {
  return merge(
    prep(new THREE.CylinderGeometry(0.018, 0.015, 1.1, 8), 0xf0f0f4).translate(0, -0.55, 0),
    fixed(new THREE.CapsuleGeometry(0.032, 0.13, 4, 10), 0x2a2430).translate(0, -0.02, 0),
    prep(new THREE.TorusGeometry(0.07, 0.02, 6, 16))
      .rotateX(Math.PI / 2)
      .translate(0, -1.0, 0),
    fixed(new THREE.CylinderGeometry(0.012, 0.012, 0.13, 6).rotateZ(Math.PI / 2), 0x2a2430).translate(0, -1.0, 0),
  );
}

function shovelGeo(): G {
  const scoop = loft(
    [-0.24, -0.12, 0, 0.12, 0.2].map((y, i) => ({ y, w: [0.25, 0.27, 0.265, 0.22, 0.05][i]!, d: 0.016, cz: -0.05 + 1.1 * y * y, p: 5 })),
    20,
    0.002,
    0.002,
  );
  return merge(
    fixed(new THREE.CylinderGeometry(0.02, 0.02, 1.15, 7), 0xffffff).translate(0, -0.3, 0),
    fixed(new THREE.CapsuleGeometry(0.024, 0.13, 3, 7).rotateZ(Math.PI / 2), 0x040405).translate(0, 0.28, 0),
    prep(scoop).translate(0, -0.98, -0.02),
  );
}

function lowBodyGeo(): G {
  const rows = [-0.19, -0.1, 0, 0.12, 0.24, 0.36, 0.46].map((y) => {
    const [w, d, cz] = torsoAt(y);
    return { y, w, d, cz };
  });
  const arms = [-1, 1].map((s) => prep(new THREE.CapsuleGeometry(0.09, 0.42, 3, 7).rotateZ(s * 0.18).translate(s * 0.33, 0.12, 0)));
  return merge(prep(loft(rows, 10, 0.01, 0.01)), ...arms);
}
const legK = BODY.leg;
function lowLegGeo(): G {
  return merge(prep(new THREE.CapsuleGeometry(0.1, 0.36, 2, 7)).translate(0, -0.25, 0), prep(ball(0, -0.54, -0.07, 0.11, 0.08, 0.18, 8), 0x404040));
}
function lowFullGeo(): G {
  return merge(
    prep(ball(0, 0.9, 0, 0.34, 0.33, 0.25, 9)),
    prep(ball(-0.12, 0.3, 0, 0.11, 0.32, 0.12, 6), 0x404040),
    prep(ball(0.12, 0.3, 0, 0.11, 0.32, 0.12, 6), 0x404040),
    prep(ball(0, 1.42, 0, 0.25, 0.28, 0.24, 8), 0xe8c0a8),
    prep(ball(0, 1.62, 0.02, 0.25, 0.17, 0.25, 8), 0xb0b0b0),
  );
}

function big(g: G): G {
  const tone = g.getAttribute("npcTone") as THREE.BufferAttribute;
  for (let i = 0; i < tone.count; i++) tone.setW(i, tone.getW(i) * BODY.head);
  return g.scale(BODY.head, BODY.head, BODY.head);
}

const BLACK = 0x040405;
const CARD = 0xffffff;

/** Thin stage coat, wrong for the weather: high collar, white shirt front, hem to the knee. */
function gigCoat(): G {
  const rows: [number, number, number, number][] = [
    [-0.52, 0.27, 0.23, 0.04],
    [-0.4, 0.235, 0.2, 0.025],
    [-0.2, 0.19, 0.16, 0.01],
    [0, 0.155, 0.125, 0],
    [0.14, 0.165, 0.125, 0],
    [0.3, 0.2, 0.135, 0.01],
    [0.39, 0.185, 0.125, 0.015],
    [0.45, 0.1, 0.09, 0.01],
  ];
  const body = prep(
    loft(
      rows.map(([y, w, d, cz]) => ({ y, w, d, cz, p: 2.3 })),
      22,
      null,
      0.01,
    ),
  );
  const strip = (pts: [number, number, number][], lift: number, c: number) => {
    const pos: number[] = [],
      idx: number[] = [];
    pts.forEach(([y, l, r], i) => {
      const k = rows.findIndex((q) => q[0] >= y),
        b = rows[Math.max(1, k)]!,
        a = rows[Math.max(1, k) - 1]!;
      const t = (y - a[0]) / (b[0] - a[0]);
      const d = a[2] + (b[2] - a[2]) * t,
        w = a[1] + (b[1] - a[1]) * t,
        cz = a[3] + (b[3] - a[3]) * t;
      for (const x of [l, r]) pos.push(x, y, cz - d * (1 - Math.min(0.99, Math.abs(x) / w) ** 2.3) ** (1 / 2.3) - lift);
      if (i) idx.push(i * 2 - 2, i * 2, i * 2 - 1, i * 2 - 1, i * 2, i * 2 + 1, i * 2 - 2, i * 2 - 1, i * 2, i * 2 - 1, i * 2 + 1, i * 2);
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    const n = g.getAttribute("normal");
    for (let i = 0; i < n.count; i++) n.setXYZ(i, -0.2, 1.1, -1);
    return fixed(g, c);
  };
  const lapel = (s: number) =>
    prep(new THREE.BoxGeometry(0.1, 0.2, 0.02))
      .rotateZ(s * 0.42)
      .rotateY(s * -0.5)
      .translate(s * 0.105, 0.46, -0.07);
  const buttons = [0.26, 0.14, 0.02, -0.1].map((y) =>
    strip(
      [
        [y - 0.011, -0.004, 0.018],
        [y + 0.011, -0.004, 0.018],
      ],
      0.02,
      BLACK,
    ),
  );
  return rough(
    merge(
      body,
      strip(
        [
          [-0.19, -0.02, 0.035],
          [0, -0.035, 0.05],
          [0.15, -0.05, 0.062],
          [0.3, -0.07, 0.08],
          [0.4, -0.05, 0.055],
        ],
        0.012,
        CARD,
      ),
      strip(
        [
          [0.17, 0.0, 0.012],
          [0.3, -0.008, 0.016],
          [0.4, -0.018, 0.026],
        ],
        0.017,
        BLACK,
      ),
      ...buttons,
      lapel(-1),
      lapel(1),
      strip(
        [
          [-0.02, -0.16, -0.12],
          [0.14, -0.165, -0.115],
          [0.3, -0.17, -0.11],
          [0.4, -0.15, -0.09],
        ],
        0.02,
        CARD,
      ),
      strip(
        [
          [-0.02, 0.11, 0.15],
          [0.14, 0.115, 0.165],
          [0.3, 0.12, 0.17],
          [0.4, 0.1, 0.15],
        ],
        0.02,
        CARD,
      ),
    ),
    0.6,
  );
}

/** A double bass in its hard case, taller than its owner, snow on its shoulders and thirty years of stickers. */
function bassCase(): G {
  const outline: [number, number][] = [
    [-0.4, 0.16],
    [-0.37, 0.27],
    [-0.27, 0.35],
    [-0.12, 0.365],
    [0.02, 0.32],
    [0.14, 0.255],
    [0.25, 0.25],
    [0.37, 0.285],
    [0.49, 0.275],
    [0.6, 0.2],
    [0.7, 0.115],
    [0.82, 0.092],
    [1.1, 0.084],
    [1.24, 0.1],
    [1.34, 0.085],
    [1.37, 0.04],
  ];
  const lean = (g: G) => g.rotateX(0.1).rotateZ(0.11).translate(0.03, -0.02, 0.36);
  const shell = loft(
    outline.map(([y, w]) => ({ y, w, d: y > 0.65 ? 0.085 : 0.175 - 0.05 * Math.max(0, y), p: 4 })),
    28,
    0.01,
    0.01,
  );
  const label = (x: number, y: number, w: number, h: number, r: number, c: number, back = 1) =>
    fixed(new THREE.BoxGeometry(w, h, 0.01), c)
      .rotateZ(r)
      .translate(x, y, back * 0.182);
  const rim = (y0: number, y1: number, grow: number) => {
    const pick = outline.filter(([y]) => y >= y0 && y <= y1);
    return fixed(
      loft(
        pick.map(([y, w]) => ({ y, w: w + grow, d: 0.02, p: 3 })),
        20,
        0.002,
        0.002,
      ),
      CARD,
    );
  };
  const snow = (x: number, y: number, w: number, r: number) =>
    fixed(new THREE.SphereGeometry(1, 12, 7).scale(w, 0.05, 0.13).rotateZ(r), CARD).translate(x, y, 0);
  const parts = [
    prep(shell),
    rim(-0.4, 1.37, 0.009),
    label(-0.13, -0.14, 0.2, 0.12, 0.2, CARD),
    label(-0.13, -0.12, 0.15, 0.018, 0.2, BLACK).translate(0, 0, 0.004),
    label(-0.12, -0.16, 0.12, 0.018, 0.2, BLACK).translate(0, 0, 0.004),
    label(0.14, 0.05, 0.13, 0.15, -0.25, CARD),
    label(0.14, 0.05, 0.075, 0.09, -0.25, BLACK).translate(0, 0, 0.004),
    label(-0.05, 0.36, 0.24, 0.07, -0.1, CARD),
    snow(-0.2, 0.55, 0.1, 0.75),
    snow(0.2, 0.55, 0.1, -0.75),
    snow(0.0, 1.38, 0.07, 0.1),
  ];
  for (const y of [-0.2, 0.42])
    for (const s of [-1, 1]) parts.push(fixed(new THREE.BoxGeometry(0.03, 0.06, 0.05), CARD).translate(s * (y < 0 ? 0.36 : 0.285), y, 0));
  return rough(merge(...parts.map(lean)), 0.6);
}

/** A bony fist: four separate knuckled fingers and a thumb, coat cuff above it. */
function gigHand(): G {
  const y = -FARM - 0.055;
  const finger = (i: number) =>
    prep(new THREE.BoxGeometry(0.07, 0.022, 0.05)).translate(0, y + 0.036 - i * 0.026, -0.052 - 0.007 * Math.sin((i / 3) * Math.PI));
  const gap = (i: number) => fixed(new THREE.BoxGeometry(0.062, 0.007, 0.05), BLACK).translate(0, y + 0.023 - i * 0.026, -0.046);
  return rough(
    merge(
      prep(new THREE.BoxGeometry(0.062, 0.11, 0.075)).translate(0, y, 0.002),
      ...[0, 1, 2, 3].map(finger),
      ...[0, 1, 2].map(gap),
      prep(new THREE.BoxGeometry(0.026, 0.07, 0.03))
        .rotateX(0.7)
        .translate(0.04, y + 0.02, -0.04),
      fixed(new THREE.CylinderGeometry(0.068, 0.078, 0.07, 9), BLACK).translate(0, -FARM + 0.045, 0),
      fixed(new THREE.CylinderGeometry(0.056, 0.056, 0.02, 9), CARD).translate(0, -FARM + 0.005, 0),
    ),
    0.6,
  );
}

function squeezeCase(): G {
  const y = -0.23;
  return rough(
    merge(
      prep(new THREE.BoxGeometry(0.2, 0.36, 0.44)).translate(0, y, 0),
      fixed(new THREE.BoxGeometry(0.208, 0.02, 0.448), CARD).translate(0, y + 0.06, 0),
      fixed(new THREE.TorusGeometry(0.05, 0.013, 5, 10).rotateY(Math.PI / 2), BLACK).translate(0, -0.05, 0),
      ...[-1, 1].flatMap((s) => [-1, 1].flatMap((h) => [fixed(new THREE.BoxGeometry(0.215, 0.05, 0.05), CARD).translate(0, y + h * 0.16, s * 0.2)])),
      fixed(new THREE.BoxGeometry(0.212, 0.1, 0.17), CARD)
        .rotateX(0.2)
        .translate(0, y - 0.05, 0.02),
      fixed(new THREE.SphereGeometry(1, 10, 6).scale(0.1, 0.03, 0.2), CARD).translate(0, y + 0.185, 0.02),
    ),
    0.6,
  ).scale(0.88, 0.85, 0.88);
}

export function mangaParts(P: Record<string, number>): Map<number, G> {
  const pelvis = rough(prep(ball(0, 0.0, 0, 0.235, 0.17, 0.205, 18)), 0.8);
  return new Map<number, G>([
    [P.Pelvis!, pelvis.scale(1.05, 1, 1.05)],
    [P.Torso!, torsoGeo()],
    [P.Scarf!, scarfGeo()],
    [P.Head!, big(mangaHead())],
    [P.Beanie!, big(beanieGeo().scale(0.86, 0.72, 0.9).translate(0, 0.085, 0.01))],
    [P.Helmet!, big(helmetGeo().scale(0.8, 0.85, 0.85).translate(0, 0.02, 0.01))],
    [P.Fur!, big(mangaCap())],
    [P.UArm!, rough(limb(UARM, 0.1, 0.09, 1, 0.008), 0.6)],
    [P.FArm!, rough(limb(FARM, 0.09, 0.083, 1, 0.01), 0.6)],
    [P.Glove!, gloveGeo()],
    [P.Thigh!, rough(limb(THIGH * legK, 0.16, 0.13, 1, 0), 0.8)],
    [P.Shin!, rough(limb(SHIN * legK, 0.13, 0.142, 1, 0.012), 0.8)],
    [P.Boot!, bootGeo()],
    [P.Ski!, skiGeo()],
    [P.Pole!, poleGeo()],
    [P.Shovel!, shovelGeo()],
    [P.BassCase!, bassCase()],
    [P.GigCoat!, gigCoat()],
    [P.GigHead!, bassistHead()],
    [P.SqueezeCase!, squeezeCase()],
    [P.GigHand!, gigHand()],
    [P.LowBody!, lowBodyGeo()],
    [P.LowHead!, big(mangaLowHead())],
    [P.LowLeg!, lowLegGeo()],
    [P.LowFull!, lowFullGeo()],
  ]);
}

if (MANGA) setPartStyle(mangaParts);
