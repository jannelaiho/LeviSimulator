import * as THREE from "three";
import { INKS } from "./inks";

type P2 = [number, number];
class Shapes {
  pos: number[] = [];
  col: number[] = [];
  /** A closed turned shape: radius and height from the bottom up, optionally leaning. */
  turn(line: P2[], seg: number, ink: string, x = 0, z = 0, lean: P2 = [0, 0]): this {
    const c = new THREE.Color(ink);
    const at = (i: number, j: number) => {
      const [r, y] = line[i]!,
        a = (j / seg) * Math.PI * 2;
      const up = y - line[0]![1];
      return [x + lean[0] * up + Math.cos(a) * r, y, z + lean[1] * up + Math.sin(a) * r];
    };
    for (let i = 0; i + 1 < line.length; i++)
      for (let j = 0; j < seg; j++)
        for (const [p, q] of [
          [i, j],
          [i + 1, j],
          [i, j + 1],
          [i, j + 1],
          [i + 1, j],
          [i + 1, j + 1],
        ] as const) {
          this.pos.push(...at(p, q));
          this.col.push(c.r, c.g, c.b);
        }
    return this;
  }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 3));
    g.computeVertexNormals();
    return g;
  }
}

/** The candle spruce of the north: hardly wider than its trunk, blunt at the top, with a few notches. */
function candle(s: Shapes, r: number, notches: number, seg: number, cap: number): void {
  s.turn(
    [
      [0.016, 0],
      [0.016, 0.09],
    ],
    4,
    INKS.bark,
  );
  for (let i = 0; i < notches; i++) {
    const y0 = 0.07 + (0.88 * i) / notches,
      y1 = 0.07 + (0.88 * (i + 1.25)) / notches;
    const k = (t: number) => r * (1 - 0.72 * t ** 1.6);
    s.turn(
      [
        [0, y0 + 0.012],
        [k(y0), y0],
        [k(y0) * 0.98, y0 + 0.02],
        [k(y1) * 0.62, Math.min(1, y1)],
        [0, Math.min(1, y1)],
      ],
      seg,
      INKS.spruce,
    );
  }
  if (cap)
    s.turn(
      [
        [r * 0.44, 0.9],
        [r * 0.5, 0.92],
        [r * 0.4, 0.985],
        [0, 1.01],
      ],
      seg,
      INKS.paper,
    );
}

export function stripTree(type: number, far: boolean): THREE.BufferGeometry {
  const s = new Shapes(),
    seg = far ? 5 : 8;
  if (type === 0) candle(s, 0.1, far ? 3 : 6, seg, far ? 0 : 1);
  else if (type === 1) {
    // up on the fell a spruce is a post box of snow
    s.turn(
      [
        [0.09, 0],
        [0.13, 0.12],
        [0.125, 0.5],
        [0.1, 0.8],
        [0.05, 0.97],
        [0, 1],
      ],
      seg,
      INKS.paper,
    );
  } else if (type === 2) {
    s.turn(
      [
        [0.024, 0],
        [0.016, 0.72],
      ],
      5,
      INKS.rust,
    );
    s.turn(
      [
        [0, 0.68],
        [0.17, 0.72],
        [0.2, 0.8],
        [0.16, 0.9],
        [0.08, 0.97],
        [0, 0.99],
      ],
      seg,
      INKS.spruce,
    );
  } else {
    // birches here have met the municipal saw
    const saw = (y0: number, len: number, r: number, x: number, z: number, lean: P2) => {
      s.turn(
        [
          [r, y0],
          [r * 0.9, y0 + len],
        ],
        5,
        INKS.paper,
        x,
        z,
        lean,
      );
      s.turn(
        [
          [r * 0.9, y0 + len],
          [0, y0 + len + 0.001],
        ],
        5,
        INKS.putty,
        x + lean[0] * len,
        z + lean[1] * len,
      );
    };
    saw(0, 0.62, 0.028, 0, 0, [0, 0]);
    saw(0.34, 0.24, 0.016, 0.01, 0, [0.9, 0.2]);
    saw(0.45, 0.26, 0.015, -0.01, 0, [-0.8, -0.3]);
    if (!far)
      for (const y of [0.1, 0.19, 0.3, 0.41, 0.53])
        s.turn(
          [
            [0.0295, y],
            [0.0295, y + 0.012],
          ],
          5,
          INKS.line,
        );
  }
  return s.build();
}

export function squareSpruce(h: number): THREE.BufferGeometry {
  const s = new Shapes();
  candle(s, 0.115, 9, 16, 1);
  return s.build().scale(h, h, h);
}

export function treeCards(): THREE.CanvasTexture {
  const W = 128,
    H = 256;
  const cv = document.createElement("canvas");
  cv.width = W * 4;
  cv.height = H;
  const x = cv.getContext("2d")!;
  const poly = (ink: string, pts: P2[]) => {
    x.fillStyle = ink;
    x.beginPath();
    for (const [px, py] of pts) x.lineTo(px, py);
    x.fill();
  };
  const c = W / 2;
  poly(INKS.spruce, [
    [c - 24, H],
    [c - 26, H * 0.75],
    [c - 22, H * 0.45],
    [c - 9, H * 0.04],
    [c + 9, H * 0.04],
    [c + 22, H * 0.45],
    [c + 26, H * 0.75],
    [c + 24, H],
  ]);
  poly(INKS.paper, [
    [W + c - 34, H],
    [W + c - 34, H * 0.5],
    [W + c - 14, H * 0.02],
    [W + c + 14, H * 0.02],
    [W + c + 34, H * 0.5],
    [W + c + 34, H],
  ]);
  x.fillStyle = INKS.rust;
  x.fillRect(W * 2 + c - 6, H * 0.25, 12, H);
  x.fillStyle = INKS.spruce;
  x.beginPath();
  x.ellipse(W * 2 + c, H * 0.17, 52, 40, 0, 0, Math.PI * 2);
  x.fill();
  x.fillStyle = INKS.slush;
  x.fillRect(W * 3 + c - 7, H * 0.38, 14, H);
  poly(INKS.slush, [
    [W * 3 + c, H * 0.66],
    [W * 3 + c + 56, H * 0.42],
    [W * 3 + c + 60, H * 0.47],
    [W * 3 + c, H * 0.74],
  ]);
  poly(INKS.slush, [
    [W * 3 + c, H * 0.55],
    [W * 3 + c - 52, H * 0.3],
    [W * 3 + c - 56, H * 0.35],
    [W * 3 + c, H * 0.63],
  ]);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  return tex;
}
