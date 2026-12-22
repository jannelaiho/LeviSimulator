import * as THREE from "three";
import { ACC, BLINK, FEAT, fixed, loft, merge, prep, rough, SWAY, WHITE } from "./rig";

type G = THREE.BufferGeometry;
type P2 = [number, number];

const INK = 0x040405;
const PAPER = 0xffffff;
const PIVOT = 0.325;
const HAIR = 0x505050;

// height, half width, half depth, forward offset: narrow at the crown, heavy at the jowls
const SKULL: [number, number, number, number][] = [
  [-0.03, 0.07, 0.07, -0.05],
  [0.0, 0.15, 0.14, -0.05],
  [0.06, 0.205, 0.185, -0.045],
  [0.13, 0.222, 0.2, -0.03],
  [0.21, 0.205, 0.2, -0.015],
  [0.3, 0.182, 0.195, 0],
  [0.39, 0.172, 0.19, 0.005],
  [0.46, 0.145, 0.165, 0.01],
  [0.51, 0.09, 0.11, 0.01],
  [0.53, 0.02, 0.03, 0.01],
];
const LONG_FACE: [number, number, number, number][] = [
  [-0.05, 0.03, 0.03, -0.1],
  [-0.02, 0.066, 0.07, -0.075],
  [0.05, 0.1, 0.115, -0.045],
  [0.14, 0.13, 0.15, -0.02],
  [0.24, 0.146, 0.168, 0],
  [0.34, 0.15, 0.175, 0.01],
  [0.42, 0.135, 0.16, 0.015],
  [0.48, 0.08, 0.1, 0.015],
  [0.5, 0.02, 0.03, 0.015],
];
let shape = SKULL;
function section(y: number): [number, number, number] {
  let i = 0;
  while (i < shape.length - 2 && shape[i + 1]![0] < y) i++;
  const a = shape[i]!,
    b = shape[i + 1]!;
  const t = THREE.MathUtils.clamp((y - a[0]) / (b[0] - a[0]), 0, 1);
  return [a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, a[3] + (b[3] - a[3]) * t];
}
function faceZ(x: number, y: number): number {
  const [w, d, cz] = section(y);
  const k = Math.min(0.98, Math.abs(x) / w);
  return cz - d * Math.sqrt(1 - k * k);
}

function geo(pos: number[], idx: number[]): G {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
const _v = new THREE.Vector3();
function facing(g: G): G {
  const p = g.getAttribute("position"),
    n = g.getAttribute("normal");
  for (let i = 0; i < n.count; i++) {
    _v.set(p.getX(i) * 1.3, 0.12, p.getZ(i)).normalize();
    n.setXYZ(i, _v.x, _v.y, _v.z);
  }
  return g;
}

function skull(seg = 24, step = 0.03): G {
  const rows: { y: number; w: number; d: number; cz: number }[] = [];
  for (let y = shape[0]![0]; y < shape[shape.length - 1]![0] + 0.001; y += step) {
    const [w, d, cz] = section(y);
    rows.push({ y, w, d, cz });
  }
  return loft(rows, seg, 0.005, 0.01);
}

function patch(pts: P2[], lift: number): G {
  const n = pts.length;
  const cx = pts.reduce((s, p) => s + p[0], 0) / n,
    cy = pts.reduce((s, p) => s + p[1], 0) / n;
  const pos = [cx, cy, faceZ(cx, cy) - lift],
    idx: number[] = [];
  for (let r = 1; r <= 3; r++)
    for (const [x, y] of pts) {
      const px = cx + ((x - cx) * r) / 3,
        py = cy + ((y - cy) * r) / 3;
      pos.push(px, py, faceZ(px, py) - lift);
    }
  const tri = (a: number, b: number, c: number) => idx.push(a, b, c, a, c, b);
  for (let j = 0; j < n; j++) {
    const k = (j + 1) % n;
    tri(0, 1 + j, 1 + k);
    for (let r = 0; r < 2; r++) {
      const a = 1 + r * n;
      tri(a + j, a + n + j, a + n + k);
      tri(a + j, a + n + k, a + k);
    }
  }
  return facing(geo(pos, idx));
}
const oval = (x: number, y: number, rx: number, ry: number, n = 14): P2[] =>
  Array.from({ length: n }, (_, i): P2 => [x + Math.cos((i / n) * Math.PI * 2) * rx, y + Math.sin((i / n) * Math.PI * 2) * ry]);

function brush(pts: P2[], width: (t: number) => number, lift: number): G {
  const c = new THREE.CatmullRomCurve3(pts.map(([x, y]) => new THREE.Vector3(x, y, 0)));
  const n = 14,
    pos: number[] = [],
    idx: number[] = [];
  for (let i = 0; i <= n; i++) {
    const p = c.getPoint(i / n),
      d = c.getTangent(i / n),
      w = width(i / n) / 2;
    for (const s of [1, -1]) {
      const x = p.x - d.y * w * s,
        y = p.y + d.x * w * s;
      pos.push(x, y, faceZ(x, y) - lift);
    }
    if (i) {
      const a = i * 2 - 2;
      idx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3, a, a + 2, a + 1, a + 2, a + 3, a + 1);
    }
  }
  return facing(geo(pos, idx));
}
const press = (w: number) => (t: number) => w * (0.12 + 0.88 * Math.sin(Math.PI * t ** 0.7));

