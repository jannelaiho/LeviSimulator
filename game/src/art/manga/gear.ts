import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

const BLACK = new THREE.Color(0.004, 0.004, 0.005);
const CARD = new THREE.Color(0.9, 0.88, 0.82);

function tinted(g: THREE.BufferGeometry, c: THREE.Color): THREE.BufferGeometry {
  const flat = g.index ? g.toNonIndexed() : g;
  const n = flat.getAttribute("position").count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(col, i * 3);
  flat.setAttribute("color", new THREE.BufferAttribute(col, 3));
  flat.deleteAttribute("uv");
  return flat;
}
const block = (w: number, h: number, d: number, c: THREE.Color) => tinted(new THREE.BoxGeometry(w, h, d), c);

/** Half width of the case at each height, from the bottom of the belly to the top of the scroll. */
const OUTLINE: [number, number][] = [
  [-0.4, 0.16],
  [-0.37, 0.27],
  [-0.27, 0.35],
  [-0.12, 0.365],
  [0.02, 0.32],
  [0.14, 0.255],
  [0.25, 0.25],
  [0.37, 0.285],
  [0.49, 0.275],
  [0.6, 0.2],
  [0.7, 0.115],
  [0.82, 0.092],
  [1.1, 0.084],
  [1.24, 0.1],
  [1.34, 0.085],
  [1.37, 0.04],
];

function shell(grow: number, thin: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-OUTLINE[0]![1] - grow, OUTLINE[0]![0]);
  const right = OUTLINE.map(([y, w]) => new THREE.Vector2(w + grow, y));
  shape.lineTo(right[0]!.x, right[0]!.y);
  shape.splineThru(right.slice(1));
  shape.lineTo(-right.at(-1)!.x, right.at(-1)!.y);
  shape.splineThru(
    right
      .slice(0, -1)
      .reverse()
      .map((p) => new THREE.Vector2(-p.x, p.y)),
  );
  const depth = 0.24 * thin;
  const bevel = thin === 1 ? { bevelThickness: 0.05, bevelSize: 0.05, bevelOffset: -0.05, bevelSegments: 2 } : { bevelEnabled: false };
  return new THREE.ExtrudeGeometry(shape, { depth, curveSegments: 16, ...bevel }).translate(0, 0, -depth / 2);
}

/** A double bass in its hard case, with gig stickers and snow on its shoulders. Hangs behind a torso. */
function bassCase(): THREE.BufferGeometry {
  const label = (x: number, y: number, w: number, h: number, turn: number, c: THREE.Color, out = 0) =>
    block(w, h, 0.01, c)
      .rotateZ(turn)
      .translate(x, y, 0.172 + out);
  const snow = (x: number, y: number, w: number, turn: number) =>
    tinted(new THREE.SphereGeometry(1, 10, 6).scale(w, 0.05, 0.13).rotateZ(turn), CARD).translate(x, y, 0);
  return mergeGeometries([
    tinted(shell(0, 1), BLACK),
    tinted(shell(0.009, 0.12), CARD),
    label(-0.13, -0.14, 0.2, 0.12, 0.2, CARD),
    label(-0.13, -0.12, 0.15, 0.018, 0.2, BLACK, 0.004),
    label(-0.12, -0.16, 0.12, 0.018, 0.2, BLACK, 0.004),
    label(0.14, 0.05, 0.13, 0.15, -0.25, CARD),
    label(0.14, 0.05, 0.075, 0.09, -0.25, BLACK, 0.004),
    label(-0.05, 0.36, 0.24, 0.07, -0.1, CARD),
    snow(-0.2, 0.55, 0.1, 0.75),
    snow(0.2, 0.55, 0.1, -0.75),
    snow(0, 1.38, 0.07, 0.1),
  ])
    .rotateX(0.1)
    .rotateZ(0.11)
    .translate(0.03, -0.02, 0.36);
}

/** An accordion case, hanging from a hand. */
function accordionCase(): THREE.BufferGeometry {
  const y = -0.23;
  const corners = [-1, 1].flatMap((s) => [-1, 1].map((h) => block(0.215, 0.05, 0.05, CARD).translate(0, y + h * 0.16, s * 0.2)));
  return mergeGeometries([
    block(0.2, 0.36, 0.44, BLACK).translate(0, y, 0),
    block(0.208, 0.02, 0.448, CARD).translate(0, y + 0.06, 0),
    tinted(new THREE.TorusGeometry(0.05, 0.013, 5, 10).rotateY(Math.PI / 2), BLACK).translate(0, -0.05, 0),
    ...corners,
    block(0.212, 0.1, 0.17, CARD)
      .rotateX(0.2)
      .translate(0, y - 0.05, 0.02),
    tinted(new THREE.SphereGeometry(1, 10, 6).scale(0.1, 0.03, 0.2), CARD).translate(0, y + 0.185, 0.02),
  ]).scale(0.88, 0.85, 0.88);
}

/** The player is a musician on the way to tonight's gig with too much gear. */
export function gigGear(): { back: THREE.Mesh; hand: THREE.Mesh } {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  return { back: new THREE.Mesh(bassCase(), mat), hand: new THREE.Mesh(accordionCase(), mat) };
}
