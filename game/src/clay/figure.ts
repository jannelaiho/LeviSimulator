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

export const LEG_K = 0.72;
export const ANKLE = 0.135;
export const EYE_Y = 0.2;
const BARE = 0x8a4a2c;
const PIT = 0x0b0b0d;
const FIRED = 0.55;

const ball = (r: number, sx = 1, sy = 1, sz = 1, w = 14, h = 10) => new THREE.SphereGeometry(r, w, h).scale(sx, sy, sz);
const slab = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d, 2, 2, 1);

function bent(g: G, f: (p: THREE.Vector3) => void): G {
  const p = g.getAttribute("position"),
    v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    f(v.fromBufferAttribute(p, i));
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}
const gauss = (x: number, w: number) => Math.exp(-((x / w) ** 2));

function face(k: FigureKit): G {
  const { prep, merge, src, feat } = k;
  const fixed = (g: G, c: THREE.ColorRepresentation, f = 0, a = 0) => prep(g, c, src.FIXED, f, a);
  const parts: G[] = [];
  const skull = bent(ball(1, 0.128, 0.19, 0.14, 26, 22), (p) => {
    const front = p.z < 0 ? 1 : 0;
    const jaw = gauss(p.y + 0.09, 0.07);
    let pit = 0;
    for (const s of [-1, 1]) pit += gauss(p.x - s * 0.052, 0.034) * gauss(p.y - 0.012, 0.028);
    const brow = gauss(p.y - 0.058, 0.02) * gauss(p.x, 0.085);
    p.x *= 1 + jaw * 0.24;
    p.z += front * (pit * 0.036 - brow * 0.02 - jaw * 0.03);
    p.x += p.y * 0.05;
  });
  parts.push(prep(skull).translate(0, 0.185, 0));
  const nose = bent(new THREE.ConeGeometry(0.052, 0.14, 6, 4), (p) => {
    p.z -= gauss(p.y + 0.055, 0.045) * 0.06;
    p.x *= p.y < -0.03 ? 1.15 : 0.62;
    p.x += (0.06 - p.y) * 0.09;
  });
  parts.push(prep(nose, 0xe0bba8).rotateX(0.2).translate(0, 0.186, -0.165));
  for (const s of [-1, 1]) {
    parts.push(
      prep(slab(0.02, 0.092, 0.06), 0xf2dccf)
        .rotateY(s * 0.5)
        .rotateZ(s * -0.14)
        .translate(s * 0.138, 0.175, 0.012),
    );
    parts.push(fixed(ball(1, 0.023, s < 0 ? 0.009 : 0.0125, 0.012, 10, 6), PIT, 0, src.BLINK).translate(s * 0.051, EYE_Y, -0.112));
    parts.push(
      prep(slab(0.066, 0.017, 0.03), 0xffffff, src.ACC)
        .rotateZ(s * (s < 0 ? 0.12 : -0.2))
        .rotateY(s * -0.3)
        .translate(s * 0.054, 0.236 + (s > 0 ? 0.007 : 0), -0.144),
    );
  }
  const cut = (w: number, tilt: number, f: number) =>
    fixed(slab(w, 0.009, 0.03), PIT, f)
      .rotateZ(tilt)
      .translate(0.006, 0.083, -0.147);
  parts.push(
    cut(0.082, 0.15, feat.SMILE),
    cut(0.062, -0.05, feat.FLAT),
    fixed(new THREE.CylinderGeometry(0.02, 0.024, 0.03, 9), PIT, feat.MOUTH_O)
      .rotateX(Math.PI / 2)
      .translate(0, 0.08, -0.147),
  );
  for (const s of [-1, 1])
    parts.push(
      prep(
        bent(slab(0.085, 0.042, 0.034), (p) => void (p.y -= p.x * s * 0.42 + p.x * p.x * 3)),
        0xffffff,
        src.ACC,
        feat.MUSTACHE,
      ).translate(s * 0.038, 0.113, -0.17),
    );
  parts.push(
    prep(
      bent(ball(1, 0.135, 0.13, 0.1, 16, 10), (p) => void (p.y -= gauss(p.x, 0.06) * 0.03)),
      0xffffff,
      src.ACC,
      feat.BEARD,
    ).translate(0, 0.03, -0.075),
    prep(ball(1, 0.139, 0.15, 0.142, 16, 10), 0xffffff, src.ACC, feat.HAIR).translate(0, 0.225, 0.028),
    prep(new THREE.CylinderGeometry(0.036, 0.022, 0.2, 7), 0xffffff, src.ACC, feat.PONYTAIL, src.SWAY, 0.2).translate(0, 0.1, 0.16),
  );
  for (const s of [-1, 1])
    parts.push(prep(new THREE.CylinderGeometry(0.026, 0.017, 0.19, 7), 0xffffff, src.ACC, feat.BRAIDS, src.SWAY, 0.17).translate(s * 0.14, 0.06, 0.02));
  parts.push(prep(new THREE.CylinderGeometry(0.075, 0.09, 0.09, 12)).translate(0, 0.0, 0.01));
  parts.push(towelTurban(k));
  return k
    .rough(merge(...parts), FIRED)
    .rotateX(-0.05)
    .translate(0, -0.03, -0.045);
}

