import * as THREE from "three";

type G = THREE.BufferGeometry;

export interface FigureKit {
  prep: (g: G, c?: THREE.ColorRepresentation, src?: number, feat?: number, anim?: number, pivot?: number) => G;
  merge: (...gs: G[]) => G;
  loft: (rings: { y: number; w: number; d: number; p?: number; cx?: number; cz?: number }[], seg: number, bot?: number | null, top?: number | null) => G;
  rough: (g: G, r: number, force?: boolean) => G;
  part: Record<string, number>;
  feat: Record<string, number>;
  src: { INST: number; FIXED: number; ACC: number; TWO: number; CLOTH: number; BLINK: number; SWAY: number; WOBBLE: number };
  farm: number;
  uarm: number;
  thigh: number;
  shin: number;
}

export const LEG_K = 0.66;
export const ANKLE = 0.135;
export const HEAD_K = 1.72;
const BIG = 1.17;
export const EYE_Y = 0.236;
const EYE = 0.215;
const KNIT = 0.95;
const FELT = 0.88;
const CLAY_R = 0.6;

const ball = (r: number, sx = 1, sy = 1, sz = 1, w = 14, h = 10) => new THREE.SphereGeometry(r, w, h).scale(sx, sy, sz);
const roll = (r: number, len: number) => new THREE.CapsuleGeometry(r, len, 4, 8).rotateZ(Math.PI / 2);

