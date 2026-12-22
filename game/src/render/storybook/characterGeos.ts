import * as THREE from "three";
import { ACC, CLOTH, FARM, FEAT, fixed, loft, merge, prep, PART, type Ring, rough, SHIN, SWAY, THIGH, UARM, WHITE, WOBBLE } from "../../npc/rig";

const CREAM = 0xf6ead2;
const MUSTARD = 0xe7ab3c;
const INK = 0x2b2030;

type Tone = (x: number, y: number, z: number) => readonly [number, number, number] | number;

function tint(g: THREE.BufferGeometry, f: Tone): THREE.BufferGeometry {
  const p = g.getAttribute("position");
  const c = g.getAttribute("color") as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const k = f(p.getX(i), p.getY(i), p.getZ(i));
    const [r, gr, b] = typeof k === "number" ? [k, k, k] : k;
    c.setXYZ(i, c.getX(i) * r, c.getY(i) * gr, c.getZ(i) * b);
  }
  return g;
}

function furRing(rx: number, rz: number, thick: number, lumps: number): THREE.BufferGeometry {
  const g = new THREE.TorusGeometry(1, thick / ((rx + rz) / 2), 8, 36).rotateX(Math.PI / 2);
  const p = g.getAttribute("position");
  for (let i = 0; i < p.count; i++) {
    const a = Math.atan2(p.getZ(i), p.getX(i));
    const k = 1 + 0.035 * Math.sin(a * lumps) + 0.02 * Math.sin(a * lumps * 2.3 + 1);
    p.setXYZ(i, p.getX(i) * rx * k, p.getY(i) * ((rx + rz) / 2) * (1 + 0.16 * Math.sin(a * lumps + 1.4)), p.getZ(i) * rz * k);
  }
  g.computeVertexNormals();
  return g;
}

const COAT: [y: number, w: number, d: number][] = [
  [-0.26, 0.285, 0.25],
  [-0.2, 0.268, 0.234],
  [-0.1, 0.24, 0.208],
  [0, 0.22, 0.188],
  [0.1, 0.208, 0.176],
  [0.2, 0.205, 0.172],
  [0.3, 0.204, 0.168],
  [0.39, 0.192, 0.155],
  [0.46, 0.165, 0.134],
  [0.52, 0.12, 0.105],
  [0.56, 0.085, 0.08],
];

