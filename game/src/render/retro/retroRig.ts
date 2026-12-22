import * as THREE from "three";

type Geo = THREE.BufferGeometry;
interface Kit {
  prep: (g: Geo, c?: THREE.ColorRepresentation, src?: number, feat?: number, anim?: number, pivot?: number) => Geo;
  fixed: (g: Geo, c: THREE.ColorRepresentation, feat?: number, anim?: number, pivot?: number) => Geo;
  merge: (...g: Geo[]) => Geo;
  FEAT: Record<string, number>;
  PART: Record<string, number>;
  ACC: number;
  INST: number;
  CLOTH: number;
  BLINK: number;
  SWAY: number;
}

type End = [y: number, halfW: number, halfD: number, z?: number];

function block(a: End, b: End): Geo {
  const g = new THREE.BoxGeometry(2, 1, 2);
  const p = g.getAttribute("position");
  for (let i = 0; i < p.count; i++) {
    const e = p.getY(i) < 0 ? a : b;
    p.setXYZ(i, p.getX(i) * e[1], e[0], p.getZ(i) * e[2] + (e[3] ?? 0));
  }
  g.computeVertexNormals();
  return g;
}
const box = (w: number, h: number, d: number, x = 0, y = 0, z = 0): Geo => new THREE.BoxGeometry(w, h, d).translate(x, y, z);

interface Ink {
  c: THREE.ColorRepresentation;
  src?: number;
  anim?: number;
}

/** Pixel art on a -z facing plane, one quad per run of equal pixels. */
function paint(k: Kit, rows: string[], inks: Record<string, Ink>, texel: number, cx: number, top: number, zAt: (y: number) => number, feat = 0): Geo[] {
  const out: Geo[] = [];
  const w = rows[0].length;
  rows.forEach((row, j) => {
    for (let i = 0; i < w; ) {
      const ch = row[i];
      let n = 1;
      while (i + n < w && row[i + n] === ch) n++;
      const ink = inks[ch];
      if (ink) {
        const x0 = cx + (w / 2 - i) * texel;
        const x1 = x0 - n * texel;
        const y1 = top - j * texel;
        const y0 = y1 - texel;
        const z1 = zAt(y1);
        const z0 = zAt(y0);
        const g = new THREE.BufferGeometry();
        g.setAttribute("position", new THREE.Float32BufferAttribute([x0, y1, z1, x1, y1, z1, x0, y0, z0, x1, y0, z0], 3));
        g.setAttribute("normal", new THREE.Float32BufferAttribute([0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1], 3));
        g.setIndex([0, 2, 1, 1, 2, 3]);
        out.push(k.prep(g, ink.c, ink.src ?? 1, feat, ink.anim ?? 0));
      }
      i += n;
    }
  });
  return out;
}

const HW = 0.125;
const HD = 0.115;
const FACE_Z = -HD - 0.004;
const T = 0.25 / 14;