const TOWEL = 0xece8dc;
const STRIPES = 9;

function striped(g: G): G {
  const p = g.getAttribute("position"),
    c = g.getAttribute("color");
  for (let i = 0; i < p.count; i++) {
    const v = Math.cos(Math.atan2(p.getZ(i), p.getX(i)) * STRIPES) > 0.25 ? 0.02 : 1;
    c.setXYZ(i, v, v, v);
  }
  return g;
}

function towelTurban(k: FigureKit): G {
  const { prep, merge, src, feat } = k;
  const wrap = (r: number, tube: number, x: number, y: number, z: number, tilt: number, roll: number) =>
    prep(new THREE.TorusGeometry(r, tube, 9, 24).rotateX(Math.PI / 2 + tilt).rotateZ(roll), TOWEL, src.FIXED, feat.ROBE).translate(x, y, z);
  return merge(
    prep(ball(1, 0.14, 0.13, 0.15, 16, 10), TOWEL, src.FIXED, feat.ROBE).translate(0, 0.29, 0.02),
    wrap(0.12, 0.044, 0, 0.29, 0.008, 0.24, 0.1),
    wrap(0.1, 0.045, 0.01, 0.35, 0.03, 0.34, -0.16),
    wrap(0.07, 0.05, 0.035, 0.42, 0.06, 0.55, -0.35),
    wrap(0.036, 0.048, 0.085, 0.485, 0.11, 0.9, -0.6),
    prep(
      bent(slab(0.1, 0.27, 0.03), (p) => void (p.x += p.y * p.y * 0.8)),
      TOWEL,
      src.FIXED,
      feat.ROBE,
    )
      .rotateZ(0.12)
      .translate(-0.12, 0.17, 0.115),
    prep(new THREE.CylinderGeometry(0.012, 0.042, 0.13, 9).rotateX(1.25).rotateZ(-0.5), TOWEL, src.FIXED, feat.ROBE).translate(0.1, 0.47, 0.16),
  );
}

