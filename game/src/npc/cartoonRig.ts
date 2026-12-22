import * as THREE from "three";
import { TOON } from "../render/cartoon";
import { ACC, BLINK, FARM, FEAT, fixed, INST, loft, merge, prep, rough, shade, SHIN, SWAY, THIGH, TWO, UARM, WHITE } from "./rig";
import type { Look } from "./rigTypes";
import type { Pose } from "./rig";

type G = THREE.BufferGeometry;
type Row = { y: number; w: number; d: number; cx?: number; cz?: number; p?: number };

const HZ = -0.21;
const COAL = 0x1c1f1d;
const TAPE = 0xc9ccbf;

function box(w: number, h: number, d: number, taper = 0.86, p = 5, seg = 16): G {
  return loft(
    [
      { y: -h, w: w * taper, d: d * taper, p },
      { y: -h * 0.8, w, d, p },
      { y: h * 0.8, w, d, p },
      { y: h, w: w * taper, d: d * taper, p },
    ],
    seg,
    0.0,
    0.0,
  );
}
function smoothRows(keys: Row[], n: number): Row[] {
  const out: Row[] = [];
  const curve = (f: (r: Row) => number) => new THREE.CatmullRomCurve3(keys.map((k) => new THREE.Vector3(k.y, f(k), 0)));
  const cw = curve((r) => r.w),
    cd = curve((r) => r.d),
    cz = curve((r) => r.cz ?? 0),
    cx = curve((r) => r.cx ?? 0);
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const a = cw.getPoint(t);
    out.push({ y: a.x, w: Math.max(0.004, a.y), d: Math.max(0.004, cd.getPoint(t).y), cz: cz.getPoint(t).y, cx: cx.getPoint(t).y, p: keys[0]!.p });
  }
  return out;
}

const SKULL: Row[] = [
  { y: -0.185, w: 0.07, d: 0.06, cz: HZ - 0.02, p: 2.6 },
  { y: -0.15, w: 0.125, d: 0.105, cz: HZ - 0.015 },
  { y: -0.08, w: 0.148, d: 0.128, cz: HZ - 0.005 },
  { y: 0.0, w: 0.132, d: 0.127, cz: HZ },
  { y: 0.09, w: 0.112, d: 0.128, cz: HZ },
  { y: 0.19, w: 0.104, d: 0.13, cz: HZ + 0.01 },
  { y: 0.26, w: 0.05, d: 0.07, cz: HZ + 0.015 },
];
function skull(seg: number, n: number): G {
  const g = prep(loft(smoothRows(SKULL, n), seg, -0.004, 0.004));
  return shade(g, (_x, y, z) => (y < -0.05 && z < HZ + 0.06 ? 0.8 : 1));
}

function nose(): G {
  return prep(
    loft(
      [
        { y: -0.075, w: 0.012, d: 0.012, cz: HZ - 0.195, p: 2.4 },
        { y: -0.066, w: 0.036, d: 0.034, cz: HZ - 0.185, p: 2.4 },
        { y: -0.036, w: 0.044, d: 0.05, cz: HZ - 0.16, p: 2.4 },
        { y: 0.01, w: 0.032, d: 0.048, cz: HZ - 0.135, p: 2.4 },
        { y: 0.055, w: 0.024, d: 0.034, cz: HZ - 0.125, p: 2.4 },
        { y: 0.09, w: 0.022, d: 0.02, cz: HZ - 0.115, p: 2.4 },
      ],
      12,
      0,
      0,
    ),
    0xe6cfc2,
  );
}

function eyes(): G[] {
  const out: G[] = [];
  for (const s of [-1, 1]) {
    const x = s * 0.058,
      z = HZ - 0.112;
    out.push(
      prep(
        new THREE.SphereGeometry(1, 10, 7)
          .scale(0.036, 0.02, 0.016)
          .rotateY(s * -0.3)
          .translate(x, 0.018, z + 0.002),
        0xb79a8c,
      ),
      fixed(
        new THREE.SphereGeometry(1, 10, 7)
          .scale(0.027, 0.014, 0.014)
          .rotateY(s * -0.3)
          .translate(x, 0.043, z - 0.002),
        0xd9d5c3,
        0,
        BLINK,
        0.036,
      ),
      fixed(new THREE.SphereGeometry(1, 8, 6).scale(0.011, 0.013, 0.008).translate(x - 0.006, 0.042, z - 0.014), COAL, 0, BLINK, 0.036),
      prep(
        box(0.034, 0.012, 0.02, 0.8, 3, 10)
          .rotateZ(s * -0.16)
          .translate(x, 0.062, z),
        0xdcc3b4,
      ),
    );
  }
  return out;
}