function nose(): G {
  const z = (x: number, y: number) => faceZ(x, y) + 0.012;
  const p = {
    top: [0.004, 0.385, z(0, 0.385)],
    tip: [0.006, 0.212, z(0, 0.21) - 0.155],
    hump: [0.004, 0.31, z(0, 0.31) - 0.075],
    l: [-0.066, 0.19, z(0.066, 0.19)],
    r: [0.07, 0.185, z(0.07, 0.185)],
    under: [0.004, 0.17, z(0, 0.17) - 0.06],
  };
  const tris = [
    [p.top, p.hump, p.l],
    [p.hump, p.tip, p.l],
    [p.top, p.r, p.hump],
    [p.hump, p.r, p.tip],
    [p.l, p.tip, p.under],
    [p.tip, p.r, p.under],
  ];
  const pos: number[] = [];
  for (const [a, b, c] of tris) pos.push(...a!, ...b!, ...c!);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  const n = g.getAttribute("normal"),
    q = g.getAttribute("position");
  for (let i = 0; i < 18; i += 3) {
    _v.set((q.getX(i) + q.getX(i + 1) + q.getX(i + 2)) / 3, 0.05, -0.04);
    if (n.getX(i) * _v.x + n.getY(i) * _v.y + n.getZ(i) * _v.z >= 0) continue;
    const c = [q.getX(i + 1), q.getY(i + 1), q.getZ(i + 1)];
    q.setXYZ(i + 1, q.getX(i + 2), q.getY(i + 2), q.getZ(i + 2));
    q.setXYZ(i + 2, c[0]!, c[1]!, c[2]!);
  }
  g.computeVertexNormals();
  return g;
}

function noseInk(): G {
  const g = prep(nose());
  const c = g.getAttribute("color"),
    t = g.getAttribute("npcTone");
  for (let i = 12; i < 18; i++) {
    c.setXYZ(i, 0, 0, 0);
    t.setX(i, 1);
  }
  return g;
}

function lobe(s: number): G {
  const g = new THREE.IcosahedronGeometry(1, 2);
  const p = g.getAttribute("position");
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      t = (x + 1) / 2;
    const fat = 0.052 * (1 - 0.45 * t);
    const rag = 1 + 0.16 * Math.sin(x * 19 + p.getZ(i) * 5);
    const px = 0.004 + t * 0.15,
      py = 0.165 - 0.115 * t ** 1.8 + p.getY(i) * fat * rag;
    p.setXYZ(i, s * px, py, faceZ(px, Math.max(0.02, py)) - 0.028 * (1 - 0.6 * t) + p.getZ(i) * 0.042);
  }
  if (s < 0)
    for (let i = 0; i < p.count; i += 3) {
      const a = [p.getX(i), p.getY(i), p.getZ(i)];
      p.setXYZ(i, p.getX(i + 1), p.getY(i + 1), p.getZ(i + 1));
      p.setXYZ(i + 1, a[0]!, a[1]!, a[2]!);
    }
  g.computeVertexNormals();
  return g;
}

