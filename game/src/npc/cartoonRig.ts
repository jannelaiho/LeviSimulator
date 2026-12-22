import * as THREE from "three";
import { TOON } from "../render/cartoon";
import { ACC, BLINK, FARM, FEAT, fixed, INST, loft, merge, prep, rough, shade, SHIN, SWAY, THIGH, TWO, UARM, WHITE, WOBBLE } from "./rig";

type G = THREE.BufferGeometry;
const S = THREE.SphereGeometry;

const HEAD = { y: 0.3, w: 0.25, h: 0.285, d: 0.235 };
function headScale(y: number): number {
  const n = (y - HEAD.y) / HEAD.h;
  return 1 - 0.16 * n;
}
function faceZ(x: number, y: number): number {
  const n = (y - HEAD.y) / HEAD.h;
  const r = Math.sqrt(Math.max(0, 1 - n * n)) * headScale(y);
  const k = Math.min(0.97, Math.abs(x) / Math.max(0.01, HEAD.w * r));
  return -HEAD.d * r * Math.sqrt(1 - k * k);
}
function ball(x: number, y: number, z: number, w: number, h: number, d: number, seg = 14): G {
  return new S(1, seg, Math.max(6, Math.round(seg * 0.7))).scale(w, h, d).translate(x, y, z);
}

function headShape(grow = 0, seg = 22): G {
  const g = new S(1, seg, Math.round(seg * 0.75));
  const p = g.getAttribute("position");
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    const k = 1 - 0.16 * y;
    p.setXYZ(i, p.getX(i) * (HEAD.w + grow) * k, HEAD.y + y * (HEAD.h + grow), p.getZ(i) * (HEAD.d + grow) * k);
  }
  g.computeVertexNormals();
  return g;
}

function onFace(outline: [number, number][], off: number): G {
  const cx = outline.reduce((s, p) => s + p[0], 0) / outline.length;
  const cy = outline.reduce((s, p) => s + p[1], 0) / outline.length;
  const rings = 4;
  const pos: number[] = [cx, cy, faceZ(cx, cy) - off];
  const idx: number[] = [];
  const n = outline.length;
  for (let r = 1; r <= rings; r++)
    for (const [x, y] of outline) {
      const px = cx + ((x - cx) * r) / rings,
        py = cy + ((y - cy) * r) / rings;
      pos.push(px, py, faceZ(px, py) - off);
    }
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    idx.push(0, 1 + i, 1 + j);
    for (let r = 0; r < rings - 1; r++) {
      const a = 1 + r * n + i,
        b = 1 + r * n + j;
      idx.push(a, a + n, b, b, a + n, b + n);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  if (g.getAttribute("normal").getZ(0) > 0) {
    for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]];
    g.setIndex(idx);
    g.computeVertexNormals();
  }
  return g;
}

function grin(w: number, top: number, depth: number, lift: number): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    out.push([-w + 2 * w * t, top + lift * (2 * t - 1) ** 2]);
  }
  for (let i = 1; i < 14; i++) {
    const a = (i / 14) * Math.PI;
    out.push([Math.cos(a) * w, top + lift * Math.cos(a) ** 2 - Math.sin(a) ** 0.8 * depth]);
  }
  return out;
}

function eyes(): G[] {
  const out: G[] = [];
  const y = 0.345,
    piv = 0.33;
  for (const s of [-1, 1]) {
    const x = s * 0.078;
    const z = faceZ(x, y);
    out.push(rough(fixed(ball(x, y, z + 0.004, 0.077, 0.098, 0.045, 18), 0xffffff, 0, BLINK, piv), 0.25));
    out.push(fixed(ball(x - s * 0.018, y - 0.004, z - 0.034, 0.036, 0.052, 0.014, 14), 0x14121c, 0, BLINK, piv));
    out.push(fixed(ball(x - s * 0.018 - 0.013, y + 0.02, z - 0.047, 0.012, 0.015, 0.005, 8), 0xffffff, 0, BLINK, piv));
    out.push(
      prep(new S(1, 18, 7, 0, Math.PI * 2, 0, Math.PI * 0.3), 0xf2d6cc, INST, 0, BLINK, piv)
        .scale(0.083, 0.104, 0.053)
        .rotateZ(s * -0.1)
        .translate(x, y + 0.001, z + 0.001),
    );
  }
  return out;
}