function coatAt(y: number): [number, number] {
  for (let i = 0; i < COAT.length - 1; i++) {
    const a = COAT[i],
      b = COAT[i + 1];
    if (y <= b[0]) {
      const t = Math.max(0, (y - a[0]) / (b[0] - a[0]));
      return [a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
    }
  }
  return [0.08, 0.08];
}

function coat(): THREE.BufferGeometry {
  const rings: Ring[] = [];
  for (let y = -0.26; y <= 0.561; y += 0.0273) {
    const [w, d] = coatAt(y);
    rings.push({ y, w, d, p: 2.15 });
  }
  const body = tint(prep(loft(rings, 40, 0.02, 0.01)), (x, y, z) => {
    const fold = y < 0.05 ? 1 - 0.16 * Math.max(0, Math.sin(Math.atan2(x, z) * 9)) * Math.min(1, (0.05 - y) * 5) : 1;
    return fold * (0.86 + 0.14 * Math.min(1, (y + 0.26) * 3));
  });
  const hem = fixed(furRing(0.288, 0.254, 0.032, 13), CREAM, CLOTH).translate(0, -0.255, 0);
  const parts = [body, hem];
  const zig = 18;
  for (let i = 0; i < zig; i++) {
    const a = (i / zig) * Math.PI * 2;
    const [w, d] = coatAt(-0.15);
    parts.push(
      fixed(new THREE.OctahedronGeometry(0.021, 0), i % 2 ? CREAM : MUSTARD, CLOTH)
        .scale(0.75, 1.25, 0.22)
        .rotateY(a)
        .translate(Math.sin(a) * w * 1.012, -0.15, Math.cos(a) * d * 1.012),
    );
  }
  for (const y of [-0.05, 0.09, 0.23]) {
    const [, d] = coatAt(y);
    parts.push(
      fixed(new THREE.SphereGeometry(0.024, 12, 8), MUSTARD, CLOTH)
        .scale(1, 1, 0.45)
        .translate(0, y, -d - 0.006),
    );
  }
  for (const sx of [-1, 1]) {
    const a = sx * 0.72;
    const [w, d] = coatAt(0.0);
    parts.push(
      tint(prep(new THREE.SphereGeometry(1, 14, 10)), (_x, y) => (y > 0.35 ? 1.12 : 0.8))
        .scale(0.058, 0.062, 0.016)
        .rotateY(-a)
        .translate(Math.sin(a) * w * 1.0, 0.0, -Math.cos(a) * d * 1.0),
    );
  }
  const pack = prep(new THREE.SphereGeometry(1, 16, 12), WHITE, ACC, FEAT.BACKPACK)
    .scale(0.15, 0.18, 0.1)
    .translate(0, 0.26, 0.2);
  parts.push(pack);
  return rough(merge(...parts), 0.95);
}

function scarf(): THREE.BufferGeometry {
  const rib = (x: number, y: number) => 0.8 + 0.2 * Math.abs(Math.cos(Math.atan2(y, x) * 11));
  const wrap = (r: number, t: number, y: number, tilt: number) =>
    tint(prep(new THREE.TorusGeometry(r, t, 10, 30)), rib)
      .rotateX(Math.PI / 2 + tilt)
      .scale(1.08, 1.12, 1)
      .translate(0, y, -0.004);
  const parts = [wrap(0.118, 0.052, 0.5, 0.06), wrap(0.1, 0.045, 0.565, -0.08)];
  for (const [ox, n, z] of [
    [0.075, 6, -0.19],
    [0.012, 4, -0.185],
  ])
    for (let i = 0; i < n; i++)
      parts.push(
        tint(prep(new THREE.SphereGeometry(1, 12, 8), i % 2 ? CREAM : WHITE, 0, 0, SWAY, 0.5), (_x, y) => 0.84 + 0.16 * Math.cos(y * 12))
          .scale(0.044, 0.04, 0.02)
          .translate(ox + i * 0.004, 0.45 - i * 0.052, z - i * 0.003),
      );
  return rough(merge(...parts), 1);
}

const HX = 0.168,
  HY = 0.16,
  HZ = 0.158,
  HC = 0.165;

function faceZ(x: number, y: number): number {
  const k = 1 - (x / HX) ** 2 - ((y - HC) / HY) ** 2;
  return -HZ * Math.sqrt(Math.max(0, k));
}

function head(): THREE.BufferGeometry {
  const skull = tint(
    prep(new THREE.SphereGeometry(1, 48, 36))
      .scale(HX, HY, HZ)
      .translate(0, HC, 0),
    (x, y, z) => {
      if (z > 0) return 1;
      const r = Math.hypot(Math.abs(x) - 0.092, (y - 0.122) * 1.15);
      const k = Math.max(0, 1 - r / 0.052) ** 0.6;
      const n = Math.max(0, 1 - Math.hypot(x, y - 0.142) / 0.03);
      const b = Math.max(k * 0.95, n * 0.5);
      return [1 + 0.04 * b, 1 - 0.46 * b, 1 - 0.42 * b];
    },
  );
  const parts = [skull];
  parts.push(
    prep(new THREE.SphereGeometry(1, 14, 10), 0xff9d8c)
      .scale(0.024, 0.021, 0.022)
      .translate(0, 0.142, faceZ(0, 0.142) - 0.01),
  );
  for (const sx of [-1, 1]) {
    const x = sx * 0.058,
      y = 0.172;
    parts.push(
      fixed(new THREE.SphereGeometry(1, 14, 10), INK)
        .scale(0.0135, 0.0205, 0.008)
        .rotateY(-sx * 0.34)
        .translate(x, y, faceZ(x, y) - 0.001),
      fixed(new THREE.SphereGeometry(0.0052, 8, 6), 0xffffff).translate(x - 0.004, y + 0.0085, faceZ(x, y) - 0.0085),
      prep(new THREE.CapsuleGeometry(0.0055, 0.026, 4, 8), WHITE, ACC)
        .rotateZ(Math.PI / 2 - sx * 0.22)
        .rotateY(-sx * 0.3)
        .translate(x * 1.04, 0.213, faceZ(x, 0.213) - 0.002),
      prep(new THREE.SphereGeometry(1, 10, 8), 0xf6c8ba)
        .scale(0.018, 0.034, 0.026)
        .translate(sx * HX, 0.14, 0.01),
      prep(new THREE.SphereGeometry(1, 14, 10), WHITE, ACC, FEAT.HAIR)
        .scale(0.038, 0.062, 0.05)
        .rotateZ(sx * 0.12)
        .translate(sx * 0.152, 0.175, -0.018),
    );
    for (let i = 0; i < 5; i++)
      parts.push(
        prep(new THREE.SphereGeometry(0.036 - i * 0.003, 10, 8), WHITE, ACC, FEAT.BRAIDS, SWAY, 0.12).translate(sx * 0.15, 0.1 - i * 0.05, 0.0 - i * 0.012),
      );
  }
  for (const [x, w, r] of [
    [-0.066, 0.052, 0.35],
    [-0.012, 0.058, 0.12],
    [0.054, 0.054, -0.3],
  ])
    parts.push(
      prep(new THREE.SphereGeometry(1, 12, 8), WHITE, ACC, FEAT.HAIR)
        .scale(w, 0.026, 0.02)
        .rotateZ(r)
        .translate(x, 0.248, faceZ(x, 0.248) - 0.004),
    );
  parts.push(
    prep(new THREE.SphereGeometry(1, 24, 14), WHITE, ACC, FEAT.HAIR)
      .scale(0.174, 0.155, 0.155)
      .translate(0, 0.185, 0.022),
    prep(new THREE.SphereGeometry(1, 12, 10), WHITE, ACC, FEAT.PONYTAIL, SWAY, 0.2)
      .scale(0.05, 0.12, 0.05)
      .translate(0, 0.1, 0.19),
    fixed(new THREE.TorusGeometry(0.036, 0.0052, 6, 18, Math.PI * 0.72), 0x8c3340, FEAT.SMILE)
      .rotateZ(Math.PI * 1.14)
      .scale(1, 0.72, 1)
      .translate(0, 0.121, faceZ(0, 0.1) - 0.002),
    fixed(new THREE.SphereGeometry(1, 12, 8), 0x7a2a36, FEAT.MOUTH_O)
      .scale(0.017, 0.022, 0.008)
      .translate(0, 0.088, faceZ(0, 0.088)),
    fixed(new THREE.CapsuleGeometry(0.0045, 0.03, 3, 6), 0x8c3340, FEAT.FLAT)
      .rotateZ(Math.PI / 2)
      .translate(0, 0.094, faceZ(0, 0.094) - 0.002),
  );
  for (const [x, y, r] of [
    [0, 0.055, 0.066],
    [-0.066, 0.075, 0.052],
    [0.066, 0.075, 0.052],
    [-0.115, 0.115, 0.042],
    [0.115, 0.115, 0.042],
    [-0.036, 0.0, 0.054],
    [0.036, 0.0, 0.054],
    [0, -0.045, 0.045],
  ])
    parts.push(prep(new THREE.SphereGeometry(r, 12, 9), WHITE, ACC, FEAT.BEARD).translate(x, y, Math.min(-0.05, faceZ(x, Math.max(0.05, y)) * 0.9)));
  for (const sx of [-1, 1])
    parts.push(
      prep(new THREE.SphereGeometry(1, 12, 8), WHITE, ACC, FEAT.MUSTACHE)
        .scale(0.044, 0.018, 0.018)
        .rotateZ(-sx * 0.3)
        .translate(sx * 0.034, 0.112, faceZ(0.034, 0.112) - 0.012),
    );
  parts.push(prep(new THREE.CylinderGeometry(0.06, 0.07, 0.12, 12)).translate(0, 0.0, 0.0));
  return rough(merge(...parts), 0.9);
}

function pompom(r: number, y: number, z: number, src: number): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(r, 3);
  const p = g.getAttribute("position");
  for (let i = 0; i < p.count; i++) {
    const k = 1 + 0.1 * Math.sin(p.getX(i) * 150) * Math.sin(p.getY(i) * 140) + 0.06 * Math.sin(p.getZ(i) * 170);
    p.setXYZ(i, p.getX(i) * k, p.getY(i) * k, p.getZ(i) * k);
  }
  return prep(g, WHITE, src, 0, WOBBLE, y).translate(0, y, z);
}