function head(k: Kit): Geo {
  const { FEAT, ACC, INST, SWAY, BLINK } = k;
  const flat = () => FACE_Z;
  const skull = k.prep(block([0.02, 0.092, 0.095], [0.1, HW, HD]));
  const crown = k.prep(block([0.1, HW, HD], [0.27, HW * 0.94, HD * 0.96]));
  const neck = k.prep(block([-0.06, 0.055, 0.055], [0.04, 0.055, 0.055]), 0xd8c0b8);
  const nose = k.prep(block([0.1, 0.02, 0.018, FACE_Z - 0.008], [0.15, 0.01, 0.006, FACE_Z]), 0xffe2d4);
  const face = paint(
    k,
    ["..bbb....bbb..", "..............", "..kkk....kkk..", "..wik....kiw..", "..wik....kiw..", "...s......s...", ".rr........rr.", ".rr........rr."],
    {
      b: { c: 0x8a6a58, src: ACC },
      k: { c: 0x1a1420, anim: BLINK },
      w: { c: 0xfbfbff, anim: BLINK },
      i: { c: 0x2a6fc0, anim: BLINK },
      s: { c: 0xd8a89a, src: INST },
      r: { c: 0xffa79a, src: INST },
    },
    T,
    0,
    0.205,
    flat,
  );
  const smile = paint(k, ["d......d", ".dwwwwd.", "..dddd.."], { d: { c: 0x6e1f2c }, w: { c: 0xffffff } }, T * 0.8, 0, 0.088, flat, FEAT.SMILE);
  const oh = paint(k, [".dd.", "drrd", "drrd", ".dd."], { d: { c: 0x3a0f18 }, r: { c: 0xb03a48 } }, T * 0.8, 0, 0.092, flat, FEAT.MOUTH_O);
  const line = paint(k, ["dddddd"], { d: { c: 0x6e2f2c } }, T * 0.8, 0, 0.072, flat, FEAT.FLAT);
  const hair = [
    k.prep(block([0.12, HW + 0.012, 0.05, 0.075], [0.29, HW + 0.01, 0.06, 0.07]), 0xffffff, ACC, FEAT.HAIR),
    k.prep(block([0.225, HW + 0.012, HD + 0.012], [0.3, HW * 0.85, HD * 0.85]), 0xffffff, ACC, FEAT.HAIR),
    ...paint(
      k,
      ["hhhhhhhhhhhhhh", "hh.hhh..hhhhhh", "h...........hh", "h............h"],
      { h: { c: 0xe0e0e0, src: ACC } },
      T,
      0,
      0.245,
      () => FACE_Z - 0.003,
      FEAT.HAIR,
    ),
  ];
  const beard = paint(
    k,
    ["h............h", "hh..........hh", "hhhhhhhhhhhhhh", ".hhh......hhh.", ".hhhhhhhhhhhh.", "..hhhhhhhhhh.."],
    { h: { c: 0xf0f0f0, src: ACC } },
    T * 0.93,
    0,
    0.115,
    () => FACE_Z - 0.002,
    FEAT.BEARD,
  );
  const tache = paint(k, [".hhhhhh.", "hh.hh.hh"], { h: { c: 0xf0f0f0, src: ACC } }, T, 0, 0.108, () => FACE_Z - 0.003, FEAT.MUSTACHE);
  const braids = [-1, 1].map((s) =>
    k.prep(block([-0.11, 0.014, 0.014, 0.02], [0.12, 0.026, 0.026, 0.02]), 0xffffff, ACC, FEAT.BRAIDS, SWAY, 0.1).translate(s * (HW + 0.01), 0, 0),
  );
  const pony = k.prep(block([-0.06, 0.018, 0.018, 0.17], [0.17, 0.042, 0.04, 0.13]), 0xffffff, ACC, FEAT.PONYTAIL, SWAY, 0.13);
  return k.merge(skull, crown, neck, nose, ...face, ...smile, ...oh, ...line, ...hair, ...beard, ...tache, ...braids, pony);
}

function beanie(k: Kit): Geo {
  const { FEAT, ACC } = k;
  const w = HW + 0.022;
  const d = HD + 0.022;
  const cuff = k.prep(block([0.2, w, d], [0.262, w, d]), 0xd0d0d0, 3);
  const dome = k.prep(block([0.262, w - 0.008, d - 0.008], [0.36, w * 0.6, d * 0.6]));
  const knit = paint(k, ["z.z.z.z.z.z.z.z.", ".z.z.z.z.z.z.z.z"], { z: { c: 0xffffff, src: ACC } }, (2 * w) / 16, 0, 0.25, () => -d - 0.003, FEAT.STRIPE);
  const back = knit.map((g) => g.clone().rotateY(Math.PI));
  const pom = k.prep(box(0.07, 0.07, 0.07, 0, 0.385, 0), 0xffffff, ACC);
  const goggles = k.fixed(box(2 * w + 0.01, 0.05, 0.03, 0, 0.285, -d + 0.012), 0x16161c, FEAT.GOGGLES_UP);
  const lens = paint(k, ["ooyyoooooo", "oyyooooooo"], { o: { c: 0xf08020 }, y: { c: 0xffe27a } }, 0.021, 0, 0.306, () => -d - 0.006, FEAT.GOGGLES_UP);
  return k.merge(cuff, dome, ...knit, ...back, pom, goggles, ...lens);
}