function line(pts: [number, number][], r: number, feat: number): G {
  const c = new THREE.CatmullRomCurve3(pts.map(([x, y]) => new THREE.Vector3(x, y, HZ - 0.122 + Math.abs(x) * 0.35)));
  return fixed(new THREE.TubeGeometry(c, 10, r, 5), 0x3b2320, feat);
}

function headGeo(): G {
  const parts: G[] = [
    skull(20, 16),
    nose(),
    ...eyes(),
    prep(
      box(0.098, 0.017, 0.024, 0.75, 3, 14)
        .rotateZ(-0.05)
        .translate(0, 0.084, HZ - 0.118),
      0xa8a8a8,
      ACC,
    ),
    prep(
      loft(
        [
          { y: -0.16, w: 0.12, d: 0.11 },
          { y: 0.02, w: 0.1, d: 0.1 },
        ],
        14,
        0,
        0,
      )
        .rotateX(0.7)
        .translate(0, -0.03, HZ + 0.12),
    ),
    line(
      [
        [-0.06, -0.1],
        [-0.01, -0.104],
        [0.05, -0.092],
        [0.075, -0.07],
      ],
      0.0065,
      FEAT.SMILE,
    ),
    line(
      [
        [-0.062, -0.115],
        [0, -0.1],
        [0.062, -0.117],
      ],
      0.0065,
      FEAT.FLAT,
    ),
    fixed(new THREE.SphereGeometry(1, 10, 8).scale(0.034, 0.03, 0.02).translate(0.008, -0.112, HZ - 0.112), 0x3b2320, FEAT.MOUTH_O),
  ];
  for (const s of [-1, 1]) {
    parts.push(
      prep(
        box(0.014, 0.058, 0.036, 0.7, 2.6, 12)
          .rotateY(s * 0.55)
          .rotateZ(s * -0.15)
          .translate(s * 0.142, 0.02, HZ + 0.02),
        0xe0b9a8,
      ),
      prep(
        loft(
          [
            { y: -0.175, w: 0.012, d: 0.014, cx: s * 0.108, cz: HZ - 0.112, p: 2.6 },
            { y: -0.14, w: 0.026, d: 0.026, cx: s * 0.1, cz: HZ - 0.118, p: 2.6 },
            { y: -0.105, w: 0.042, d: 0.03, cx: s * 0.076, cz: HZ - 0.128, p: 2.6 },
            { y: -0.075, w: 0.046, d: 0.028, cx: s * 0.045, cz: HZ - 0.136, p: 2.6 },
            { y: -0.05, w: 0.024, d: 0.016, cx: s * 0.026, cz: HZ - 0.134, p: 2.6 },
          ],
          12,
          0,
          0,
        ),
        WHITE,
        ACC,
        FEAT.MUSTACHE,
      ),
      prep(box(0.026, 0.19, 0.03, 0.7, 2.6, 10).translate(s * 0.13, -0.18, HZ + 0.02), WHITE, ACC, FEAT.BRAIDS, SWAY, 0.05),
    );
  }
  parts.push(
    prep(
      box(0.115, 0.12, 0.034, 0.9, 3, 16)
        .rotateX(-0.12)
        .translate(0, 0.02, HZ + 0.115),
      WHITE,
      ACC,
      FEAT.HAIR,
    ),
    prep(box(0.05, 0.17, 0.035, 0.6, 2.6, 10).translate(0, -0.06, HZ + 0.17), WHITE, ACC, FEAT.PONYTAIL, SWAY, 0.05),
    prep(
      loft(
        [
          { y: -0.36, w: 0.05, d: 0.03, cz: HZ - 0.13, p: 3 },
          { y: -0.3, w: 0.11, d: 0.05, cz: HZ - 0.12, p: 3 },
          { y: -0.14, w: 0.15, d: 0.09, cz: HZ - 0.05, p: 3 },
          { y: -0.075, w: 0.153, d: 0.1, cz: HZ - 0.02, p: 3 },
        ],
        16,
        0,
        0,
      ),
      WHITE,
      ACC,
      FEAT.BEARD,
    ),
  );
  return rough(merge(...parts), 0.8);
}