export function mangaHead(): G {
  const out: G[] = [prep(skull()), noseInk(), prep(new THREE.CylinderGeometry(0.1, 0.13, 0.16, 10), WHITE).translate(0, -0.02, 0)];
  const lid = (g: G, c: number = INK) => fixed(g, c, 0, BLINK, PIVOT);
  for (const s of [-1, 1]) {
    const up = s < 0 ? 0.014 : 0;
    const m = (x: number, y: number): P2 => [s * x, y + up];
    out.push(
      lid(patch([m(0.036, 0.315), m(0.06, 0.338), m(0.105, 0.34), m(0.135, 0.312), m(0.1, 0.29), m(0.06, 0.29)], 0.004), PAPER),
      lid(patch(oval(s * 0.078, 0.31 + up, 0.0165, 0.019), 0.007)),
      lid(brush([m(0.024, 0.316), m(0.06, 0.332), m(0.108, 0.326), m(0.158, 0.284)], (t) => 0.013 + 0.019 * Math.sin(Math.PI * t), 0.01)),
      fixed(brush([m(0.05, 0.283), m(0.09, 0.27), m(0.13, 0.285)], press(0.008), 0.004), INK),
      fixed(brush([m(0.058, 0.262), m(0.095, 0.246), m(0.142, 0.268)], press(0.011), 0.004), INK),
      fixed(
        brush([m(0.022, 0.392), m(0.075, 0.404), m(0.125, 0.378), m(0.172, 0.318)], (t) => 0.043 * (1 - 0.72 * t), 0.022),
        INK,
      ),
      fixed(
        brush(
          [
            [s * 0.088, 0.21],
            [s * 0.128, 0.15],
            [s * 0.132, 0.075],
          ],
          press(0.01),
          0.004,
        ),
        INK,
      ),
      prep(
        new THREE.SphereGeometry(1, 9, 7)
          .scale(0.032, 0.072, 0.045)
          .rotateZ(s * -0.3)
          .translate(s * 0.2, 0.285, 0.03),
      ),
      prep(new THREE.SphereGeometry(1, 10, 8).scale(0.06, 0.105, 0.13).translate(s * 0.142, 0.3, 0.095), HAIR, ACC, FEAT.HAIR),
      prep(lobe(s), HAIR, ACC, FEAT.MUSTACHE),
    );
    for (let i = 0; i < 5; i++) {
      const x = s * (0.07 + (i % 3) * 0.038),
        y = 0.028 + Math.floor(i / 3) * 0.03;
      out.push(
        fixed(
          brush(
            [
              [x, y + 0.008],
              [x + 0.004, y - 0.008],
            ],
            () => 0.006,
            0.003,
          ),
          INK,
          FEAT.MUSTACHE,
        ),
      );
    }
    for (let i = 0; i < 4; i++)
      out.push(prep(new THREE.IcosahedronGeometry(0.05 - i * 0.004, 1), HAIR, ACC, FEAT.BRAIDS, SWAY, 0.2).translate(s * 0.2, 0.12 - i * 0.075, 0));
  }
  out.push(
    prep(new THREE.SphereGeometry(1, 14, 10).scale(0.17, 0.15, 0.1).translate(0, 0.27, 0.125), HAIR, ACC, FEAT.HAIR),
    prep(new THREE.ConeGeometry(0.075, 0.36, 7).rotateX(Math.PI - 0.35).translate(0, 0.12, 0.24), HAIR, ACC, FEAT.PONYTAIL, SWAY, 0.3),
    prep(
      new THREE.ConeGeometry(0.19, 0.4, 9)
        .scale(1, 1, 0.7)
        .rotateX(Math.PI + 0.15)
        .translate(0, -0.04, -0.12),
      HAIR,
      ACC,
      FEAT.BEARD,
    ),
    fixed(
      brush(
        [
          [-0.09, 0.118],
          [-0.03, 0.108],
          [0.04, 0.112],
          [0.1, 0.14],
        ],
        press(0.015),
        0.005,
      ),
      INK,
      FEAT.SMILE,
    ),
    fixed(patch(oval(0.01, 0.105, 0.032, 0.042), 0.006), INK, FEAT.MOUTH_O),
    fixed(
      brush(
        [
          [-0.085, 0.095],
          [-0.03, 0.12],
          [0.04, 0.116],
          [0.09, 0.088],
        ],
        press(0.015),
        0.005,
      ),
      INK,
      FEAT.FLAT,
    ),
  );
  return rough(merge(...out), 0.6);
}

