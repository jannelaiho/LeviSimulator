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
const SWAY = 2;
const PART = { Pelvis: 0, Torso: 1, Scarf: 2, Head: 3, Beanie: 4, UArm: 7, FArm: 8, Glove: 9, Thigh: 10, Shin: 11, Boot: 12, Ski: 13 };
const CREAM = 0xfaf4e6,
  INK = 0x0c1424,
  AMBER = 0xf2a81e;

/** Faceted, wide-shouldered poster figure on the game's own skeleton (same joints, so every animation still plays). */
export function printParts({ prep, merge, loft }: Kit): [number, THREE.BufferGeometry][] {
  const facet = (g: THREE.BufferGeometry) => {
    const f = g.toNonIndexed();
    f.computeVertexNormals();
    return f;
  };
  const block = (rings: Ring[], seg = 8, c: THREE.ColorRepresentation = 0xffffff, src = INST) => prep(facet(loft(rings, seg)), c, src);
  const ring = (y: number, w: number, d: number, p = 2.6, cz = 0): Ring => ({ y, w, d, p, cz });
  const box = (w: number, h: number, d: number, c: THREE.ColorRepresentation = 0xffffff, src = INST) => prep(facet(new THREE.BoxGeometry(w, h, d)), c, src);

  const zigzag = (y: number, h: number, amp: number, grow: number, at: (y: number) => [number, number]) => {
    const n = 28;
    const pos: number[] = [];
    const v = (j: number, top: boolean) => {
      const a = (j / n) * Math.PI * 2;
      const yy = y + (top ? h : 0) + (j % 2 ? amp : 0);
      const [w, d] = at(yy);
      const c = Math.cos(a),
        s = Math.sin(a);
      const e = 2 / 2.6;
      return [Math.sign(c) * Math.abs(c) ** e * (w + grow), yy, Math.sign(s) * Math.abs(s) ** e * (d + grow)];
    };
    for (let j = 0; j < n; j++) pos.push(...v(j, false), ...v(j, true), ...v(j + 1, false), ...v(j + 1, false), ...v(j, true), ...v(j + 1, true));
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    return prep(g, CREAM, FIXED);
  };

  const chest: Ring[] = [
    ring(-0.21, 0.19, 0.155),
    ring(-0.1, 0.165, 0.135),
    ring(0.02, 0.15, 0.12),
    ring(0.2, 0.175, 0.13),
    ring(0.38, 0.215, 0.142),
    ring(0.49, 0.235, 0.135),
    ring(0.55, 0.17, 0.12),
    ring(0.6, 0.075, 0.075),
  ];
  const chestAt = (y: number): [number, number] => {
    for (let i = 0; i < chest.length - 1; i++) {
      const a = chest[i],
        b = chest[i + 1];
      if (y <= b.y) {
        const t = Math.max(0, (y - a.y) / (b.y - a.y));
        return [a.w + (b.w - a.w) * t, a.d + (b.d - a.d) * t];
      }
    }
    return [0.07, 0.07];
  };
  const torso = merge(
    block(chest, 12),
    zigzag(0.29, 0.045, 0.05, 0.012, chestAt),
    zigzag(0.2, 0.022, 0.05, 0.012, chestAt),
    prep(facet(loft([ring(-0.225, 0.198, 0.162), ring(-0.165, 0.187, 0.152)], 12)), CREAM, FIXED),
  );

  const tail: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 7; i++)
    tail.push(
      prep(facet(new THREE.BoxGeometry(0.1 + i * 0.006, 0.02, 0.125)), i === 6 || i === 4 ? CREAM : 0xffffff, i === 6 || i === 4 ? FIXED : INST, 0, SWAY, 0.57)
        .rotateX(0.55 + 0.32 * Math.sin(i * 1.3))
        .translate(0.06 + i * 0.016, 0.56 - i * 0.052 + 0.025 * Math.sin(i * 1.5), 0.13 + i * 0.1),
    );
  const scarf = merge(block([ring(0.525, 0.1, 0.1, 2), ring(0.56, 0.125, 0.125, 2), ring(0.62, 0.112, 0.112, 2), ring(0.645, 0.085, 0.085, 2)], 9), ...tail);

  const lens = facet(new THREE.CylinderGeometry(0.107, 0.104, 0.066, 10, 1, true, Math.PI * 0.54, Math.PI * 0.92)).translate(0, 0.138, 0.0);
  const frame = facet(new THREE.CylinderGeometry(0.0995, 0.098, 0.088, 12, 1, true)).translate(0, 0.138, 0.0);
  const nose = facet(new THREE.ConeGeometry(0.03, 0.1, 4))
    .rotateX(0.45)
    .translate(0, 0.1, -0.1);
  const head = merge(
    block(
      [
        ring(-0.03, 0.05, 0.05),
        ring(0.03, 0.055, 0.062, 2.4, -0.02),
        ring(0.07, 0.074, 0.084, 2.4, -0.008),
        ring(0.15, 0.088, 0.093, 2.4),
        ring(0.22, 0.082, 0.088, 2.4),
      ],
      9,
    ),
    prep(nose),
    prep(frame, INK, FIXED),
    prep(lens, AMBER, FIXED),
    prep(facet(new THREE.BoxGeometry(0.012, 0.05, 0.01)), CREAM, FIXED)
      .rotateZ(-0.45)
      .rotateY(-0.35)
      .translate(0.035, 0.138, -0.1),
    prep(facet(new THREE.BoxGeometry(0.006, 0.05, 0.01)), CREAM, FIXED)
      .rotateZ(-0.45)
      .rotateY(-0.42)
      .translate(0.052, 0.138, -0.094),
    prep(facet(new THREE.BoxGeometry(0.05, 0.009, 0.012)), INK, FIXED)
      .rotateZ(0.12)
      .translate(0.006, 0.052, -0.09),
    prep(facet(loft([ring(0.06, 0.06, 0.04, 2.4, 0.055), ring(0.17, 0.093, 0.06, 2.4, 0.045)], 8)), 0xffffff, ACC),
  );
  const beanie = merge(
    block([ring(0.19, 0.1, 0.105, 2), ring(0.26, 0.102, 0.108, 2), ring(0.32, 0.08, 0.088, 2, 0.012), ring(0.365, 0.04, 0.045, 2, 0.025)], 10),
    block([ring(0.18, 0.112, 0.117, 2), ring(0.23, 0.114, 0.119, 2)], 10, CREAM, FIXED),
    prep(facet(new THREE.IcosahedronGeometry(0.05, 1)), CREAM, FIXED).translate(0, 0.4, 0.03),
  );

  const limb = (len: number, r: [number, number][], seg = 7) => loft(r.map(([t, q]) => ring(-len * t, q, q, 2.3)).reverse(), seg);
  const uarm = prep(
    facet(
      limb(0.29, [
        [-0.16, 0.05],
        [0, 0.088],
        [0.5, 0.08],
        [1.06, 0.068],
      ]),
    ),
  );
  const farm = merge(
    prep(
      facet(
        limb(0.27, [
          [-0.08, 0.062],
          [0.1, 0.074],
          [0.9, 0.056],
        ]),
      ),
    ),
    block([ring(-0.27, 0.066, 0.066, 2), ring(-0.225, 0.068, 0.068, 2)], 8, CREAM, FIXED),
  );
  const glove = merge(
    block([ring(-0.42, 0.028, 0.045), ring(-0.38, 0.044, 0.068), ring(-0.31, 0.046, 0.066), ring(-0.27, 0.036, 0.042), ring(-0.235, 0.062, 0.066)], 7),
    box(0.03, 0.075, 0.034).rotateX(-0.6).translate(0, -0.31, -0.07),
  );
  const pelvis = block([ring(-0.12, 0.13, 0.115), ring(-0.02, 0.165, 0.128), ring(0.05, 0.12, 0.1)], 10);
  const thigh = prep(
    facet(
      limb(
        0.42,
        [
          [-0.1, 0.08],
          [0.05, 0.108],
          [0.6, 0.128],
          [0.92, 0.135],
          [1.08, 0.1],
        ],
        8,
      ),
    ),
  );
  const shin = merge(
    prep(
      facet(
        limb(
          0.42,
          [
            [-0.14, 0.1],
            [0.04, 0.132],
            [0.2, 0.118],
            [0.29, 0.066],
          ],
          8,
        ),
      ),
    ),
    prep(
      facet(
        limb(0.42, [
          [0.26, 0.063],
          [0.5, 0.066],
          [0.95, 0.05],
        ]),
      ),
      CREAM,
      FIXED,
    ),
    prep(
      facet(
        limb(0.42, [
          [0.37, 0.071],
          [0.45, 0.072],
        ]),
      ),
      0xd8301c,
      FIXED,
    ),
    prep(
      facet(
        limb(0.42, [
          [0.53, 0.07],
          [0.61, 0.068],
        ]),
      ),
      0xd8301c,
      FIXED,
    ),
  );
  const boot = merge(
    block([ring(-0.05, 0.062, 0.068), ring(0.02, 0.064, 0.07), ring(0.05, 0.07, 0.076)], 8),
    prep(
      facet(
        loft(
          [ring(-0.07, 0.055, 0.045, 3, -0.062), ring(0.06, 0.06, 0.05, 3, -0.062), ring(0.17, 0.056, 0.034, 3, -0.076), ring(0.22, 0.035, 0.026, 3, -0.082)],
          8,
        ).rotateX(-Math.PI / 2),
      ),
    ),
    box(0.125, 0.024, 0.31, CREAM, FIXED).translate(0, -0.098, -0.07),
  );
  const ski = merge(
    box(0.1, 0.024, 1.75).translate(0, -0.12, -0.05),
    box(0.092, 0.022, 0.2).rotateX(0.35).translate(0, -0.087, -1.0),
    box(0.07, 0.02, 0.16).rotateX(0.95).translate(0, 0.0, -1.13),
    box(0.103, 0.027, 0.09, CREAM, FIXED).translate(0, -0.12, -0.62),
    box(0.103, 0.027, 0.045, CREAM, FIXED).translate(0, -0.12, -0.5),
    box(0.103, 0.027, 0.09, CREAM, FIXED).translate(0, -0.12, 0.6),
    box(0.08, 0.03, 0.32, INK, FIXED).translate(0, -0.1, -0.05),
  );
  return [
    [PART.Pelvis, pelvis],
    [PART.Torso, torso],
    [PART.Scarf, scarf],
    [PART.Head, head.scale(1.16, 1.12, 1.16)],
    [PART.Beanie, beanie.scale(1.16, 1.12, 1.16)],
    [PART.UArm, uarm],
    [PART.FArm, farm],
    [PART.Glove, glove],
    [PART.Thigh, thigh],
    [PART.Shin, shin],
    [PART.Boot, boot],
    [PART.Ski, ski],
  ];
}