function face(k: FigureKit): G {
  const { prep, merge, src, feat } = k;
  const fixed = (g: G, c: THREE.ColorRepresentation, f = 0, a = 0) => prep(g, c, src.FIXED, f, a);
  const parts: G[] = [];
  const skull = ball(1, 0.158, 0.172, 0.156, 24, 18);
  const p = skull.getAttribute("position");
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = p.getY(i),
      z = p.getZ(i);
    const jowl = Math.exp(-(((y + 0.07) / 0.07) ** 2)) * 0.1;
    let push = 0;
    for (const s of [-1, 1]) push += Math.exp(-(((x - s * 0.055) / 0.036) ** 2) - ((y - 0.02) / 0.036) ** 2);
    p.setXYZ(i, x * (1 + jowl), y, z * (1 + jowl * 0.6) + (z < 0 ? push * 0.016 : 0));
  }
  skull.computeVertexNormals();
  parts.push(prep(skull).translate(0, 0.195, 0));
  parts.push(prep(ball(0.033, 1.05, 0.92, 0.95), 0xffc4b0).translate(0, 0.178, -0.168));
  for (const s of [-1, 1]) {
    parts.push(prep(ball(0.036, 0.55, 1.1, 0.85), 0xf6d2c4).translate(s * 0.16, 0.185, 0.006));
    parts.push(prep(ball(0.018, 0.5, 1, 0.8, 8, 6), 0xd99a88).translate(s * 0.176, 0.183, -0.004));
    parts.push(k.rough(fixed(ball(0.0225, 0.92, 1.12, 0.7), 0x17130f, 0, src.BLINK), 0.2).translate(s * 0.054, EYE, -0.146));
    parts.push(fixed(ball(0.0062, 1, 1, 0.6, 8, 6), 0xffffff, 0, src.BLINK).translate(s * 0.054 - 0.008, EYE + 0.01, -0.1625));
    parts.push(prep(ball(0.026, 1.05, 0.85, 0.35), 0xffb9aa).translate(s * 0.094, 0.15, -0.129));
    parts.push(
      prep(roll(0.0088, 0.04), 0xffffff, src.ACC)
        .rotateZ(s * -0.16)
        .rotateY(s * -0.32)
        .translate(s * 0.058, 0.266, -0.143),
    );
  }
  parts.push(
    fixed(new THREE.TorusGeometry(0.043, 0.0078, 6, 14, Math.PI * 0.72), 0x7e2f2b, feat.SMILE)
      .rotateZ(Math.PI * 1.14)
      .rotateX(-0.22)
      .translate(0, 0.146, -0.147),
    fixed(ball(1, 0.024, 0.03, 0.013), 0x5a1f1d, feat.MOUTH_O).translate(0, 0.108, -0.146),
    fixed(ball(1, 0.014, 0.012, 0.008), 0xd96a66, feat.MOUTH_O).translate(0, 0.093, -0.152),
    fixed(roll(0.0078, 0.05), 0x8c3f38, feat.FLAT).translate(0, 0.114, -0.15),
  );
  const lump = (x: number, y: number, z: number, r: number, f: number, sy = 1, anim = 0, piv = 0) =>
    prep(ball(r, 1, sy, 0.8, 10, 7), 0xffffff, src.ACC, f, anim, piv).translate(x, y, z);
  for (let i = 0; i < 9; i++) {
    const a = ((i - 4) / 4) * 1.25;
    parts.push(lump(Math.sin(a) * 0.142, 0.083 + (1 - Math.cos(a)) * 0.07, -Math.cos(a) * 0.137, 0.041, feat.BEARD, 1.15));
    if (i > 1 && i < 7) parts.push(lump(Math.sin(a) * 0.1, 0.045, -Math.cos(a) * 0.125, 0.038, feat.BEARD, 1.2));
  }
  for (const s of [-1, 1]) {
    parts.push(
      prep(roll(0.0145, 0.036), 0xffffff, src.ACC, feat.MUSTACHE)
        .rotateZ(s * -0.32)
        .translate(s * 0.032, 0.15, -0.166),
    );
    for (let i = 0; i < 4; i++) parts.push(lump(s * 0.142, 0.13 - i * 0.047, 0.035, 0.032 - i * 0.003, feat.BRAIDS, 1, src.SWAY, 0.17));
  }
  for (let i = 0; i < 13; i++) {
    const a = 0.92 + (i / 12) * (Math.PI * 2 - 1.84);
    const s = new THREE.CapsuleGeometry(0.024, 0.075, 3, 7).rotateX(0.1).translate(0, 0.182, -0.152).applyMatrix4(new THREE.Matrix4().makeRotationY(a));
    parts.push(prep(s, i % 2 ? 0xffffff : 0xdcdcdc, src.ACC, feat.HAIR));
  }
  for (let i = 0; i < 5; i++)
    parts.push(
      prep(new THREE.CapsuleGeometry(0.019, 0.05, 3, 7), i % 2 ? 0xffffff : 0xdcdcdc, src.ACC, feat.HAIR)
        .rotateZ(0.9 - i * 0.12)
        .translate(-0.05 + i * 0.025, 0.296, -0.113),
    );
  for (let i = 0; i < 4; i++) parts.push(lump(0, 0.17 - i * 0.05, 0.19 + i * 0.012, 0.04 - i * 0.005, feat.PONYTAIL, 1.1, src.SWAY, 0.2));
  return k
    .rough(merge(...parts), CLAY_R)
    .scale(BIG, BIG, BIG)
    .translate(0, -0.0155, 0);
}