export function mangaLowHead(): G {
  const eyes = [-1, 1].flatMap((s) => [
    fixed(
      brush(
        [
          [s * 0.03, 0.31],
          [s * 0.09, 0.335],
          [s * 0.15, 0.3],
        ],
        () => 0.03,
        0.01,
      ),
      INK,
    ),
    fixed(
      brush(
        [
          [s * 0.03, 0.39],
          [s * 0.1, 0.4],
          [s * 0.16, 0.34],
        ],
        () => 0.035,
        0.016,
      ),
      INK,
    ),
  ]);
  return merge(prep(skull(9, 0.09)), prep(nose()), ...eyes, prep(new THREE.SphereGeometry(1, 9, 6).scale(0.2, 0.2, 0.2).translate(0, 0.42, 0.03), WHITE, ACC));
}

/** A fur cap worn for thirty winters: one flap has given up, the other sticks out. */
export function mangaCap(): G {
  const flap = (s: number) => {
    const g = new THREE.CapsuleGeometry(0.06, 0.13, 4, 9).scale(0.75, 1, 1.5);
    return s < 0 ? g.rotateZ(-1.25).translate(-0.31, 0.43, 0.02) : g.rotateZ(0.12).translate(0.225, 0.29, 0.02);
  };
  const crown = loft(
    [
      { y: 0.38, w: 0.205, d: 0.215, p: 2.4 },
      { y: 0.5, w: 0.215, d: 0.22, p: 2.5 },
      { y: 0.6, w: 0.2, d: 0.2, p: 2.5, cx: 0.015, cz: 0.02 },
      { y: 0.655, w: 0.14, d: 0.15, p: 2.3, cx: 0.03, cz: 0.035 },
    ],
    20,
    0.005,
    0.012,
  );
  const front = new THREE.CapsuleGeometry(0.052, 0.24, 4, 10)
    .scale(1, 1, 0.8)
    .rotateZ(Math.PI / 2 - 0.14)
    .scale(1, 1.75, 1)
    .translate(0.005, 0.5, -0.215);
  const cord = new THREE.CylinderGeometry(0.007, 0.007, 0.17, 5);
  return rough(
    merge(
      prep(crown),
      prep(front, 0xb0b0b0),
      prep(flap(-1)),
      prep(flap(1)),
      fixed(cord, INK).rotateZ(0.3).translate(-0.44, 0.33, 0.02),
      fixed(cord.clone(), INK).translate(0.235, 0.12, 0.02),
    ),
    1,
  );
}

function lockOfHair(pts: [number, number, number][], width: number, thick: number, c: number): G {
  const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)));
  const n = 12;
  const rows = Array.from({ length: n + 1 }, (_, i) => {
    const t = 1 - i / n,
      p = curve.getPoint(t);
    const k = (0.35 + 0.65 * Math.min(1, (1 - t) * 3)) * Math.min(1, 0.3 + t * 5);
    return { y: p.y, w: width * k, d: thick * k, cx: p.x, cz: p.z, p: 2.4 };
  });
  return prep(loft(rows, 12, 0.01, 0.01), c, 1);
}