function robe(k: FigureKit): G[] {
  const { prep, loft, src, feat } = k;
  const F = feat.ROBE;
  const rows = [
    [-0.4, 0.274, 0.274, -0.02],
    [-0.31, 0.27, 0.262, -0.02],
    [-0.2, 0.268, 0.246, -0.02],
    [-0.05, 0.266, 0.236, -0.028],
    [0.07, 0.25, 0.226, -0.03],
    [0.2, 0.264, 0.24, -0.03],
    [0.34, 0.25, 0.205, -0.01],
    [0.45, 0.228, 0.165, 0.008],
    [0.53, 0.15, 0.13, 0],
  ].map(([y, w, d, cz]) => ({ y, w, d, cz, p: 2.4 }));
  const shell = bent(loft(rows, 108, 0, 0.0), (p) => {
    const a = Math.atan2(p.z, p.x);
    if (p.y < -0.35) p.y -= 0.035 * Math.sin(a * 2 + 0.7);
    p.z -= gauss(p.x - 0.05, 0.03) * (p.z < 0 && p.y < 0.05 ? 0.025 : 0);
  });
  const lapel = (s: number) =>
    prep(slab(0.075, 0.42, 0.035), TOWEL, src.FIXED, F)
      .rotateZ(s * -0.3)
      .rotateX(-0.12)
      .translate(s * 0.066, 0.33, -0.222 + (s > 0 ? -0.012 : 0));
  return [
    striped(prep(shell, 0xffffff, src.FIXED, F)),
    prep(new THREE.ConeGeometry(0.085, 0.24, 3, 1).rotateZ(Math.PI).scale(1, 1, 0.5), 0xdba884, src.FIXED, F).translate(0, 0.43, -0.165),
    lapel(-1),
    lapel(1),
    prep(new THREE.TorusGeometry(0.135, 0.046, 8, 20).rotateX(Math.PI / 2 - 0.25), TOWEL, src.FIXED, F).translate(0, 0.545, 0.012),
    prep(new THREE.TorusGeometry(0.25, 0.022, 7, 30).rotateX(Math.PI / 2).scale(1.03, 1.3, 0.95), BARE, src.FIXED, F).translate(0, 0.07, -0.03),
    prep(ball(0.036, 1.1, 0.9, 0.9, 9, 7), BARE, src.FIXED, F).translate(0.07, 0.066, -0.275),
    prep(new THREE.CylinderGeometry(0.015, 0.019, 0.24, 7).rotateZ(0.12), BARE, src.FIXED, F).translate(0.052, -0.06, -0.283),
    prep(new THREE.CylinderGeometry(0.015, 0.019, 0.17, 7).rotateZ(-0.24), BARE, src.FIXED, F).translate(0.105, -0.03, -0.278),
  ];
}

function robeSleeve(k: FigureKit, len: number, r0: number, r1: number): G {
  const { prep, src, feat } = k;
  const g = new THREE.CylinderGeometry(r0, r1, len + 0.03, 72, 3).translate(0, -len / 2, 0);
  return striped(prep(g, 0xffffff, src.FIXED, feat.ROBE));
}

function woolSock(k: FigureKit): G[] {
  const { prep, src, feat } = k;
  const top = -k.shin * LEG_K * 0.42,
    end = -k.shin * LEG_K;
  return Array.from({ length: 6 }, (_, i) =>
    prep(
      new THREE.TorusGeometry(0.094 + 0.008 * Math.sin(i * 2.1), 0.024, 7, 18).rotateX(Math.PI / 2 + 0.05 * Math.sin(i * 1.7)),
      i === 1 ? BARE : 0xd9d4c6,
      src.FIXED,
      feat.ROBE,
    ).translate(0, top + ((end - top) * i) / 5, 0),
  );
}

function furHat(k: FigureKit): G {
  const { prep, merge } = k;
  const crown = bent(new THREE.CylinderGeometry(0.168, 0.148, 0.15, 14, 3), (p) => void (p.y += p.x * 0.16));
  const front = bent(slab(0.2, 0.1, 0.036), (p) => void (p.z += p.x * p.x * 4));
  const flap = (s: number) => bent(slab(0.036, 0.19, 0.12), (p) => void (p.x += s * gauss(p.y + 0.09, 0.06) * 0.03));
  return k
    .rough(
      merge(
        prep(crown).translate(0, 0.315, 0.004),
        prep(front, 0xb9b9b9).rotateX(0.14).translate(0, 0.302, -0.168),
        prep(flap(-1), 0xb9b9b9).rotateZ(-1.05).translate(-0.225, 0.27, 0.01),
        prep(flap(1), 0xb9b9b9).rotateZ(0.16).translate(0.158, 0.165, 0.01),
        prep(slab(0.2, 0.1, 0.04), 0xb9b9b9).translate(0, 0.22, 0.15),
      ),
      FIRED,
    )
    .rotateX(-0.05)
    .translate(0, -0.03, -0.045);
}