const BODY: [number, number, number][] = [
  [-0.17, 0.195, 0.16],
  [-0.12, 0.224, 0.188],
  [-0.04, 0.228, 0.194],
  [0.06, 0.22, 0.188],
  [0.18, 0.206, 0.172],
  [0.3, 0.193, 0.155],
  [0.4, 0.192, 0.142],
  [0.48, 0.18, 0.124],
  [0.54, 0.135, 0.1],
  [0.58, 0.085, 0.08],
];
function bodyAt(y: number): [number, number] {
  for (let i = 0; i < BODY.length - 1; i++) {
    const a = BODY[i],
      b = BODY[i + 1];
    if (y <= b[0]) {
      const t = Math.max(0, (y - a[0]) / (b[0] - a[0]));
      return [a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
    }
  }
  return [BODY[BODY.length - 1][1], BODY[BODY.length - 1][2]];
}

function sweater(k: FigureKit): G[] {
  const { prep, loft, src } = k;
  const rows = [];
  for (let y = -0.17; y <= 0.5801; y += 0.03) {
    const [w, d] = bodyAt(y);
    rows.push({ y, w, d, p: 2.15 });
  }
  const parts = [prep(loft(rows, 22, 0.02, 0.01))];
  const band = (y0: number, y1: number, out: number, s: number, c = 0xffffff) =>
    prep(
      loft(
        [y0, (y0 + y1) / 2, y1].map((y, i) => {
          const [w, d] = bodyAt(y);
          const o = out * (i === 1 ? 1 : 0.45);
          return { y, w: w + o, d: d + o, p: 2.15 };
        }),
        22,
        0.0,
        0.0,
      ),
      c,
      s,
      src.CLOTH,
    );
  parts.push(band(-0.175, -0.12, 0.016, src.ACC));
  parts.push(band(0.315, 0.35, 0.006, src.ACC));
  parts.push(band(0.37, 0.385, 0.005, src.FIXED, 0xf3ecdc));
  const n = 14;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2,
      [w, d] = bodyAt(0.27);
    parts.push(
      prep(new THREE.OctahedronGeometry(0.02, 0).scale(1, 1.25, 0.35).rotateY(-a + Math.PI / 2), 0xf3ecdc, src.FIXED, src.CLOTH).translate(
        Math.cos(a) * w,
        0.27,
        Math.sin(a) * d,
      ),
    );
  }
  parts.push(prep(new THREE.TorusGeometry(0.098, 0.034, 9, 20).rotateX(Math.PI / 2), 0xffffff, src.ACC, src.CLOTH).translate(0, 0.565, 0));
  for (const g of parts) k.rough(g, KNIT);
  return parts;
}

function sleeve(k: FigureKit, len: number, r0: number, r1: number, cuff: boolean): G {
  const { prep, loft, src } = k;
  const rings = [];
  for (let i = 1; i < 4; i++) {
    const a = (i / 4) * (Math.PI / 2);
    rings.push({ y: -len - r1 * 0.8 * Math.cos(a), w: r1 * Math.sin(a), d: r1 * Math.sin(a) });
  }
  for (let i = 0; i <= 8; i++) {
    const t = 1 - i / 8,
      r = r0 + (r1 - r0) * t;
    rings.push({ y: -len * t, w: r, d: r });
  }
  for (let i = 3; i > 0; i--) {
    const a = (i / 4) * (Math.PI / 2);
    rings.push({ y: r0 * 0.9 * Math.cos(a), w: r0 * Math.sin(a), d: r0 * Math.sin(a) });
  }
  const parts = [prep(loft(rings, 14, 0.01, 0.01), 0xffffff, src.INST)];
  if (cuff) parts.push(prep(new THREE.TorusGeometry(r1 * 0.93, 0.019, 8, 14).rotateX(Math.PI / 2), 0xffffff, src.ACC, src.CLOTH).translate(0, -len + 0.02, 0));
  return k.rough(k.merge(...parts), KNIT);
}