/** Bassist, fifty-one, thirty years of Tuesday dances: ink curtains of hair, one eye, a long face. */
export function bassistHead(): G {
  shape = LONG_FACE;
  const out: G[] = [prep(skull(22, 0.025)), prep(new THREE.CylinderGeometry(0.05, 0.065, 0.2, 9), WHITE).translate(0, -0.06, 0.01)];
  const n = noseInk();
  n.scale(0.72, 1, 0.8).translate(0, -0.012, -0.022);
  out.push(n);
  const lid = (g: G, c: number = INK) => fixed(g, c, 0, BLINK, 0.28);
  for (const s of [-1, 1]) {
    const m = (x: number, y: number): P2 => [s * x, y];
    out.push(
      lid(patch([m(0.02, 0.27), m(0.045, 0.297), m(0.088, 0.297), m(0.118, 0.268), m(0.085, 0.244), m(0.045, 0.244)], 0.004), PAPER),
      lid(patch(oval(s * 0.062 + 0.008, 0.272, 0.0165, 0.021), 0.007)),
      lid(brush([m(0.012, 0.276), m(0.045, 0.3), m(0.088, 0.296), m(0.136, 0.262)], (t) => 0.009 + 0.018 * t * (1.35 - t), 0.01)),
      fixed(brush([m(0.032, 0.236), m(0.07, 0.226), m(0.108, 0.244)], press(0.009), 0.004), INK),
      fixed(brush([m(0.044, 0.21), m(0.076, 0.2), m(0.1, 0.21)], press(0.007), 0.004), INK),
      fixed(brush([m(0.054, 0.155), m(0.074, 0.11), m(0.066, 0.055)], press(0.009), 0.004), INK),
    );
  }
  out.push(
    fixed(
      brush(
        [
          [-0.052, 0.074],
          [-0.02, 0.088],
          [0.004, 0.08],
          [0.028, 0.087],
          [0.056, 0.064],
        ],
        (t) => 0.011 * Math.sin(Math.PI * t) ** 0.6 + 0.003,
        0.006,
      ),
      INK,
    ),
    fixed(
      brush(
        [
          [-0.03, 0.052],
          [0.004, 0.046],
          [0.034, 0.05],
        ],
        press(0.009),
        0.005,
      ),
      INK,
    ),
    fixed(patch(oval(0.05, 0.1, 0.0055, 0.0055, 8), 0.005), INK),
    lockOfHair(
      [
        [0, 0.53, 0.02],
        [0, 0.4, 0.09],
        [0, 0.2, 0.12],
        [0.01, -0.02, 0.12],
        [0, -0.2, 0.14],
      ],
      0.155,
      0.11,
      INK,
    ),
    lockOfHair(
      [
        [-0.03, 0.5, -0.03],
        [-0.135, 0.42, -0.06],
        [-0.172, 0.22, -0.045],
        [-0.165, 0.02, -0.06],
        [-0.2, -0.2, -0.08],
      ],
      0.056,
      0.095,
      INK,
    ),
    lockOfHair(
      [
        [0.0, 0.5, -0.05],
        [0.1, 0.43, -0.12],
        [0.142, 0.28, -0.115],
        [0.14, 0.08, -0.1],
        [0.165, -0.24, -0.1],
      ],
      0.07,
      0.085,
      INK,
    ),
    lockOfHair(
      [
        [0.02, 0.51, 0.02],
        [0.13, 0.42, 0.0],
        [0.17, 0.2, 0.0],
        [0.17, -0.05, 0.0],
        [0.2, -0.28, -0.02],
      ],
      0.055,
      0.1,
      INK,
    ),
    lockOfHair(
      [
        [-0.1, 0.47, -0.02],
        [-0.182, 0.33, -0.075],
        [-0.2, 0.14, -0.085],
        [-0.21, -0.06, -0.11],
      ],
      0.012,
      0.018,
      PAPER,
    ),
    lockOfHair(
      [
        [0.06, 0.48, -0.06],
        [0.16, 0.38, -0.13],
        [0.185, 0.2, -0.135],
        [0.19, -0.1, -0.13],
      ],
      0.01,
      0.016,
      PAPER,
    ),
    fixed(new THREE.SphereGeometry(1, 16, 8, 0, Math.PI * 2, 0, Math.PI * 0.42).scale(0.178, 0.17, 0.195), INK).translate(0, 0.375, 0.01),
    fixed(new THREE.TorusGeometry(0.036, 0.007, 5, 14), PAPER)
      .rotateY(0.5)
      .translate(-0.155, 0.06, -0.14),
  );
  for (let i = 0; i < 6; i++) {
    const x = -0.1 + i * 0.034;
    out.push(
      fixed(
        brush(
          [
            [x * 0.8, 0.43],
            [x, 0.37],
            [x * 1.05 + 0.004, 0.336 + 0.012 * (i % 2)],
          ],
          (t) => 0.046 * (1 - 0.35 * t),
          0.02 + 0.003 * (i % 2),
        ),
        INK,
      ),
    );
  }
  shape = SKULL;
  return rough(merge(...out), 0.6);
}