function goggles(feat: number, y: number): G[] {
  return [
    fixed(
      loft(
        [
          { y: -0.016, w: 0.138, d: 0.155, cz: HZ },
          { y: 0.016, w: 0.138, d: 0.155, cz: HZ },
        ],
        16,
        0,
        0,
      ),
      COAL,
      feat,
    ).translate(0, y, 0),
    fixed(box(0.1, 0.038, 0.03, 0.85, 4, 14).translate(0, y, HZ - 0.15), COAL, feat),
    rough(fixed(box(0.086, 0.026, 0.014, 0.85, 4, 14).translate(0, y, HZ - 0.176), 0x6d5b22, feat), 0.2, true),
  ];
}

function capGeo(): G {
  const parts: G[] = [
    prep(
      loft(
        smoothRows(
          [
            { y: 0.1, w: 0.132, d: 0.15, cz: HZ + 0.01, p: 2.5 },
            { y: 0.2, w: 0.136, d: 0.152, cz: HZ + 0.015 },
            { y: 0.28, w: 0.122, d: 0.136, cz: HZ + 0.03, cx: 0.008 },
            { y: 0.325, w: 0.085, d: 0.1, cz: HZ + 0.06, cx: 0.022 },
            { y: 0.335, w: 0.03, d: 0.04, cz: HZ + 0.075, cx: 0.03 },
          ],
          10,
        ),
        20,
        null,
        0.002,
      ),
    ),
    prep(
      loft(
        [
          { y: 0.096, w: 0.146, d: 0.164, cz: HZ + 0.01, p: 2.5 },
          { y: 0.165, w: 0.148, d: 0.166, cz: HZ + 0.012, p: 2.5 },
        ],
        20,
        0,
        0,
      ),
      0xb8b8b8,
    ),
    prep(
      box(0.112, 0.012, 0.075, 0.9, 2.6, 18)
        .rotateX(0.24)
        .translate(0, 0.118, HZ - 0.195),
      0x8a8a8a,
      INST,
      FEAT.STRIPE,
    ),
    fixed(new THREE.TorusGeometry(0.178, 0.013, 6, 18, Math.PI).scale(1, 1.12, 1.6).translate(0, 0.15, HZ + 0.03), COAL, FEAT.STRIPE),
  ];
  for (const s of [-1, 1])
    parts.push(
      prep(box(0.036, 0.074, 0.056, 0.8, 3, 14).translate(s * 0.182, 0.1, HZ + 0.03), WHITE, TWO, FEAT.STRIPE),
      fixed(box(0.018, 0.066, 0.05, 0.9, 3, 12).translate(s * 0.152, 0.098, HZ + 0.03), COAL, FEAT.STRIPE),
    );
  parts.push(...goggles(FEAT.GOGGLES_UP, 0.215));
  return rough(merge(...parts), 0.95);
}

function helmetGeo(): G {
  const shell = loft(
    smoothRows(
      [
        { y: 0.06, w: 0.15, d: 0.165, cz: HZ + 0.03, p: 3 },
        { y: 0.2, w: 0.172, d: 0.196, cz: HZ + 0.03 },
        { y: 0.33, w: 0.158, d: 0.18, cz: HZ + 0.045 },
        { y: 0.4, w: 0.1, d: 0.12, cz: HZ + 0.06 },
        { y: 0.41, w: 0.03, d: 0.04, cz: HZ + 0.06 },
      ],
      10,
    ),
    18,
    0,
    0,
  );
  const pads = [-1, 1].map((s) => prep(box(0.026, 0.085, 0.07, 0.8, 3, 12).translate(s * 0.142, 0.03, HZ + 0.03), 0x555555));
  return rough(
    merge(
      prep(shell),
      prep(
        box(0.03, 0.03, 0.2, 0.8, 3, 12)
          .rotateX(0.05)
          .translate(0, 0.4, HZ + 0.05),
        WHITE,
        ACC,
      ),
      ...pads,
      ...goggles(0, 0.16),
    ),
    0.5,
  );
}