function headGeo(): G {
  const parts: G[] = [prep(headShape()), ...eyes()];
  parts.push(prep(ball(0, 0.245, faceZ(0, 0.245) - 0.045, 0.068, 0.06, 0.075, 16), 0xf4867c));
  for (const s of [-1, 1]) {
    parts.push(
      prep(
        onFace(
          Array.from({ length: 16 }, (_, i) => [s * 0.158 + 0.042 * Math.cos(i * s * 0.3927), 0.212 + 0.034 * Math.sin(i * s * 0.3927)]),
          0.003,
        ),
        0xf79488,
      ),
    );
    parts.push(prep(ball(s * 0.262, 0.28, 0.02, 0.036, 0.066, 0.05, 12), 0xf6b8a8));
    parts.push(
      prep(new THREE.CapsuleGeometry(0.022, 0.085, 4, 10), 0x9a9a9a, ACC)
        .rotateZ(Math.PI / 2 - s * 0.3)
        .translate(s * 0.09, 0.482, faceZ(s * 0.085, 0.42) - 0.045),
    );
  }
  parts.push(prep(new THREE.CylinderGeometry(0.1, 0.12, 0.12, 12), 0xf0d0c4).translate(0, 0, 0.01));
  parts.push(
    fixed(onFace(grin(0.125, 0.168, 0.088, 0.028), 0.004), 0x5a1220, FEAT.SMILE),
    fixed(
      onFace(
        grin(0.112, 0.167, 0.026, 0.024).map(([x, y]) => [x, y - 0.002]),
        0.008,
      ),
      0xffffff,
      FEAT.SMILE,
    ),
    fixed(ball(0.01, 0.103, faceZ(0, 0.103) + 0.004, 0.05, 0.02, 0.014, 10), 0xf2596a, FEAT.SMILE),
    fixed(ball(0, 0.135, faceZ(0, 0.135) + 0.002, 0.045, 0.055, 0.012, 14), 0x5a1220, FEAT.MOUTH_O),
    fixed(
      new THREE.TubeGeometry(
        new THREE.CatmullRomCurve3([-0.08, -0.04, 0, 0.04, 0.08].map((x, i) => new THREE.Vector3(x, 0.14 + (i % 2 ? 0.008 : -0.004), faceZ(x, 0.14) - 0.004))),
        12,
        0.009,
        6,
      ),
      0x5a1220,
      FEAT.FLAT,
    ),
  );
  for (const s of [-1, 1]) {
    parts.push(
      prep(ball(0, 0, 0, 0.088, 0.036, 0.038, 12), WHITE, ACC, FEAT.MUSTACHE)
        .rotateZ(s * 0.35)
        .translate(s * 0.07, 0.185, faceZ(0.07, 0.185) - 0.022),
      prep(ball(s * 0.225, 0.27, 0.07, 0.05, 0.15, 0.09, 12), WHITE, ACC, FEAT.HAIR),
    );
    for (let i = 0; i < 4; i++)
      parts.push(prep(ball(s * 0.235, 0.17 - i * 0.075, 0.01, 0.052 - i * 0.004, 0.05, 0.05, 10), WHITE, ACC, FEAT.BRAIDS, SWAY, 0.25));
    parts.push(fixed(ball(s * 0.235, -0.12, 0.01, 0.026, 0.026, 0.026, 8), 0xffd23a, FEAT.BRAIDS, SWAY, 0.25));
  }
  parts.push(
    prep(ball(0, 0.29, 0.085, 0.258, 0.235, 0.19, 18), WHITE, ACC, FEAT.HAIR),
    prep(ball(-0.05, 0.49, -0.15, 0.12, 0.05, 0.06, 12).rotateZ(0.05), WHITE, ACC, FEAT.HAIR),
    prep(ball(0, 0.12, 0.27, 0.075, 0.19, 0.075, 12), WHITE, ACC, FEAT.PONYTAIL, SWAY, 0.3),
  );
  const beard = headShape(0.035, 20);
  const bp = beard.getAttribute("position");
  for (let i = 0; i < bp.count; i++) {
    const y = bp.getY(i);
    if (y > 0.21) bp.setY(i, 0.21 + (y - 0.21) * 0.05);
    if (y > 0.21) {
      const k = 0.8;
      bp.setX(i, bp.getX(i) * k);
      bp.setZ(i, bp.getZ(i) * k);
    } else bp.setY(i, y - 0.05 * (0.21 - y) * 4);
  }
  beard.computeVertexNormals();
  parts.push(prep(beard, WHITE, ACC, FEAT.BEARD));
  return rough(merge(...parts), 0.55);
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

function furGeo(): G {
  const crown = prep(ball(0, 0.6, 0, 0.235, 0.13, 0.23, 18), 0xd8d8d8);
  const brim = prep(new THREE.TorusGeometry(0.215, 0.078, 10, 24))
    .rotateX(Math.PI / 2)
    .translate(0, 0.525, 0);
  const flaps = [-1, 1].map((s) =>
    prep(ball(0, 0, 0, 0.055, 0.15, 0.1, 12))
      .rotateZ(s * 0.5)
      .translate(s * 0.3, 0.4, 0.03),
  );
  return rough(merge(crown, brim, ...flaps, fixed(ball(0, 0.56, -0.28, 0.04, 0.05, 0.02, 10), 0xd23a3a)), 1);
}

const TORSO: [number, number, number][] = [
  [-0.2, 0.2, 0.17],
  [-0.12, 0.275, 0.24],
  [0, 0.288, 0.252],
  [0.12, 0.268, 0.236],
  [0.24, 0.235, 0.205],
  [0.36, 0.195, 0.17],
  [0.44, 0.16, 0.145],
  [0.5, 0.12, 0.115],
];
function torsoAt(y: number): [number, number] {
  let i = 0;
  while (i < TORSO.length - 2 && TORSO[i + 1]![0] < y) i++;
  const a = TORSO[i]!,
    b = TORSO[i + 1]!;
  const t = Math.min(1, Math.max(0, (y - a[0]) / (b[0] - a[0])));
  const u = t * t * (3 - 2 * t);
  const puff = y > -0.17 && y < 0.42 ? 0.03 * Math.abs(Math.sin((Math.PI * (y + 0.17)) / 0.147)) ** 0.7 : 0;
  return [a[1] + (b[1] - a[1]) * u + puff, a[2] + (b[2] - a[2]) * u + puff];
}
function torsoGeo(): G {
  const rows: { y: number; w: number; d: number; p: number }[] = [];
  for (let y = -0.2; y <= 0.501; y += 0.0184) {
    const [w, d] = torsoAt(y);
    rows.push({ y, w, d, p: 2.2 });
  }
  const body = prep(loft(rows, 26, 0.02, 0.01));
  shade(body, (_x, y) => {
    if (y < -0.17 || y > 0.42) return 1;
    return 0.72 + 0.28 * Math.min(1, Math.abs(Math.sin((Math.PI * (y + 0.17)) / 0.147)) * 2.4);
  });
  const tone = body.getAttribute("npcTone") as THREE.BufferAttribute;
  const pos = body.getAttribute("position");
  for (let i = 0; i < pos.count; i++) if (pos.getY(i) > 0.268) tone.setX(i, TWO);
  const parts: G[] = [body];
  for (let i = 0; i < 4; i++) {
    const y = -0.095 + i * 0.147;
    if (y > 0.36) continue;
    parts.push(fixed(ball(0, y, -torsoAt(y)[1] - 0.004, 0.032, 0.032, 0.016, 12), 0xfff3d0));
  }
  parts.push(
    prep(new THREE.TorusGeometry(0.225, 0.034, 8, 26), 0xd8d8d8, INST)
      .scale(1, 0.86, 1)
      .rotateX(Math.PI / 2)
      .translate(0, -0.185, 0),
    rough(
      fixed(new THREE.TorusGeometry(0.15, 0.07, 8, 18), 0xe8d8bc, FEAT.FUR_TRIM)
        .rotateX(Math.PI / 2 - 0.2)
        .translate(0, 0.47, 0.02),
      1,
    ),
    prep(ball(0, 0.14, 0.31, 0.19, 0.24, 0.12, 14), WHITE, ACC, FEAT.BACKPACK),
    prep(ball(0, 0.06, 0.41, 0.12, 0.09, 0.05, 12), 0xb8b8b8, ACC, FEAT.BACKPACK),
  );
  for (const s of [-1, 1])
    parts.push(
      prep(ball(0, 0, 0, 0.07, 0.05, 0.022, 12), 0xcfcfcf, INST, FEAT.POCKETS)
        .rotateY(s * -0.55)
        .rotateZ(s * 0.15)
        .translate(s * 0.155, 0.04, -0.225),
    );
  return rough(merge(...parts), 0.6);
}

function scarfGeo(): G {
  const ring = prep(new THREE.TorusGeometry(0.155, 0.068, 10, 26))
    .scale(1.1, 1, 0.95)
    .rotateX(Math.PI / 2 + 0.08)
    .translate(0, 0.475, -0.005);
  const tail = (x: number, len: number, rz: number) =>
    [0, 1, 2, 3].map((k) =>
      prep(
        loft(
          Array.from({ length: 5 }, (_, i) => {
            const t = (k + i / 4) / 4;
            return { y: -len * t, w: 0.05 + 0.022 * t, d: 0.024, cz: -0.03 * Math.sin(t * 2.6), p: 2.6 };
          }).reverse(),
          12,
          0.004,
          0.004,
        ),
        WHITE,
        k % 2 ? TWO : INST,
        0,
        SWAY,
        0.45,
      )
        .rotateZ(rz)
        .translate(x, 0.43, -0.245),
    );
  return rough(merge(ring, prep(ball(0.075, 0.44, -0.2, 0.07, 0.062, 0.055, 12)), ...tail(0.08, 0.36, 0.22), ...tail(0.06, 0.24, -0.16)), 0.95);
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

function lowBodyGeo(): G {
  const rows = [-0.19, -0.1, 0, 0.12, 0.24, 0.36, 0.46].map((y) => {
    const [w, d] = torsoAt(y);
    return { y, w, d };
  });
  const arms = [-1, 1].map((s) => prep(new THREE.CapsuleGeometry(0.09, 0.42, 3, 7).rotateZ(s * 0.18).translate(s * 0.33, 0.12, 0)));
  return merge(prep(loft(rows, 10, 0.01, 0.01)), ...arms);
}
function lowHeadGeo(): G {
  const eye = [-1, 1].flatMap((s) => [
    fixed(ball(s * 0.078, 0.345, faceZ(0.078, 0.345), 0.075, 0.095, 0.04, 7), 0xffffff),
    fixed(ball(s * 0.06, 0.34, faceZ(0.06, 0.34) - 0.04, 0.034, 0.05, 0.012, 6), 0x14121c),
  ]);
  return merge(
    prep(headShape(0, 12)),
    ...eye,
    prep(ball(0, 0.245, faceZ(0, 0.245) - 0.04, 0.065, 0.06, 0.07, 7), 0xf08a78),
    prep(new S(0.25, 10, 5, 0, Math.PI * 2, 0, Math.PI / 2).translate(0, 0.45, 0.01), WHITE, ACC),
  );
}
const legK = TOON.leg;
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
  for (let i = 0; i < tone.count; i++) tone.setW(i, tone.getW(i) * TOON.head);
  return g.scale(TOON.head, TOON.head, TOON.head);
}

export function cartoonParts(P: Record<string, number>): Map<number, G> {
  const pelvis = rough(prep(ball(0, 0.0, 0, 0.235, 0.17, 0.205, 18)), 0.8);
  return new Map<number, G>([
    [P.Pelvis!, pelvis],
    [P.Torso!, torsoGeo()],
    [P.Scarf!, scarfGeo()],
    [P.Head!, big(headGeo())],
    [P.Beanie!, big(beanieGeo().translate(0, 0.035, 0.02))],
    [P.Helmet!, big(helmetGeo().translate(0, 0.03, 0.02))],
    [P.Fur!, big(furGeo().translate(0, 0.03, 0.02))],
    [P.UArm!, rough(limb(UARM, 0.086, 0.088, 2, 0.018), 0.6)],
    [P.FArm!, rough(limb(FARM, 0.086, 0.078, 2, 0.018), 0.6)],
    [P.Glove!, gloveGeo()],
    [P.Thigh!, rough(limb(THIGH * legK, 0.125, 0.112, 1, 0), 0.8)],
    [P.Shin!, rough(limb(SHIN * legK, 0.112, 0.108, 1, 0.006), 0.8)],
    [P.Boot!, bootGeo()],
    [P.Ski!, skiGeo()],
    [P.Pole!, poleGeo()],
    [P.LowBody!, lowBodyGeo()],
    [P.LowHead!, big(lowHeadGeo())],
    [P.LowLeg!, lowLegGeo()],
    [P.LowFull!, lowFullGeo()],
  ]);
}