function helmet(k: Kit): Geo {
  const w = HW + 0.026;
  const d = HD + 0.026;
  const shell = k.prep(block([0.19, w, d, 0.004], [0.27, w, d, 0.004]));
  const top = k.prep(block([0.27, w, d, 0.004], [0.345, w * 0.66, d * 0.68]));
  const pads = [-1, 1].map((s) => k.prep(box(0.03, 0.12, 0.1, s * (HW + 0.012), 0.13, 0.01), 0x606060));
  const strap = k.fixed(box(2 * w + 0.006, 0.026, 2 * d + 0.004, 0, 0.175, 0.004), 0x1a1a22);
  const frame = k.fixed(box(0.25, 0.082, 0.03, 0, 0.165, -d + 0.004), 0x14141a);
  const lens = paint(
    k,
    ["ooyyooooooo", "oyyoooooorr", "yyooooorrrr"],
    { o: { c: 0xf08020 }, y: { c: 0xffe27a }, r: { c: 0xa83a20 } },
    0.0205,
    0,
    0.196,
    () => -d - 0.014,
  );
  return k.merge(shell, top, ...pads, strap, frame, ...lens);
}

function fur(k: Kit): Geo {
  const w = HW + 0.03;
  const d = HD + 0.03;
  return k.merge(
    k.prep(block([0.27, w * 0.85, d * 0.85], [0.36, w * 0.8, d * 0.8]), 0xc0b0a8),
    k.prep(block([0.2, w, d], [0.285, w + 0.006, d + 0.006])),
    k.prep(box(0.045, 0.16, 0.12, -w + 0.005, 0.13, 0.01)),
    k.prep(box(0.045, 0.16, 0.12, w - 0.005, 0.13, 0.01)),
  );
}

function torso(k: Kit): Geo {
  const { FEAT, ACC, INST } = k;
  const zFront = (y: number) => -(0.112 + (0.15 - 0.112) * Math.min(1, Math.max(0, (y + 0.17) / 0.55))) - 0.004;
  const lower = k.prep(block([-0.17, 0.165, 0.112], [0.38, 0.215, 0.15]));
  const upper = k.prep(block([0.38, 0.215, 0.15], [0.57, 0.13, 0.1]), 0xf0f0f0);
  const hem = k.prep(block([-0.19, 0.172, 0.12], [-0.13, 0.174, 0.122]), 0x909090);
  const collar = k.prep(block([0.52, 0.105, 0.1], [0.62, 0.115, 0.11]), 0xc8c8c8);
  const X = 0.4 / 18;
  const quilt = paint(
    k,
    ["", "", "", "", "dddddddddddddddddd", "", "", "", "", "dddddddddddddddddd", "", "", "", "", "dddddddddddddddddd", "", "", "", "dddddddddddddddddd"].map(
      (r) => r.padEnd(18, "."),
    ),
    { d: { c: 0xa8a0a8, src: INST } },
    X * 0.93,
    0,
    0.37,
    zFront,
  );
  const stripe = paint(
    k,
    ["aaaaaaaaaaaaaaaaaa", "aaaaaaaaaaaaaaaaaa", "eeeeeeeeeeeeeeeeee"],
    { a: { c: 0xffffff, src: ACC }, e: { c: 0x909090, src: ACC } },
    X,
    0,
    0.32,
    (y) => zFront(y) - 0.002,
    FEAT.STRIPE,
  );
  const back = [...quilt, ...stripe].map((g) => g.clone().rotateY(Math.PI));
  const zip = paint(
    k,
    Array.from({ length: 24 }, (_, i) => (i % 2 ? "k" : "g")),
    { k: { c: 0x20202a }, g: { c: 0xc8ccd8 } },
    X,
    0,
    0.37,
    (y) => zFront(y) - 0.004,
  );
  const pockets = [-0.105, 0.105].flatMap((x) =>
    paint(
      k,
      ["kkkkk", "ddddd", "ddddd", "ddddd"],
      { k: { c: 0x505050, src: INST }, d: { c: 0xc4bcc4, src: INST } },
      X,
      x,
      0.05,
      (y) => zFront(y) - 0.003,
      FEAT.POCKETS,
    ),
  );
  const trim = k.prep(block([0.55, 0.15, 0.14], [0.64, 0.15, 0.14]), 0xffffff, ACC, FEAT.FUR_TRIM);
  const pack = k.merge(
    k.prep(box(0.28, 0.36, 0.14, 0, 0.22, 0.21), 0xffffff, ACC, FEAT.BACKPACK),
    k.prep(box(0.2, 0.14, 0.05, 0, 0.14, 0.3), 0x909090, ACC, FEAT.BACKPACK),
  );
  return k.merge(lower, upper, hem, collar, ...quilt, ...stripe, ...back, ...zip, ...pockets, trim, pack);
}