function furGeo(): G {
  const parts: G[] = [
    prep(box(0.168, 0.075, 0.18, 0.85, 3.4, 20).translate(0, 0.24, HZ + 0.03), 0x9a9a9a),
    prep(
      box(0.178, 0.06, 0.05, 0.88, 3, 18)
        .rotateX(-0.12)
        .translate(0, 0.2, HZ - 0.165),
    ),
  ];
  for (const [s, r] of [
    [-1, 1.25],
    [1, 0.5],
  ] as const)
    parts.push(
      prep(box(0.032, 0.13, 0.09, 0.8, 3, 14).translate(0, -0.12, 0))
        .rotateZ(s * r)
        .translate(s * 0.17, 0.22, HZ + 0.04),
    );
  return rough(merge(...parts), 1);
}

const TORSO: Row[] = smoothRows(
  [
    { y: -0.24, w: 0.2, d: 0.17, cz: -0.01, p: 2.9 },
    { y: -0.17, w: 0.285, d: 0.245, cz: -0.045 },
    { y: -0.04, w: 0.315, d: 0.275, cz: -0.05 },
    { y: 0.12, w: 0.34, d: 0.265, cz: -0.02 },
    { y: 0.3, w: 0.395, d: 0.255, cz: 0.015 },
    { y: 0.46, w: 0.425, d: 0.24, cz: 0.045 },
    { y: 0.58, w: 0.385, d: 0.205, cz: 0.08 },
    { y: 0.67, w: 0.25, d: 0.15, cz: 0.105 },
    { y: 0.7, w: 0.09, d: 0.07, cz: 0.11 },
  ],
  26,
);
function torsoAt(y: number): Row {
  return TORSO.reduce((a, b) => (Math.abs(b.y - y) < Math.abs(a.y - y) ? b : a));
}
function band(y: number, h: number, c: THREE.ColorRepresentation, feat: number, grow = 0.012): G {
  const r = (yy: number) => {
    const t = torsoAt(yy);
    return { ...t, y: yy, w: t.w + grow, d: t.d + grow };
  };
  return fixed(loft([r(y - h), r(y), r(y + h)], 26, null, null), c, feat);
}
function onChest(x: number, y: number): [number, number] {
  const t = torsoAt(y);
  const k = Math.min(0.96, Math.abs(x) / t.w);
  return [(t.cz ?? 0) - t.d * (1 - k ** 2.9) ** (1 / 2.9), Math.sign(x) * -0.5 * k ** 2];
}