function hatShell(rings: [y: number, r: number, cz: number][], knit: number): THREE.BufferGeometry {
  return tint(
    prep(
      loft(
        rings.map(([y, r, cz]) => ({ y, w: r * 1.03, d: r, cz })),
        44,
        null,
        0.004,
      ),
    ),
    (x, y, z) => (knit ? 0.8 + 0.2 * Math.abs(Math.cos(Math.atan2(x, z) * knit)) * (0.8 + 0.2 * Math.cos(y * 170)) : 1),
  );
}

function beanie(): THREE.BufferGeometry {
  const dome = hatShell(
    [
      [0.215, 0.178, 0.012],
      [0.26, 0.176, 0.014],
      [0.31, 0.158, 0.02],
      [0.36, 0.128, 0.03],
      [0.405, 0.092, 0.044],
      [0.44, 0.058, 0.058],
      [0.46, 0.028, 0.066],
    ],
    11,
  );
  const cuff = tint(
    fixed(new THREE.TorusGeometry(0.176, 0.036, 10, 44).rotateX(Math.PI / 2), CREAM),
    (x, _y, z) => 0.84 + 0.16 * Math.abs(Math.cos(Math.atan2(x, z) * 16)),
  )
    .scale(1.02, 1.25, 1)
    .translate(0, 0.236, 0.01);
  const dots: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    dots.push(
      fixed(new THREE.OctahedronGeometry(0.018, 0), i % 2 ? CREAM : MUSTARD)
        .scale(0.8, 1.35, 0.35)
        .rotateX(0.35)
        .rotateY(a)
        .translate(Math.sin(a) * 0.17, 0.306, 0.02 + Math.cos(a) * 0.165),
    );
  }
  return rough(merge(dome, cuff, ...dots, pompom(0.062, 0.488, 0.078, ACC)).rotateX(0.05), 1);
}

