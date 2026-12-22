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
    const tri = (corners: [number, number][]) => {
      for (const [i, j] of corners) {
        this.pos.push(...at(i, j));
        this.col.push(c.r, c.g, c.b);
      }
    };
    for (let i = 0; i + 1 < line.length; i++)
      for (let j = 0; j < seg; j++) {
        // where the shape closes to a point, one of the two triangles has no size
        if (line[i]![0] > 0)
          tri([
            [i, j],
            [i + 1, j],
            [i, j + 1],
          ]);
        if (line[i + 1]![0] > 0)
          tri([
            [i, j + 1],
            [i + 1, j],
            [i + 1, j + 1],
          ]);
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

/** Grey below, orange above, and the green kept for the very top, on trays that carry snow. */
function pine(s: Shapes, seg: number, far: boolean): void {
  s.turn(
    [
      [0.026, 0],
      [0.021, 0.3],
    ],
    5,
    INKS.bark,
  );
  s.turn(
    [
      [0.021, 0.3],
      [0.012, 0.8],
    ],
    5,
    INKS.rust,
  );
  const tray = (x: number, z: number, y: number, r: number, h: number) => {
    s.turn(
      [
        [0, y],
        [r * 0.85, y + h * 0.12],
        [r, y + h * 0.42],
        [r * 0.72, y + h * 0.75],
        [0, y + h * 0.8],
      ],
      seg,
      INKS.spruce,
      x,
      z,
    );
    if (!far)
      s.turn(
        [
          [r * 0.74, y + h * 0.73],
          [r * 0.6, y + h * 0.93],
          [0, y + h],
        ],
        seg,
        INKS.paper,
        x,
        z,
      );
  };
  tray(0, 0, 0.77, 0.17, 0.22);
  tray(0.1, 0.03, 0.62, 0.12, 0.14);
  if (far) return;
  tray(-0.11, -0.03, 0.69, 0.11, 0.13);
  s.turn(
    [
      [0.007, 0.5],
      [0.003, 0.56],
    ],
    4,
    INKS.bark,
    0.01,
    0,
    [-1.6, 0.5],
  );
}

/** A leafless birch is a bundle of twigs on a white handle: the municipality's besom, stored upside down. */
function birch(s: Shapes, seg: number, far: boolean): void {
  const besom = (y0: number, y1: number, r: number, x: number, z: number, lean: P2) => {
    const h = y1 - y0;
    s.turn(
      [
        [r * 0.2, y0],
        [r * 0.62, y0 + h * 0.4],
        [r, y0 + h * 0.86],
        [r * 0.55, y0 + h * 0.97],
        [0, y1],
      ],
      seg,
      INKS.putty,
      x,
      z,
      lean,
    );
    if (!far)
      s.turn(
        [
          [r * 0.42, y0 + h * 0.14],
          [r * 0.5, y0 + h * 0.2],
        ],
        seg,
        INKS.bark,
        x,
        z,
        lean,
      );
  };
  s.turn(
    [
      [0.024, 0],
      [0.014, 0.5],
    ],
    5,
    INKS.paper,
  );
  besom(0.46, 1, 0.075, 0, 0, [0, 0]);
  besom(0.4, 0.86, 0.055, 0.01, 0, [0.3, 0.08]);
  if (far) return;
  besom(0.44, 0.9, 0.05, -0.01, 0, [-0.26, -0.1]);
  for (const y of [0.07, 0.15, 0.22, 0.31])
    s.turn(
      [
        [0.025, y],
        [0.0245, y + 0.012],
      ],
      5,
      INKS.line,
    );
}

/** `lod` 0 is near, 2 the same tree with fewer sides, 1 far away. */
export function stripTree(type: number, lod: number): THREE.BufferGeometry {
  const s = new Shapes(),
    far = lod === 1,
    seg = far ? 5 : lod === 2 ? 6 : 8;
  if (type === 0) candle(s, 0.1, far ? 3 : lod === 2 ? 4 : 6, seg, far ? 0 : 1);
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
  } else if (type === 2) pine(s, seg, far);
  else birch(s, seg, far);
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
  const blob = (ink: string, cx: number, cy: number, rx: number, ry: number) => {
    x.fillStyle = ink;
    x.beginPath();
    x.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    x.fill();
  };
  x.fillStyle = INKS.rust;
  x.fillRect(W * 2 + c - 6, H * 0.2, 12, H * 0.5);
  x.fillStyle = INKS.bark;
  x.fillRect(W * 2 + c - 7, H * 0.7, 14, H * 0.3);
  blob(INKS.spruce, W * 2 + c, H * 0.13, 48, 27);
  blob(INKS.spruce, W * 2 + c + 26, H * 0.31, 32, 17);
  x.fillStyle = INKS.slush;
  x.fillRect(W * 3 + c - 6, H * 0.5, 12, H);
  poly(INKS.putty, [
    [W * 3 + c - 5, H * 0.6],
    [W * 3 + c - 21, H * 0.12],
    [W * 3 + c, 4],
    [W * 3 + c + 21, H * 0.12],
    [W * 3 + c + 5, H * 0.6],
  ]);
  poly(INKS.putty, [
    [W * 3 + c, H * 0.66],
    [W * 3 + c + 26, H * 0.2],
    [W * 3 + c + 44, H * 0.15],
    [W * 3 + c + 46, H * 0.26],
  ]);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  return tex;
}