function torsoGeo(): G {
  const body = prep(loft(TORSO, 28, 0.02, 0.004));
  shade(body, (x, y, z) => {
    const stain = Math.hypot(x - 0.13, (y + 0.02) * 0.8, (z + 0.3) * 0.4) < 0.085 || Math.hypot(x + 0.19, y - 0.1, (z + 0.27) * 0.4) < 0.055;
    return (stain ? 0.62 : 1) * (y < -0.15 ? 0.8 : 1);
  });
  const tone = body.getAttribute("npcTone") as THREE.BufferAttribute;
  const pos = body.getAttribute("position");
  for (let i = 0; i < pos.count; i++) if (pos.getY(i) > 0.335) tone.setX(i, TWO);
  const parts: G[] = [
    body,
    band(0.02, 0.028, TAPE, FEAT.REFLECT),
    band(0.315, 0.028, TAPE, FEAT.REFLECT),
    fixed(box(0.012, 0.29, 0.012, 0.9, 3, 8).rotateX(-0.045).translate(0.012, 0.1, -0.29), 0x2a2d2b),
    prep(box(0.2, 0.2, 0.11, 0.88, 3.4, 18).rotateX(0.12).translate(0, 0.27, 0.33), WHITE, ACC, FEAT.BACKPACK),
    rough(
      prep(
        loft(
          [
            { y: -0.05, w: 0.27, d: 0.21, p: 2.6 },
            { y: 0.0, w: 0.3, d: 0.24, p: 2.6 },
            { y: 0.07, w: 0.27, d: 0.21, p: 2.6 },
          ],
          20,
          0,
          0,
        )
          .rotateX(0.35)
          .translate(0, 0.55, -0.04),
        0x8c8577,
        INST,
        FEAT.FUR_TRIM,
      ),
      1,
    ),
  ];
  const [rz, ry] = onChest(-0.2, 0.42);
  parts.push(
    fixed(
      box(0.036, 0.062, 0.026, 0.9, 4, 12)
        .rotateY(ry)
        .translate(-0.2, 0.41, rz - 0.015),
      COAL,
      FEAT.REFLECT,
    ),
    fixed(new THREE.CylinderGeometry(0.008, 0.008, 0.13, 5).translate(-0.222, 0.52, rz - 0.008), COAL, FEAT.REFLECT),
  );
  for (const s of [-1, 1]) {
    const [z, yaw] = onChest(s * 0.19, 0.17);
    parts.push(
      prep(
        box(0.082, 0.062, 0.016, 0.94, 5, 14)
          .rotateY(yaw)
          .translate(s * 0.19, 0.17, z - 0.006),
        0xc4c4c4,
        INST,
        FEAT.POCKETS,
      ),
      prep(
        box(0.09, 0.018, 0.022, 0.94, 5, 14)
          .rotateY(yaw)
          .translate(s * 0.19, 0.235, z - 0.008),
        0xa4a4a4,
        INST,
        FEAT.POCKETS,
      ),
    );
  }
  for (const s of [-1, 1]) {
    const y = s < 0 ? 0.02 : -0.05;
    const x = s * 0.085 + 0.01;
    const [z] = onChest(x, y);
    parts.push(
      fixed(box(0.055, 0.075, 0.06, 0.9, 3.4, 12).translate(x, y, z - 0.055), 0xd8d3c4, FEAT.CARGO),
      fixed(box(0.056, 0.035, 0.1, 0.9, 3.4, 12).translate(x, y - 0.065, z - 0.09), 0xb3372c, FEAT.CARGO),
      fixed(box(0.06, 0.012, 0.066, 0.95, 3.4, 12).translate(x, y + 0.02, z - 0.055), COAL, FEAT.CARGO),
      fixed(
        box(0.009, 0.2, 0.009, 1, 3, 6)
          .rotateZ(s * -0.32)
          .translate(x + s * 0.06, y + 0.24, z - 0.03),
        0xd8d3c4,
        FEAT.CARGO,
      ),
    );
  }
  return rough(merge(...parts), 0.85);
}

function collarGeo(): G {
  const rows: Row[] = [
    { y: 0.33, w: 0.23, d: 0.17, cz: -0.12, p: 2.7 },
    { y: 0.4, w: 0.25, d: 0.2, cz: -0.12, p: 2.7 },
    { y: 0.5, w: 0.235, d: 0.2, cz: -0.115, p: 2.7 },
    { y: 0.535, w: 0.21, d: 0.18, cz: -0.115, p: 2.7 },
    { y: 0.49, w: 0.185, d: 0.155, cz: -0.115, p: 2.7 },
    { y: 0.36, w: 0.17, d: 0.13, cz: -0.115, p: 2.7 },
  ];
  const g = loft(rows, 24, null, null);
  const p = g.getAttribute("position");
  for (let i = 0; i < p.count; i++) {
    const front = Math.max(0, (-0.16 - p.getZ(i)) / 0.16);
    if (p.getY(i) > 0.36) p.setY(i, p.getY(i) - Math.min(1, front) * 0.12);
  }
  g.computeVertexNormals();
  return rough(prep(g), 0.95);
}