function helmet(): THREE.BufferGeometry {
  const dome = hatShell(
    [
      [0.185, 0.18, 0.012],
      [0.24, 0.186, 0.012],
      [0.29, 0.172, 0.014],
      [0.33, 0.144, 0.016],
      [0.36, 0.1, 0.018],
      [0.376, 0.05, 0.018],
    ],
    0,
  );
  const strap = fixed(new THREE.TorusGeometry(0.184, 0.016, 8, 36).rotateX(Math.PI / 2), INK)
    .scale(1.03, 1.4, 1)
    .translate(0, 0.265, 0.012);
  const frame = fixed(new THREE.SphereGeometry(1, 18, 12), CREAM)
    .scale(0.115, 0.05, 0.03)
    .rotateX(-0.25)
    .translate(0, 0.27, -0.168);
  const lens = rough(
    fixed(new THREE.SphereGeometry(1, 18, 12), 0xf2a13c)
      .scale(0.1, 0.038, 0.026)
      .rotateX(-0.25)
      .translate(0, 0.27, -0.18),
    0.4,
    true,
  );
  return rough(merge(dome, strap, frame, lens), 0.6);
}

function furHat(): THREE.BufferGeometry {
  const dome = hatShell(
    [
      [0.22, 0.178, 0.01],
      [0.3, 0.172, 0.012],
      [0.35, 0.14, 0.014],
      [0.375, 0.07, 0.014],
    ],
    0,
  );
  const brim = prep(furRing(0.186, 0.182, 0.05, 11), 0xd9c6a8).translate(0, 0.25, 0.008);
  const flaps = [-1, 1].map((sx) =>
    prep(new THREE.SphereGeometry(1, 12, 10), 0xd9c6a8)
      .scale(0.04, 0.1, 0.075)
      .translate(sx * 0.178, 0.14, 0.02),
  );
  return rough(merge(dome, brim, ...flaps), 1);
}

