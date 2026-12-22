import * as THREE from "three";
import type { Ring } from "../../npc/rig";

interface Kit {
  prep: (g: THREE.BufferGeometry, c?: THREE.ColorRepresentation, src?: number, feat?: number, anim?: number, pivot?: number) => THREE.BufferGeometry;
  merge: (...gs: THREE.BufferGeometry[]) => THREE.BufferGeometry;
  loft: (rings: Ring[], seg: number, bot?: number | null, top?: number | null) => THREE.BufferGeometry;
}
const INST = 0,
  FIXED = 1,
  ACC = 2;
const PART = { Pelvis: 0, Torso: 1, Scarf: 2, Head: 3, Beanie: 4, Helmet: 5, UArm: 7, FArm: 8, Glove: 9, Thigh: 10, Shin: 11, Boot: 12, Ski: 13 };
const BLACK = 0x0a0c0b,
  WHITE = 0xf4f4f4,
  GREY = 0x8f9290,
  BIB = 0x10d0ff,
  WAX = 0xd8f53a;
/** The player's own bib, braid and goggles; a local-only bit that no villager carries. */
const RACER = 1 << 25;
const COAT = 1 << 10;

/** Long bones, skier's thighs, square shoulders. Villagers wear the same frame under a coat. */
export function printParts({ prep, merge, loft }: Kit): [number, THREE.BufferGeometry][] {
  const ring = (y: number, w: number, d: number, p = 2.4, cz = 0): Ring => ({ y, w, d, p, cz });
  const mass = (rings: Ring[], seg = 16, c: THREE.ColorRepresentation = 0xffffff, src = INST, feat = 0) => prep(loft(rings, seg), c, src, feat);
  const box = (w: number, h: number, d: number, c: THREE.ColorRepresentation = 0xffffff, src = INST, feat = 0) =>
    prep(new THREE.BoxGeometry(w, h, d), c, src, feat);
  const ball = (r: [number, number, number], at: [number, number, number], c: THREE.ColorRepresentation = 0xffffff, src = INST, feat = 0) =>
    prep(new THREE.SphereGeometry(1, 10, 7), c, src, feat)
      .scale(...r)
      .translate(...at);

  const trunk: Ring[] = [
    ring(0.03, 0.15, 0.1, 2.4),
    ring(0.07, 0.166, 0.122, 2.4),
    ring(0.15, 0.164, 0.12, 2.3),
    ring(0.28, 0.184, 0.124, 2.5, -0.008),
    ring(0.4, 0.206, 0.124, 2.7, -0.004),
    ring(0.49, 0.205, 0.105, 2.7, 0.006),
    ring(0.55, 0.13, 0.08, 2.3, 0.01),
    ring(0.6, 0.07, 0.066, 2, 0.008),
  ];
  const at = (y: number): Ring => {
    for (let i = 0; i < trunk.length - 1; i++) {
      const [a, b] = [trunk[i], trunk[i + 1]];
      if (y <= b.y) {
        const t = (y - a.y) / (b.y - a.y);
        const m = (p: number, q: number) => p + (q - p) * t;
        return ring(y, m(a.w, b.w), m(a.d, b.d), 2.5, m(a.cz ?? 0, b.cz ?? 0));
      }
    }
    return trunk[trunk.length - 1];
  };
  const bibY = [0.05, 0.14, 0.24, 0.34, 0.43, 0.49, 0.53];
  const bib = mass(
    bibY.map((y) => {
      const r = at(y);
      return { ...r, w: Math.min(r.w + 0.012, 0.19 - Math.max(0, y - 0.43) * 0.3), d: r.d + 0.016 };
    }),
    22,
    BIB,
    FIXED,
    RACER,
  );
  const stroke = (a: [number, number], b: [number, number], w: number, side: -1 | 1) => {
    const pos: number[] = [];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const [nx, ny] = [(-(b[1] - a[1]) / len) * w, ((b[0] - a[0]) / len) * w];
    const p = (t: number, s: number) => {
      const x = a[0] + (b[0] - a[0]) * t + nx * s,
        y = a[1] + (b[1] - a[1]) * t + ny * s;
      const r = at(y);
      const k = Math.min(0.98, Math.abs(x) / (r.w + 0.012));
      return [x * -side, y, (r.cz ?? 0) + side * ((r.d + 0.022) * (1 - k ** 2.5) ** 0.4)];
    };
    for (let i = 0; i < 5; i++) {
      const q = [p(i / 5, -1), p(i / 5, 1), p((i + 1) / 5, -1), p((i + 1) / 5, 1)];
      for (const f of [0, 1, 2, 1, 3, 2, 0, 2, 1, 1, 2, 3]) pos.push(...q[f]);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    return prep(g, BLACK, FIXED, RACER);
  };
  const seventeen = (side: -1 | 1) => [
    stroke([0.066, 0.14], [0.066, 0.38], 0.021, side),
    stroke([0.066, 0.36], [0.1, 0.32], 0.016, side),
    stroke([0.02, 0.362], [-0.108, 0.362], 0.019, side),
    stroke([-0.096, 0.36], [-0.03, 0.14], 0.021, side),
  ];
  const braid: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 9; i++) {
    const t = i / 8,
      y = 0.57 - i * 0.056,
      x = 0.085 + Math.sin(t * Math.PI) * 0.035 + (i % 2 ? 0.01 : -0.01),
      q = at(y),
      k = Math.min(0.95, x / (q.w + 0.012));
    braid.push(ball([0.044 - t * 0.014, 0.04, 0.036 - t * 0.01], [x, y, (q.cz ?? 0) - (q.d + 0.02) * (1 - k ** 2.5) ** 0.4 - 0.012], GREY, FIXED, RACER));
  }
  braid.push(prep(new THREE.CylinderGeometry(0.027, 0.027, 0.03, 8), BLACK, FIXED, RACER).translate(0.082, 0.096, -0.148));
  braid.push(prep(new THREE.ConeGeometry(0.034, 0.1, 7), GREY, FIXED, RACER).translate(0.082, 0.04, -0.146));
  const coat = mass(
    [
      ring(-0.3, 0.232, 0.19, 2.5),
      ring(-0.26, 0.24, 0.198, 2.5),
      ring(0, 0.212, 0.172, 2.5),
      ring(0.3, 0.226, 0.168, 2.6),
      ring(0.46, 0.226, 0.142, 2.6),
      ring(0.55, 0.14, 0.11, 2.3),
    ],
    18,
    0xffffff,
    INST,
    COAT,
  );
  const torso = merge(mass(trunk, 20), bib, ...seventeen(-1), ...seventeen(1), ...braid, coat);

  const collar = mass([ring(0.52, 0.1, 0.092, 2.2), ring(0.6, 0.075, 0.075, 2.1), ring(0.665, 0.068, 0.07, 2, -0.004), ring(0.665, 0.05, 0.05, 2)], 14);

  const facets = (points: THREE.Vector3[]) => {
    const g = new THREE.BufferGeometry().setFromPoints(points);
    g.computeVertexNormals();
    return g;
  };
  const line = (w: number, x: number, y: number, z: number, roll: number, yaw = 0, h = 0.007) =>
    box(w, h, 0.012, BLACK, FIXED).rotateZ(roll).rotateY(yaw).translate(x, y, z);
  const head = merge(
    mass(
      [
        ring(-0.05, 0.045, 0.05, 2, 0.01),
        ring(-0.022, 0.05, 0.052, 2.4, -0.05),
        ring(0.01, 0.068, 0.082, 2.5, -0.026),
        ring(0.06, 0.082, 0.1, 2.4, -0.01),
        ring(0.105, 0.094, 0.106, 2.3, -0.002),
        ring(0.15, 0.088, 0.106, 2.4, 0),
        ring(0.21, 0.09, 0.108, 2.3, 0.004),
        ring(0.265, 0.06, 0.075, 2.1, 0.01),
      ],
      18,
    ),
    // a long nose with a break in it, from a gate in 1981
    prep(
      facets(
        [
          [0, 0.158, -0.098],
          [-0.021, 0.07, -0.092],
          [0.006, 0.118, -0.14],
          [0, 0.158, -0.098],
          [0.006, 0.118, -0.14],
          [0.021, 0.07, -0.092],
          [0.006, 0.118, -0.14],
          [-0.021, 0.07, -0.092],
          [-0.002, 0.074, -0.153],
          [0.006, 0.118, -0.14],
          [-0.002, 0.074, -0.153],
          [0.021, 0.07, -0.092],
          [-0.021, 0.07, -0.092],
          [0.021, 0.07, -0.092],
          [-0.002, 0.074, -0.153],
        ].map(([x, y, z]) => new THREE.Vector3(x, y, z)),
      ),
    ),
    line(0.046, -0.04, 0.14, -0.1, -0.16, 0.3, 0.013),
    line(0.046, 0.04, 0.14, -0.1, 0.16, -0.3, 0.013),
    line(0.026, -0.073, 0.135, -0.079, 0.35, 0.75),
    line(0.026, 0.073, 0.135, -0.079, -0.35, -0.75),
    line(0.042, 0.004, 0.026, -0.108, 0.1, 0, 0.008),
    line(0.075, -0.043, 0.171, -0.1, 0.16, 0.32, 0.006),
    line(0.022, 0.056, 0.045, -0.086, -1.1, -0.5, 0.006),
    prep(
      loft(
        [
          ring(-0.02, 0.078, 0.05, 2.2, 0.06),
          ring(0.05, 0.106, 0.078, 2.2, 0.035),
          ring(0.12, 0.116, 0.098, 2.3, 0.028),
          ring(0.2, 0.114, 0.113, 2.3, 0.017),
          ring(0.262, 0.084, 0.1, 2.2, 0.018),
          ring(0.292, 0.04, 0.055, 2, 0.02),
        ],
        16,
      ),
      0xffffff,
      ACC,
    ),
    ball([0.05, 0.05, 0.045], [0.016, 0.1, 0.135], 0xffffff, ACC, RACER),
    mass([ring(0.215, 0.11, 0.119, 2.3, 0.008), ring(0.25, 0.102, 0.111, 2.3, 0.01)], 18, BLACK, FIXED, RACER),
    mass(
      [ring(0.208, 0.082, 0.05, 2.8, -0.09), ring(0.222, 0.088, 0.054, 2.8, -0.09), ring(0.258, 0.086, 0.05, 2.8, -0.08), ring(0.274, 0.074, 0.04, 2.8, -0.07)],
      16,
      BLACK,
      FIXED,
      RACER,
    ),
    mass([ring(0.22, 0.07, 0.05, 2.8, -0.1), ring(0.24, 0.074, 0.05, 2.8, -0.096), ring(0.26, 0.066, 0.042, 2.8, -0.086)], 16, WHITE, FIXED, RACER),
  );
  const hood = merge(
    prep(new THREE.SphereGeometry(0.134, 14, 9, Math.PI * 1.72, Math.PI * 1.56, 0, Math.PI * 0.78))
      .scale(1, 1.14, 1.08)
      .translate(0, 0.125, 0.025),
  );
  const helmet = mass(
    [
      ring(0.1, 0.112, 0.09, 2.3, 0.04),
      ring(0.175, 0.122, 0.138, 2.3, 0),
      ring(0.25, 0.112, 0.128, 2.2, 0.006),
      ring(0.305, 0.072, 0.086, 2.1, 0.012),
      ring(0.322, 0.03, 0.04, 2, 0.014),
    ],
    18,
  );

  const limb = (len: number, r: [number, number, number?][], seg = 12, c: THREE.ColorRepresentation = 0xffffff, src = INST) =>
    prep(loft(r.map(([t, q, cz]) => ring(-len * t, q, q * 1.06, 2.1, cz ?? 0)).reverse(), seg), c, src);
  const uarm = limb(0.31, [
    [-0.16, 0.03],
    [-0.06, 0.062],
    [0.14, 0.07],
    [0.5, 0.06],
    [0.95, 0.046],
    [1.08, 0.03],
  ]);
  const farm = limb(0.29, [
    [-0.1, 0.03],
    [0, 0.047],
    [0.25, 0.054],
    [0.7, 0.042],
    [0.98, 0.036],
    [1.0, 0.02],
  ]);
  const glove = merge(
    mass([ring(-0.46, 0.014, 0.024), ring(-0.43, 0.022, 0.042), ring(-0.37, 0.026, 0.048), ring(-0.31, 0.024, 0.036), ring(-0.27, 0.026, 0.03)], 10),
    ball([0.012, 0.036, 0.014], [0, -0.345, -0.052]).rotateX(-0.08),
  );
  const pelvis = mass([ring(-0.13, 0.1, 0.1), ring(-0.07, 0.166, 0.138, 2.5, 0.01), ring(0.02, 0.17, 0.134, 2.5, 0.008), ring(0.1, 0.16, 0.12)], 16);
  const thigh = limb(
    0.46,
    [
      [-0.1, 0.07],
      [0, 0.104],
      [0.22, 0.116, -0.012],
      [0.5, 0.106, -0.016],
      [0.8, 0.078, -0.008],
      [1.0, 0.068],
      [1.1, 0.04],
    ],
    14,
  );
  const shin = limb(
    0.46,
    [
      [-0.1, 0.04],
      [0, 0.066],
      [0.2, 0.074, 0.014],
      [0.4, 0.07, 0.014],
      [0.6, 0.06],
      [0.95, 0.06],
    ],
    14,
  );
  const boot = merge(
    mass(
      [
        ring(-0.1, 0.07, 0.085),
        ring(0.02, 0.072, 0.088),
        ring(0.14, 0.078, 0.092, 2.6, -0.01),
        ring(0.235, 0.084, 0.092, 2.6, -0.022),
        ring(0.24, 0.06, 0.07, 2.4, -0.02),
      ],
      14,
    ),
    prep(
      loft(
        [ring(-0.1, 0.06, 0.05, 2.8, -0.055), ring(0.08, 0.066, 0.056, 2.8, -0.05), ring(0.2, 0.062, 0.042, 2.8, -0.064), ring(0.235, 0.05, 0.03, 2.6, -0.075)],
        12,
      ).rotateX(-Math.PI / 2),
    ),
    ...[0.17, 0.08, -0.01].map((y) => box(0.158, 0.02, 0.05, BLACK, FIXED).translate(0, y, -0.076)),
  );
  // downhill skis: far too long for anyone else
  const ski = merge(
    box(0.09, 0.028, 2.0).translate(0, -0.12, -0.1),
    box(0.085, 0.024, 0.24).rotateX(0.36).translate(0, -0.082, -1.2),
    box(0.092, 0.03, 0.5, WAX, FIXED).translate(0, -0.12, -0.72),
    box(0.09, 0.05, 0.36, BLACK, FIXED).translate(0, -0.1, -0.05),
  );
  return [
    [PART.Pelvis, pelvis],
    [PART.Torso, torso],
    [PART.Scarf, collar],
    [PART.Head, head],
    [PART.Beanie, hood],
    [PART.Helmet, helmet],
    [PART.UArm, uarm],
    [PART.FArm, farm],
    [PART.Glove, glove],
    [PART.Thigh, thigh],
    [PART.Shin, shin],
    [PART.Boot, boot],
    [PART.Ski, ski],
  ];
}