function sleeve(len: number, r0: number, r1: number, sag: number, src = INST): G {
  const rows = smoothRows(
    [
      { y: -len - r1 * 0.4, w: r1 * 0.55, d: r1 * 0.55, p: 2.4 },
      { y: -len, w: r1, d: r1, cz: sag * 0.3 },
      { y: -len * 0.72, w: r1 * 1.08, d: r1 * 1.1, cz: sag },
      { y: -len * 0.35, w: (r0 + r1) / 2, d: (r0 + r1) / 2, cz: sag * 0.5 },
      { y: 0, w: r0, d: r0 },
      { y: r0 * 0.6, w: r0 * 0.6, d: r0 * 0.6 },
    ],
    12,
  );
  return prep(loft(rows, 14, 0.004, 0.004), WHITE, src);
}

function forearm(): G {
  const g = sleeve(FARM, 0.108, 0.122, 0.018);
  const tape = fixed(
    loft(
      [
        { y: -0.165, w: 0.139, d: 0.142, cz: 0.012 },
        { y: -0.11, w: 0.136, d: 0.139, cz: 0.012 },
      ],
      14,
      null,
      null,
    ),
    TAPE,
    FEAT.REFLECT,
  );
  const cuff = prep(
    loft(
      [
        { y: -FARM - 0.03, w: 0.095, d: 0.095 },
        { y: -FARM + 0.02, w: 0.1, d: 0.1 },
      ],
      14,
      0,
      0,
    ),
    0x777777,
  );
  return rough(merge(g, tape, cuff), 0.85);
}

function gloveGeo(): G {
  return rough(
    merge(
      prep(box(0.062, 0.1, 0.092, 0.8, 3.2, 16).translate(0, -FARM - 0.11, -0.006)),
      prep(
        box(0.028, 0.06, 0.034, 0.75, 2.8, 12)
          .rotateX(-0.55)
          .translate(0, -FARM - 0.075, -0.105),
      ),
      prep(box(0.074, 0.028, 0.09, 0.95, 3, 14).translate(0, -FARM - 0.02, 0), 0x9a9a9a),
    ),
    0.9,
  );
}

function bootGeo(): G {
  return rough(
    merge(
      prep(box(0.075, 0.075, 0.085, 0.92, 3, 16).translate(0, 0.005, 0.015)),
      prep(
        loft(
          [
            { y: -0.095, w: 0.076, d: 0.15, p: 3 },
            { y: -0.05, w: 0.08, d: 0.155, p: 3 },
            { y: -0.02, w: 0.068, d: 0.12, cz: 0.02, p: 3 },
            { y: 0.02, w: 0.05, d: 0.07, cz: 0.05, p: 3 },
          ],
          18,
          0,
          0,
        ).translate(0, 0, -0.055),
      ),
      fixed(
        loft(
          [
            { y: -0.108, w: 0.084, d: 0.162, p: 3 },
            { y: -0.085, w: 0.086, d: 0.165, p: 3 },
          ],
          18,
          0,
          0,
        ).translate(0, 0, -0.055),
        COAL,
      ),
    ),
    0.7,
  );
}

function pelvisGeo(): G {
  const g = loft(
    smoothRows(
      [
        { y: -0.24, w: 0.09, d: 0.1, cz: 0.02, p: 2.8 },
        { y: -0.2, w: 0.19, d: 0.17, cz: 0.02 },
        { y: -0.08, w: 0.23, d: 0.2, cz: 0.02 },
        { y: 0.06, w: 0.22, d: 0.19, cz: 0 },
        { y: 0.12, w: 0.1, d: 0.1, cz: 0 },
      ],
      10,
    ),
    20,
    0,
    0,
  );
  return rough(prep(g), 0.9);
}

function legs(): [G, G] {
  const k = TOON.leg;
  const shin = merge(
    sleeve(SHIN * k, 0.1, 0.112, 0.014),
    fixed(
      loft(
        [
          { y: -SHIN * k * 0.62, w: 0.128, d: 0.13, cz: 0.012 },
          { y: -SHIN * k * 0.32, w: 0.12, d: 0.122, cz: 0.012 },
        ],
        14,
        null,
        null,
      ),
      TAPE,
      FEAT.REFLECT,
    ),
  );
  return [rough(sleeve(THIGH * k, 0.12, 0.1, 0.0), 0.9), rough(shin, 0.9)];
}