export function clayFigure(geos: G[], k: FigureKit, extras: { pack: G[]; pass: G[]; overalls: G[] }): G[] {
  const { prep, merge, loft, rough, part, feat, src } = k;
  const P = part;
  const out = [...geos];
  const lift = (g: G) => g.scale(HEAD_K * 0.93 * BIG, HEAD_K * 0.92 * BIG, HEAD_K * 0.94 * BIG).translate(0, -0.002, 0.006);
  out[P.Head] = face(k);
  out[P.Beanie] = lift(geos[P.Beanie]);
  out[P.Helmet] = lift(geos[P.Helmet]);
  out[P.Fur] = lift(geos[P.Fur]);
  out[P.LowHead] = geos[P.LowHead].scale(HEAD_K, HEAD_K, HEAD_K).translate(0, -0.02, 0);
  out[P.Torso] = merge(...sweater(k), ...extras.pack, ...extras.pass, ...extras.overalls);
  out[P.Pelvis] = rough(
    prep(
      loft(
        [
          { y: -0.15, w: 0.1, d: 0.09 },
          { y: -0.11, w: 0.165, d: 0.14 },
          { y: -0.04, w: 0.19, d: 0.163 },
          { y: 0.06, w: 0.192, d: 0.165 },
          { y: 0.12, w: 0.17, d: 0.145 },
        ],
        18,
        0.015,
        0.01,
      ),
    ),
    FELT,
  );
  out[P.Scarf] = geos[P.Scarf].translate(0, -0.555, 0).scale(1.45, 1.3, 1.42).translate(0, 0.565, 0);
  out[P.UArm] = sleeve(k, k.uarm, 0.073, 0.071, false);
  out[P.FArm] = sleeve(k, k.farm, 0.07, 0.066, true);
  const mitt = (g: G, f: number) => prep(g, 0xffffff, src.INST, f);
  out[P.Glove] = rough(
    merge(
      mitt(ball(1, 0.054, 0.082, 0.074), 0).translate(0, -k.farm - 0.062, 0),
      mitt(new THREE.CapsuleGeometry(0.024, 0.035, 4, 9), 0)
        .rotateX(-0.75)
        .translate(0.004, -k.farm - 0.035, -0.074),
      prep(new THREE.TorusGeometry(0.05, 0.014, 7, 14).rotateX(Math.PI / 2), 0xc8c8c8, src.INST, 0).translate(0, -k.farm + 0.004, 0),
    ),
    feat.MITTEN ? CLAY_R : CLAY_R,
  );
  const leg = (len: number, r0: number, r1: number) => {
    const g = sleeve(k, len * LEG_K, r0, r1, false);
    return rough(g, FELT, true);
  };
  out[P.Thigh] = leg(k.thigh, 0.106, 0.094);
  out[P.Shin] = rough(
    merge(
      leg(k.shin, 0.092, 0.089),
      prep(new THREE.TorusGeometry(0.083, 0.021, 8, 16).rotateX(Math.PI / 2), 0xd8d8d8, src.INST, src.CLOTH).translate(0, -k.shin * LEG_K + 0.045, 0),
    ),
    FELT,
    true,
  );
  const sole = ANKLE - 0.018;
  out[P.Boot] = rough(
    merge(
      prep(ball(1, 0.088, 0.09, 0.098)).translate(0, -0.03, 0.012),
      prep(ball(1, 0.092, 0.075, 0.13)).translate(0, -0.055, -0.08),
      prep(new THREE.TorusGeometry(0.07, 0.024, 8, 16).rotateX(Math.PI / 2), 0xf3ecdc, src.FIXED, src.CLOTH).translate(0, 0.035, 0.008),
      prep(
        loft(
          [
            { y: -0.016, w: 0.088, d: 0.158, p: 2.5 },
            { y: 0, w: 0.099, d: 0.17, p: 2.5 },
            { y: 0.016, w: 0.09, d: 0.16, p: 2.5 },
          ],
          20,
          0.002,
          0.002,
        ),
        0x3b2a22,
        src.FIXED,
        src.CLOTH,
      ).translate(0, -sole, -0.045),
      ...[0, 1].map((i) => prep(roll(0.0085, 0.062), 0xf3ecdc, src.FIXED, feat.LACES).translate(0, 0.004 - i * 0.012, -0.1 - i * 0.043)),
    ),
    0.5,
  );
  out[P.Ski] = geos[P.Ski]
    .translate(0, 0.117, 0)
    .scale(1.35, 2.1, 0.92)
    .translate(0, -ANKLE - 0.022, 0);
  out[P.LowLeg] = geos[P.LowLeg].scale(1.15, (k.thigh + k.shin) * LEG_K * 1.12, 1.15);
  return out;
}