function tube(rows: [y: number, r: number][], seg = 18): THREE.BufferGeometry {
  return loft(
    rows.map(([y, r]) => ({ y, w: r, d: r })),
    seg,
    0.01,
    0.01,
  );
}

function upperArm(): THREE.BufferGeometry {
  return rough(
    prep(
      tube([
        [-UARM - 0.05, 0.045],
        [-UARM - 0.02, 0.072],
        [-UARM * 0.6, 0.075],
        [-0.05, 0.076],
        [0.02, 0.07],
        [0.06, 0.045],
      ]),
    ),
    0.95,
  );
}

function foreArm(): THREE.BufferGeometry {
  const sleeve = prep(
    tube([
      [-FARM + 0.02, 0.086],
      [-FARM * 0.5, 0.079],
      [0, 0.073],
      [0.04, 0.045],
    ]),
  );
  return rough(merge(sleeve, fixed(furRing(0.083, 0.083, 0.024, 7), CREAM, CLOTH).translate(0, -FARM + 0.02, 0)), 0.95);
}

function mitten(): THREE.BufferGeometry {
  const hand = prep(new THREE.SphereGeometry(1, 18, 14))
    .scale(0.056, 0.082, 0.07)
    .translate(0, -FARM - 0.06, -0.004);
  const thumb = prep(new THREE.SphereGeometry(1, 12, 10))
    .scale(0.026, 0.045, 0.027)
    .rotateX(-0.7)
    .translate(0, -FARM - 0.03, -0.068);
  const mark = fixed(new THREE.OctahedronGeometry(0.02, 0), CREAM);
  const marks = [-1, 1].map((sx) =>
    mark
      .clone()
      .scale(0.4, 1.3, 1)
      .translate(sx * 0.053, -FARM - 0.062, 0),
  );
  return rough(merge(hand, thumb, ...marks), 1);
}

function thigh(): THREE.BufferGeometry {
  return rough(
    prep(
      tube([
        [-THIGH - 0.05, 0.05],
        [-THIGH, 0.088],
        [-THIGH * 0.5, 0.098],
        [0, 0.104],
        [0.06, 0.06],
      ]),
    ),
    0.95,
  );
}

function shin(): THREE.BufferGeometry {
  return rough(
    prep(
      tube([
        [-SHIN - 0.01, 0.082],
        [-SHIN * 0.5, 0.086],
        [0, 0.088],
        [0.05, 0.05],
      ]),
    ),
    0.95,
  );
}

function boot(): THREE.BufferGeometry {
  const shaft = prep(
    tube([
      [-0.06, 0.082],
      [0.02, 0.088],
      [0.085, 0.09],
    ]),
  ).translate(0, 0, 0.01);
  const foot = prep(new THREE.SphereGeometry(1, 20, 14))
    .scale(0.09, 0.072, 0.158)
    .translate(0, -0.045, -0.055);
  const p = foot.getAttribute("position");
  for (let i = 0; i < p.count; i++) p.setY(i, Math.max(-0.085, p.getY(i)));
  const sole = fixed(new THREE.CylinderGeometry(1, 1, 0.026, 26), 0x6b4a3c, CLOTH)
    .scale(0.092, 1, 0.16)
    .translate(0, -0.094, -0.055);
  const cuff = fixed(furRing(0.094, 0.094, 0.028, 8), CREAM, CLOTH).translate(0, 0.085, 0.01);
  return rough(merge(shaft, foot, sole, cuff), 0.9);
}

function pelvis(): THREE.BufferGeometry {
  return rough(prep(new THREE.SphereGeometry(1, 16, 10)).scale(0.17, 0.1, 0.15), 0.95);
}