function skiGeo(): G {
  const parts: G[] = [
    prep(new THREE.BoxGeometry(0.105, 0.026, 1.55).translate(0, -0.13, -0.08)),
    prep(new THREE.BoxGeometry(0.1, 0.022, 0.2).rotateX(0.55).translate(0, -0.083, -0.935)),
    prep(new THREE.BoxGeometry(0.092, 0.02, 0.1).rotateX(1.0).translate(0, 0.005, -1.05), 0xbdbdbd),
    fixed(new THREE.BoxGeometry(0.09, 0.05, 0.36).translate(0, -0.105, -0.05), COAL),
    fixed(new THREE.BoxGeometry(0.107, 0.028, 0.09).translate(0, -0.129, -0.55), TAPE),
    fixed(new THREE.BoxGeometry(0.107, 0.028, 0.04).translate(0, -0.129, -0.66), TAPE),
  ];
  return merge(...parts);
}

function poleGeo(): G {
  return merge(
    prep(new THREE.CylinderGeometry(0.012, 0.01, 1.1, 6), 0xb8b8b8).translate(0, -0.55, 0),
    fixed(box(0.024, 0.08, 0.026, 0.9, 3, 10), COAL).translate(0, -0.02, 0),
    fixed(new THREE.CylinderGeometry(0.06, 0.06, 0.012, 8), COAL).translate(0, -1.0, 0),
  );
}

function lowBodyGeo(): G {
  const rows = [-0.24, -0.15, 0.0, 0.2, 0.33, 0.35, 0.47, 0.6, 0.7].map((y) => ({ ...torsoAt(y), y }));
  const body = prep(loft(rows, 10, 0, 0));
  const tone = body.getAttribute("npcTone") as THREE.BufferAttribute;
  const pos = body.getAttribute("position");
  for (let i = 0; i < pos.count; i++) if (pos.getY(i) > 0.34) tone.setX(i, TWO);
  return merge(body, ...[-1, 1].map((s) => prep(new THREE.CapsuleGeometry(0.115, 0.5, 2, 7).rotateZ(s * 0.1).translate(s * 0.44, 0.14, 0))));
}
function lowHeadGeo(): G {
  return merge(
    skull(9, 6),
    prep(box(0.04, 0.05, 0.05, 0.6, 3, 6).translate(0, -0.015, HZ - 0.15), 0xe6cfc2),
    fixed(new THREE.BoxGeometry(0.17, 0.022, 0.03).translate(0, 0.05, HZ - 0.115), COAL),
    prep(box(0.14, 0.12, 0.155, 0.8, 2.6, 9).translate(0, 0.215, HZ + 0.02), WHITE, ACC),
  );
}
function lowLegGeo(): G {
  return merge(
    prep(new THREE.CapsuleGeometry(0.11, 0.26, 2, 7)).translate(0, -0.2, 0),
    prep(new THREE.BoxGeometry(0.15, 0.1, 0.3), 0x404040).translate(0, -0.48, -0.05),
  );
}
function lowFullGeo(): G {
  const body = loft(
    [
      { y: 0.3, w: 0.2, d: 0.17 },
      { y: 0.5, w: 0.33, d: 0.26 },
      { y: 0.95, w: 0.5, d: 0.27 },
      { y: 1.12, w: 0.44, d: 0.22, cz: 0.04 },
      { y: 1.22, w: 0.12, d: 0.1, cz: 0.08 },
    ],
    9,
    0,
    0,
  );
  return merge(
    prep(body),
    prep(new THREE.BoxGeometry(0.15, 0.36, 0.18), 0x404040).translate(-0.13, 0.18, 0),
    prep(new THREE.BoxGeometry(0.15, 0.36, 0.18), 0x404040).translate(0.13, 0.18, 0),
    prep(box(0.13, 0.12, 0.13, 0.8, 3, 7).translate(0, 1.06, -0.27), 0xd8b49c),
    prep(box(0.15, 0.08, 0.16, 0.8, 3, 7).translate(0, 1.25, -0.25), 0x707070),
  );
}