export function retroParts(k: Kit): Record<number, Geo> {
  const { FEAT, PART, ACC, INST, CLOTH, SWAY } = k;
  const glove = k.merge(
    k.prep(block([-0.29, 0.062, 0.066], [-0.215, 0.07, 0.074]), 0xffffff, ACC, CLOTH),
    k.prep(block([-0.4, 0.05, 0.062], [-0.285, 0.056, 0.074])),
    k.prep(box(0.04, 0.07, 0.045, 0, -0.31, -0.085)),
  );
  const boot = k.merge(
    k.prep(block([-0.09, 0.075, 0.085, 0.008], [0.09, 0.08, 0.085, 0.008])),
    k.prep(block([-0.1, 0.078, 0.165, -0.075], [-0.01, 0.07, 0.12, -0.05])),
    k.fixed(box(0.166, 0.03, 0.345, 0, -0.105, -0.072), 0x20202a, CLOTH),
    k.fixed(box(0.165, 0.022, 0.175, 0, 0.05, 0.008), 0x30303a, CLOTH),
    ...paint(k, ["l.l", ".l.", "l.l"], { l: { c: 0xfff4d0 } }, 0.022, 0, 0.03, () => -0.082, FEAT.LACES),
  );
  const ski = k.merge(
    k.prep(box(0.11, 0.03, 1.5, 0, -0.12, -0.05)),
    k.prep(box(0.11, 0.03, 0.2, 0, 0, 0).rotateX(0.55).translate(0, -0.075, -0.87)),
    k.fixed(box(0.114, 0.034, 0.16, 0, -0.12, -0.6), 0xffffff),
    k.fixed(box(0.114, 0.034, 0.08, 0, -0.12, -0.42), 0xd02848),
    k.fixed(box(0.114, 0.034, 0.16, 0, -0.12, 0.52), 0x2040b0),
    k.fixed(box(0.09, 0.05, 0.3, 0, -0.095, -0.05), 0x30303a),
  );
  const pole = k.merge(
    k.prep(box(0.024, 1.1, 0.024, 0, -0.55, 0), 0xd0d4e0),
    k.fixed(box(0.044, 0.15, 0.044, 0, -0.01, 0), 0x20202a),
    k.fixed(box(0.1, 0.018, 0.1, 0, -1.02, 0), 0x20202a),
  );
  const scarf = k.merge(
    k.prep(block([0.5, 0.135, 0.13], [0.59, 0.12, 0.115])),
    k.prep(block([0.24, 0.035, 0.012, -0.176], [0.52, 0.04, 0.016, -0.14]), 0xe8e8e8, INST, 0, SWAY, 0.57).translate(0.06, 0, 0),
    k.prep(box(0.08, 0.03, 0.03, 0.06, 0.25, -0.176), 0x909090),
  );
  const lowBody = k.merge(
    k.prep(block([-0.17, 0.165, 0.112], [0.4, 0.215, 0.15])),
    k.prep(block([0.4, 0.215, 0.15], [0.6, 0.11, 0.1])),
    k.prep(block([-0.1, 0.055, 0.06], [0.5, 0.068, 0.07]), 0xd0d0d0).translate(-0.25, 0, 0),
    k.prep(block([-0.1, 0.055, 0.06], [0.5, 0.068, 0.07]), 0xd0d0d0).translate(0.25, 0, 0),
  );
  const lowHead = k.merge(
    k.prep(block([0.02, 0.1, 0.1], [0.22, HW, HD])),
    k.prep(block([0.2, HW + 0.02, HD + 0.02], [0.35, HW * 0.7, HD * 0.7]), 0xffffff, ACC),
    ...paint(k, ["k..k", "....", ".kk."], { k: { c: 0x1a1420 } }, 0.035, 0, 0.17, () => FACE_Z),
  );
  const lowLeg = k.merge(k.prep(block([-0.86, 0.07, 0.08], [0.02, 0.095, 0.1])), k.fixed(box(0.15, 0.1, 0.3, 0, -0.87, -0.05), 0x202028));
  const lowFull = k.merge(
    k.prep(block([0.85, 0.2, 0.13], [1.5, 0.26, 0.15])),
    k.prep(block([0, 0.075, 0.09], [0.88, 0.09, 0.1]), 0x404048).translate(-0.1, 0, 0),
    k.prep(block([0, 0.075, 0.09], [0.88, 0.09, 0.1]), 0x404048).translate(0.1, 0, 0),
    k.fixed(block([1.52, 0.1, 0.1], [1.72, 0.12, 0.11]), 0xe8bfa4),
    k.prep(block([1.7, 0.14, 0.13], [1.85, 0.09, 0.09]), 0xb0b0b0),
  );
  return {
    [PART.Pelvis]: k.prep(block([-0.13, 0.13, 0.1], [0.11, 0.16, 0.115])),
    [PART.Torso]: torso(k),
    [PART.Scarf]: scarf,
    [PART.Head]: head(k),
    [PART.Beanie]: beanie(k),
    [PART.Helmet]: helmet(k),
    [PART.Fur]: fur(k),
    [PART.UArm]: k.merge(k.prep(block([-0.3, 0.062, 0.066], [0.06, 0.08, 0.085]), 0xffffff, 3), k.prep(box(0.15, 0.03, 0.155, 0, -0.17, 0), 0xb0b0b0, 3)),
    [PART.FArm]: k.prep(block([-0.25, 0.062, 0.066], [0.03, 0.062, 0.066]), 0xe8e8e8, 3),
    [PART.Glove]: glove,
    [PART.Thigh]: k.merge(
      k.prep(block([-0.43, 0.08, 0.085], [0.06, 0.1, 0.108])),
      ...[-1, 1].map((s) => k.prep(box(0.012, 0.42, 0.045, s * 0.092, -0.2, 0), 0xffffff, ACC, FEAT.STRIPE)),
    ),
    [PART.Shin]: k.merge(k.prep(block([-0.4, 0.09, 0.095], [0.04, 0.078, 0.084]), 0xe0e0e0), k.prep(box(0.13, 0.12, 0.02, 0, -0.02, -0.09), 0xa0a0a0)),
    [PART.Boot]: boot,
    [PART.Ski]: ski,
    [PART.Pole]: pole,
    [PART.LowBody]: lowBody,
    [PART.LowHead]: lowHead,
    [PART.LowLeg]: lowLeg,
    [PART.LowFull]: lowFull,
  };
}