function lowBody(): THREE.BufferGeometry {
  const c = prep(
    loft(
      COAT.filter((_, i) => i % 2 === 0).map(([y, w, d]) => ({ y, w, d })),
      10,
      0.01,
      0,
    ),
  );
  const arms = [-1, 1].map((sx) =>
    prep(new THREE.CapsuleGeometry(0.076, 0.3, 2, 7))
      .rotateZ(sx * 0.16)
      .translate(sx * 0.225, 0.24, 0),
  );
  const hem = fixed(new THREE.TorusGeometry(0.27, 0.03, 5, 12).rotateX(Math.PI / 2), CREAM).translate(0, -0.25, 0);
  return merge(c, hem, ...arms);
}

function lowHead(): THREE.BufferGeometry {
  return merge(
    prep(new THREE.SphereGeometry(1, 12, 9))
      .scale(HX, HY, HZ)
      .translate(0, HC, 0),
    prep(new THREE.ConeGeometry(0.17, 0.25, 12), WHITE, ACC).translate(0, 0.36, 0.02),
    fixed(new THREE.TorusGeometry(0.17, 0.034, 5, 12).rotateX(Math.PI / 2), CREAM).translate(0, 0.24, 0),
    fixed(new THREE.SphereGeometry(0.058, 8, 6), CREAM).translate(0, 0.49, 0.03),
    ...[-1, 1].map((sx) => fixed(new THREE.SphereGeometry(0.018, 6, 5), INK).translate(sx * 0.058, 0.172, faceZ(0.058, 0.172))),
  );
}

function lowLeg(): THREE.BufferGeometry {
  return merge(
    prep(new THREE.CapsuleGeometry(0.09, 0.42, 2, 7)).translate(0, -0.3, 0),
    prep(new THREE.SphereGeometry(1, 8, 6), 0x707070)
      .scale(0.09, 0.07, 0.15)
      .translate(0, -0.59, -0.05),
  );
}

function lowFull(): THREE.BufferGeometry {
  return merge(
    prep(new THREE.CylinderGeometry(0.15, 0.29, 0.8, 9)).translate(0, 0.85, 0),
    prep(new THREE.CylinderGeometry(0.16, 0.13, 0.46, 7), 0x505050).translate(0, 0.23, 0),
    prep(new THREE.SphereGeometry(0.17, 8, 6), 0xffe0c8).translate(0, 1.38, 0),
    prep(new THREE.ConeGeometry(0.18, 0.28, 8), 0xd8d8d8).translate(0, 1.58, 0),
  );
}

export function storybookGeos(geos: THREE.BufferGeometry[]): void {
  const BODY = 0.86,
    HEAD = 1.2;
  const skis = geos[PART.Ski];
  skis.scale(1.45, 1.3, 0.88).translate(0, 0.034, 0);
  geos[PART.Pelvis] = pelvis();
  geos[PART.Torso] = coat().scale(1.06, BODY, 1.06);
  geos[PART.Scarf] = scarf().scale(1.08, 0.92, 1.08).translate(0, -0.03, 0);
  geos[PART.Head] = head().scale(HEAD, HEAD, HEAD);
  geos[PART.Beanie] = beanie().scale(HEAD, HEAD, HEAD);
  geos[PART.Helmet] = helmet().scale(HEAD, HEAD, HEAD);
  geos[PART.Fur] = furHat().scale(HEAD, HEAD, HEAD);
  geos[PART.UArm] = upperArm();
  geos[PART.FArm] = foreArm();
  geos[PART.Glove] = mitten();
  geos[PART.Thigh] = thigh();
  geos[PART.Shin] = shin();
  geos[PART.Boot] = boot();
  geos[PART.LowBody] = lowBody().scale(1.06, BODY, 1.06);
  geos[PART.LowHead] = lowHead().scale(HEAD, HEAD, HEAD);
  geos[PART.LowLeg] = lowLeg();
  geos[PART.LowFull] = lowFull();
}