const slack = {} as Pose;
export function hauling(pose: Pose, look: Look): boolean {
  return !!look.load && !pose.board && !pose.xc && !pose.cup && !pose.phone && pose.hipL + pose.hipR < 2.2;
}
export function slouch(pose: Pose, look: Look): Pose {
  const seed = look.seed ?? 0.37;
  const p = Object.assign(slack, pose);
  if (pose.hipL + pose.hipR > 2.2) return p;
  const swing = pose.hipL - pose.hipR;
  const still = 1 - Math.min(1, Math.abs(swing) * 2.5);
  const side = seed < 0.5 ? -1 : 1;
  p.torsoPitch += 0.13;
  p.headPitch -= 0.14;
  p.torsoRoll += side * 0.085 * still + swing * 0.17;
  p.torsoYaw += side * 0.12 * still - swing * 0.1;
  if (hauling(pose, look)) {
    p.poles = false;
    p.torsoRoll = -0.13 + swing * 0.14;
    p.torsoPitch += 0.06;
    p.headPitch -= 0.06;
    p.shR = 0.6;
    p.elbowR = 1.75;
    p.armOutR = 0.62;
    p.twistR = 0.1;
    p.shL = 0.12 + swing * 0.15;
    p.elbowL = 0.3;
    p.armOutL = 0.3;
    return p;
  }
  if (pose.skis === 1 || pose.board) return p;
  if (side > 0) p.legOutL += 0.16 * still;
  else p.legOutR += 0.16 * still;
  const free = !pose.cup && !pose.phone && !pose.shovel && !pose.flag && !pose.poles;
  if (free && still > 0.5 && Math.abs(pose.shL) < 0.12 && pose.elbowL < 0.5) {
    p.shL = -0.42;
    p.elbowL = 1.05;
    p.armOutL = 0.2;
    p.twistL = 0.5;
    p.shR += 0.12;
    p.armOutR = 0.04;
  }
  return p;
}

export const BUNDLE: readonly { x: number; y: number; z: number; pitch: number; yaw: number; roll: number; len: number; color: THREE.Color }[] = [
  { x: 0.31, y: 0.8, z: 0.12, pitch: -0.5, yaw: 0.1, roll: 0.2, len: 1.12, color: new THREE.Color("#3a6a86") },
  { x: 0.38, y: 0.86, z: 0.06, pitch: -0.42, yaw: -0.08, roll: 0.5, len: 1.12, color: new THREE.Color("#3a6a86") },
  { x: 0.25, y: 0.9, z: 0.2, pitch: -0.66, yaw: 0.26, roll: -0.3, len: 0.95, color: new THREE.Color("#b08a2e") },
  { x: 0.42, y: 0.93, z: 0.1, pitch: -0.34, yaw: -0.24, roll: 0.9, len: 0.95, color: new THREE.Color("#b08a2e") },
  { x: 0.33, y: 0.98, z: 0.02, pitch: -0.82, yaw: 0.05, roll: 0.1, len: 0.55, color: new THREE.Color("#c2447a") },
  { x: 0.29, y: 1.01, z: -0.1, pitch: -0.2, yaw: 0.42, roll: 0.4, len: 0.55, color: new THREE.Color("#c2447a") },
];
export const KID_HELMET = new THREE.Color("#d8a02a");

export function cartoonParts(P: Record<string, number>): Map<number, G> {
  const [thigh, shin] = legs();
  return new Map<number, G>([
    [P.Pelvis!, pelvisGeo()],
    [P.Torso!, torsoGeo()],
    [P.Scarf!, collarGeo()],
    [P.Head!, headGeo()],
    [P.Beanie!, capGeo()],
    [P.Helmet!, helmetGeo()],
    [P.Fur!, furGeo()],
    [P.UArm!, rough(sleeve(UARM, 0.118, 0.112, 0.012), 0.85)],
    [P.FArm!, forearm()],
    [P.Glove!, gloveGeo()],
    [P.Thigh!, thigh],
    [P.Shin!, shin],
    [P.Boot!, bootGeo()],
    [P.Ski!, skiGeo()],
    [P.Pole!, poleGeo()],
    [P.LowBody!, lowBodyGeo()],
    [P.LowHead!, lowHeadGeo()],
    [P.LowLeg!, lowLegGeo()],
    [P.LowFull!, lowFullGeo()],
  ]);
}