function cap(k: FigureKit): G {
  const { prep, merge, src } = k;
  const pinch = bent(new THREE.CylinderGeometry(0.06, 0.158, 0.17, 14, 4), (p) => {
    p.x += (p.y + 0.085) * 0.32;
    p.x *= 1 - Math.max(0, p.y) * 3.4;
  });
  const roll = new THREE.TorusGeometry(0.15, 0.021, 6, 16).rotateX(Math.PI / 2).rotateZ(0.08);
  return k.rough(merge(prep(pinch).translate(0, 0.33, 0.006), prep(roll, 0xffffff, src.ACC).translate(0, 0.258, 0.006)), FIRED).translate(0, -0.03, -0.045);
}

const BODY: [number, number, number, number][] = [
  [-0.2, 0.218, 0.17, 0],
  [-0.1, 0.25, 0.212, -0.02],
  [0.04, 0.262, 0.235, -0.04],
  [0.16, 0.25, 0.222, -0.035],
  [0.3, 0.232, 0.185, -0.01],
  [0.42, 0.222, 0.155, 0.01],
  [0.5, 0.17, 0.125, 0.005],
  [0.56, 0.105, 0.1, -0.005],
];

function torso(k: FigureKit): G[] {
  const { prep, loft, src } = k;
  const drip = (a: number) => 0.035 + 0.035 * Math.sin(a * 5) * Math.sin(a * 3 + 1.3) + 0.03 * Math.max(0, Math.sin(a * 7 + 0.4)) ** 3;
  const rows = BODY.slice(1).map(([y, w, d, cz]) => ({ y, w, d, cz, p: 2.5 }));
  const coat = bent(loft(rows, 40, 0.0, 0.01), (p) => {
    if (p.y < -0.02) p.y -= drip(Math.atan2(p.z, p.x)) * (p.y < -0.09 ? 1 : 0.4);
  });
  const under = loft(
    BODY.slice(0, 4).map(([y, w, d, cz]) => ({ y, w: w - 0.007, d: d - 0.007, cz, p: 2.5 })),
    24,
    0.02,
    0.0,
  );
  const collar = bent(new THREE.CylinderGeometry(0.135, 0.12, 0.1, 18, 1, true), (p) => void (p.y += p.z < -0.08 ? -0.05 : p.z * 0.25));
  const parts = [
    prep(under, BARE, src.FIXED, src.CLOTH),
    prep(coat),
    prep(collar, 0xd0d0d0).translate(0, 0.575, 0.0),
    prep(slab(0.17, 0.12, 0.02), 0xd0d0d0, 0, k.feat.POCKETS)
      .rotateX(-0.12)
      .rotateZ(0.05)
      .translate(-0.02, 0.3, -0.2),
    prep(slab(0.028, 0.46, 0.02), BARE, src.FIXED, src.CLOTH)
      .rotateX(0.02)
      .translate(0.1, 0.16, -0.262),
  ];
  for (const g of parts) k.rough(g, FIRED);
  return parts;
}

function tube(k: FigureKit, len: number, r0: number, r1: number, cuff: number): G {
  const { prep, merge, src } = k;
  const g = bent(new THREE.CylinderGeometry(r0, r1, len, 14, 4), (p) => {
    p.x *= 1 + 0.05 * Math.sin(p.y * 40);
    if (p.y < -len * 0.4) p.y += 0.022 * Math.sin(Math.atan2(p.z, p.x) * 3 + 0.8);
  }).translate(0, -len / 2, 0);
  const parts = [prep(g, 0xffffff, src.INST), prep(ball(r0, 1, 0.8, 1, 14, 8), 0xffffff, src.INST)];
  if (cuff) parts.push(prep(new THREE.CylinderGeometry(r1 * 0.94, r1 * 0.97, cuff * 2, 14), BARE, src.FIXED, src.CLOTH).translate(0, -len, 0));
  return k.rough(merge(...parts), FIRED);
}

