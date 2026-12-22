import * as THREE from "three";
import type { VehicleModel } from "../drive/models";
import { VMAT } from "../drive/vehicleLook";
import { box, merged, rod, tinted } from "./geo";

const HIDE_ROWS = 7;
const HIDE_COLS = 6;
/** where the handlebar turns, as in snowmobileShape */
const BAR: THREE.Vector3Tuple = [0, 0.95, -0.3];

/** A reindeer hide thrown over the seat: dark along the back, pale at the ragged edge. */
function hide(): THREE.BufferGeometry {
  const at = (r: number, c: number): THREE.Vector3Tuple => {
    const t = (c / HIDE_COLS) * 2 - 1;
    const rag = (((r * 7 + c * 5) % 4) - 1.5) * 0.022;
    const half = 0.4 - 0.05 * Math.abs((r / HIDE_ROWS) * 2 - 1);
    const across = t * half;
    const over = Math.max(0, Math.abs(across) - 0.23);
    const edge = Math.abs(t) === 1 ? rag : 0;
    const end = r === 0 || r === HIDE_ROWS ? rag : 0;
    return [Math.sign(across) * (Math.min(Math.abs(across), 0.23) + over * 0.25), 0.945 - over * 1.35 + edge, 0.02 + (r / HIDE_ROWS) * 1.02 + end];
  };
  const pale = new THREE.Color("#cdbfa8"),
    dark = new THREE.Color("#6f6152"),
    tint = new THREE.Color();
  const pos: number[] = [],
    rgb: number[] = [];
  const put = (r: number, c: number) => {
    pos.push(...at(r, c));
    const out = Math.max(Math.abs((c / HIDE_COLS) * 2 - 1), Math.abs((r / HIDE_ROWS) * 2 - 1) ** 3);
    tint.copy(dark).lerp(pale, out ** 5);
    rgb.push(tint.r, tint.g, tint.b);
  };
  for (let r = 0; r < HIDE_ROWS; r++)
    for (let c = 0; c < HIDE_COLS; c++)
      for (const [a, b] of [
        [0, 0],
        [1, 0],
        [0, 1],
        [0, 1],
        [1, 0],
        [1, 1],
      ])
        put(r + a, c + b);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(rgb, 3));
  g.computeVertexNormals();
  return g;
}

/** A slatted crate of split birch and a coffee flask on the rear rack. */
function crate(): THREE.BufferGeometry[] {
  const pine = "#a9794a",
    out: THREE.BufferGeometry[] = [];
  const z0 = 1.14,
    z1 = 1.52,
    y = 0.95;
  for (const sx of [-1, 1]) out.push(tinted(rod([sx * 0.18, 0.72, 1.05], [sx * 0.18, y - 0.01, 1.5], 0.016), "#2a2d30"));
  out.push(tinted(box(0.56, 0.02, z1 - z0, 0, y, (z0 + z1) / 2), pine));
  for (const h of [0.06, 0.17]) {
    for (const sx of [-1, 1]) out.push(tinted(box(0.018, 0.085, z1 - z0, sx * 0.28, y + h, (z0 + z1) / 2), pine));
    for (const z of [z0, z1]) out.push(tinted(box(0.56, 0.085, 0.018, 0, y + h, z), h < 0.1 ? "#9a6c40" : pine));
  }
  const logs: [number, number, number][] = [
    [-0.18, 0.07, 0.05],
    [-0.06, 0.06, 0.055],
    [-0.13, 0.17, 0.052],
    [0.04, 0.16, 0.048],
    [-0.04, 0.26, 0.05],
  ];
  for (const [x, dy, r] of logs) {
    out.push(tinted(rod([x, y + dy, z0 + 0.03], [x + 0.01, y + dy, z1 - 0.03], r, r * 0.92), "#d8d4c8"));
    out.push(tinted(rod([x + 0.01, y + dy, z1 - 0.032], [x + 0.01, y + dy, z1 - 0.026], r * 0.86), "#c79a63"));
  }
  out.push(tinted(rod([0.18, y + 0.02, 1.33], [0.18, y + 0.3, 1.33], 0.05, 0.05, 8), "#3f6b57"));
  out.push(tinted(rod([0.18, y + 0.3, 1.33], [0.18, y + 0.37, 1.33], 0.042, 0.036, 8), "#c9ccce"));
  return out;
}

/** An ice auger strapped along the running board, blade forward. */
function auger(): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  const x = 0.43,
    y0 = 0.62,
    y1 = 0.74;
  const at = (t: number): THREE.Vector3Tuple => [x, y0 + (y1 - y0) * t, -0.12 + 1.5 * t];
  out.push(tinted(rod(at(0), at(1), 0.016), "#30343a"));
  for (let i = 0; i < 9; i++) {
    const g = new THREE.CylinderGeometry(0.066, 0.066, 0.012, 8);
    g.rotateX(Math.PI / 2 + (i % 2 ? 0.42 : -0.42)).translate(...at(0.03 + i * 0.05));
    out.push(tinted(g, "#c65a22"));
  }
  out.push(tinted(rod(at(1), [x, y1 + 0.16, 1.4], 0.016), "#30343a"));
  out.push(tinted(rod([x, y1 + 0.16, 1.4], [x, y1 + 0.17, 1.54], 0.024), "#c65a22"));
  return out;
}

/** The whip and pennant that let others see you come over a rise. */
function whip(): THREE.BufferGeometry[] {
  const flag = new THREE.BufferGeometry();
  const a = [-0.24, 2.36, 1.62],
    b = [-0.24, 2.08, 1.59],
    c = [-0.22, 2.17, 2.02];
  flag.setAttribute("position", new THREE.Float32BufferAttribute([...a, ...b, ...c, ...a, ...c, ...b], 3));
  return [tinted(rod([-0.24, 0.93, 1.48], [-0.24, 2.36, 1.62], 0.012, 0.005, 4), "#e9e6dc"), tinted(flag, "#e2571e")];
}

function muffs(): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  for (const sx of [-1, 1]) {
    const m = new THREE.SphereGeometry(1, 8, 6);
    m.scale(0.13, 0.1, 0.15).translate(sx * 0.37, 0.06, -0.01);
    out.push(tinted(m, "#23262b"));
    out.push(tinted(rod([sx * 0.27, 0.06, 0.06], [sx * 0.24, 0.05, 0.12], 0.085, 0.1, 8), "#b9ab95"));
  }
  return out;
}

let body: THREE.BufferGeometry | null = null;
let bar: THREE.BufferGeometry | null = null;

export function ownersKit(): { body: THREE.BufferGeometry; bar: THREE.BufferGeometry } {
  body ??= merged([hide(), ...crate(), ...auger(), ...whip()]);
  bar ??= merged(muffs());
  return { body, bar };
}

export function addOwnersKit(m: VehicleModel): void {
  const kit = ownersKit();
  m.body.add(new THREE.Mesh(kit.body, VMAT.matte));
  const turning = new THREE.Group();
  turning.position.set(...BAR);
  turning.add(new THREE.Mesh(kit.bar, VMAT.matte));
  m.body.add(turning);
  m.frontWheels.push(turning);
}