export function clayFigure(geos: G[], k: FigureKit, extras: { pack: G[]; pass: G[]; overalls: G[] }): G[] {
  const { prep, merge, loft, rough, part: P, feat, src } = k;
  const out = [...geos];
  out[P.Head] = face(k);
  out[P.Beanie] = cap(k);
  out[P.Helmet] = geos[P.Helmet].scale(1.32, 1.3, 1.36).translate(0, 0.012, -0.036);
  out[P.Fur] = furHat(k);
  out[P.LowHead] = geos[P.LowHead].scale(1.3, 1.45, 1.35).translate(0, -0.02, -0.04);
  out[P.Torso] = merge(...torso(k), ...robe(k), ...extras.pack, ...extras.pass, ...extras.overalls);
  out[P.Pelvis] = rough(
    prep(
      loft(
        [
          { y: -0.12, w: 0.12, d: 0.1, p: 2.4 },
          { y: -0.06, w: 0.205, d: 0.165, p: 2.4 },
          { y: 0.06, w: 0.215, d: 0.17, p: 2.4 },
        ],
        18,
        0.015,
        0.01,
      ),
    ),
    FIRED,
  );
  out[P.Scarf] = rough(prep(new THREE.TorusGeometry(0.112, 0.024, 6, 18).rotateX(Math.PI / 2).rotateZ(0.1)).translate(0, 0.585, 0), FIRED);
  out[P.UArm] = merge(tube(k, k.uarm, 0.082, 0.076, 0), robeSleeve(k, k.uarm, 0.09, 0.096));
  out[P.FArm] = merge(tube(k, k.farm, 0.079, 0.074, 0.018), robeSleeve(k, k.farm * 0.86, 0.094, 0.112));
  out[P.Glove] = rough(
    merge(
      prep(slab(0.05, 0.12, 0.105), 0xffffff, src.INST).translate(0, -k.farm - 0.062, 0),
      prep(new THREE.CylinderGeometry(0.02, 0.024, 0.085, 7), 0xffffff, src.INST)
        .rotateX(-0.6)
        .translate(0, -k.farm - 0.05, -0.07),
      prep(new THREE.CylinderGeometry(0.024, 0.026, 0.07, 7), 0xffffff, src.INST).translate(0, -k.farm - 0.14, -0.026),
      prep(new THREE.CylinderGeometry(0.024, 0.026, 0.06, 7), 0xffffff, src.INST).translate(0, -k.farm - 0.134, 0.027),
    ),
    FIRED,
  );
  out[P.Thigh] = rough(tube(k, k.thigh * LEG_K, 0.112, 0.092, 0), FIRED, true);
  out[P.Shin] = rough(merge(tube(k, k.shin * LEG_K, 0.092, 0.08, 0), ...woolSock(k)), FIRED, true);
  out[P.Boot] = rough(
    merge(
      prep(new THREE.CylinderGeometry(0.088, 0.1, 0.13, 14)).translate(0, -0.03, 0.012),
      prep(bent(ball(1, 0.102, 0.08, 0.13, 16, 10), (p) => void (p.y = Math.max(p.y, -0.05)))).translate(0, -0.06, -0.09),
      prep(
        loft(
          [
            { y: -0.018, w: 0.104, d: 0.176, p: 2.6 },
            { y: 0.014, w: 0.108, d: 0.18, p: 2.6 },
          ],
          20,
          0.002,
          0.002,
        ),
        BARE,
        src.FIXED,
        src.CLOTH,
      ).translate(0, -ANKLE + 0.018, -0.045),
      prep(slab(0.075, 0.012, 0.02), BARE, src.FIXED, feat.LACES)
        .rotateX(0.6)
        .translate(0, 0.0, -0.1),
    ),
    FIRED,
  );
  out[P.Ski] = geos[P.Ski]
    .translate(0, 0.117, 0)
    .scale(1.25, 1.9, 1)
    .translate(0, -ANKLE - 0.02, 0);
  out[P.LowLeg] = geos[P.LowLeg].scale(1.3, (k.thigh + k.shin) * LEG_K * 1.12, 1.3);
  return out;
}
