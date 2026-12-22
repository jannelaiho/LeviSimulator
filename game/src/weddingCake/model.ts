import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { artMaterial } from "../art/hooks";
import { hash01 } from "../npc/rng";
import { SPAN_M } from "./barrow";

const HAND_Y = 0.74;
const REST_Y = 0.3;
const POLE_GAP = 0.29;
/** lamplight going through sponge and cream, or the sides are black at night */
const CRUMB_GLOW = "#2c2114";
const LONG = { len: 1.3, wid: 0.5, text: "HYVÄÄ ELÄKETTÄ RAIMO" };
const PIECE = { len: 0.36, wid: 0.34, text: "RAIMO" };

function tinted(g: THREE.BufferGeometry, hex: string, x: number, y: number, z: number): THREE.BufferGeometry {
  const flat = g.index ? g.toNonIndexed() : g;
  flat.deleteAttribute("uv");
  flat.translate(x, y, z);
  const c = new THREE.Color(hex);
  const n = flat.getAttribute("position").count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(a, i * 3);
  flat.setAttribute("color", new THREE.BufferAttribute(a, 3));
  return flat;
}

function painted(parts: THREE.BufferGeometry[], glow = "#000000"): THREE.Mesh {
  const geo = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  const m = new THREE.Mesh(geo, artMaterial("things", new THREE.MeshLambertMaterial({ vertexColors: true, emissive: glow })));
  m.castShadow = true;
  return m;
}

function lettering(text: string, len: number, wid: number): THREE.Mesh {
  const cv = document.createElement("canvas");
  cv.width = 512;
  cv.height = Math.round((512 * wid) / len);
  const g = cv.getContext("2d");
  if (g) {
    g.fillStyle = "#f7eeda";
    g.fillRect(0, 0, cv.width, cv.height);
    g.fillStyle = "#4a2412";
    g.textAlign = "center";
    g.textBaseline = "middle";
    let px = cv.height * 0.6;
    do g.font = `italic 700 ${px}px "Brush Script MT", "Segoe Script", cursive`;
    while (g.measureText(text).width > cv.width * 0.92 && (px -= 4) > 12);
    g.fillText(text, cv.width / 2, cv.height / 2);
  }
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const geo = new THREE.PlaneGeometry(len, wid);
  geo.rotateX(-Math.PI / 2);
  geo.rotateY(Math.PI / 2);
  return new THREE.Mesh(geo, artMaterial("things", new THREE.MeshLambertMaterial({ map: tex })));
}

/** A cloudberry cream cake as Lapland bakes them: two layers of sponge, piped cream and berries round the edge. */
function buildCake({ len, wid, text }: typeof LONG): THREE.Group {
  const parts = [
    tinted(new THREE.BoxGeometry(wid + 0.1, 0.02, len + 0.1), "#b98d5a", 0, 0.01, 0),
    tinted(new THREE.BoxGeometry(wid, 0.055, len), "#edd3a0", 0, 0.048, 0),
    tinted(new THREE.BoxGeometry(wid + 0.012, 0.02, len + 0.012), "#f7eeda", 0, 0.085, 0),
    tinted(new THREE.BoxGeometry(wid, 0.055, len), "#edd3a0", 0, 0.122, 0),
    tinted(new THREE.BoxGeometry(wid + 0.025, 0.045, len + 0.025), "#f7eeda", 0, 0.172, 0),
  ];
  const berry = (x: number, z: number, i: number) => {
    const r = 0.021 + hash01(i, 3, 0x7764) * 0.01;
    const off = (k: number) => (hash01(i, k, 0x7764) - 0.5) * 0.026;
    parts.push(
      tinted(new THREE.SphereGeometry(r, 6, 4), ["#f08a1c", "#e2701a", "#f5a030"][Math.floor(hash01(i, 6, 0x7764) * 3)], x + off(4), 0.205, z + off(5)),
    );
  };
  const step = 0.044;
  let i = 0;
  for (let z = -len / 2 + 0.03; z <= len / 2 - 0.03; z += step) for (const s of [-1, 1]) berry(s * (wid / 2 - 0.03), z, i++);
  for (let x = -wid / 2 + 0.03 + step; x < wid / 2 - 0.05; x += step) for (const s of [-1, 1]) berry(x, s * (len / 2 - 0.03), i++);
  const g = new THREE.Group();
  const top = lettering(text, len - 0.14, wid - 0.13);
  top.position.y = 0.197;
  g.add(painted(parts, CRUMB_GLOW), top);
  return g;
}

/** Purilaat: two birch poles with slats between them, made for carrying hay. */
function buildBarrow(): THREE.Mesh {
  const parts: THREE.BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    const pole = new THREE.CylinderGeometry(0.026, 0.03, SPAN_M + 0.5, 7);
    pole.rotateX(Math.PI / 2);
    parts.push(tinted(pole, "#c9b99a", s * POLE_GAP, 0, 0));
    for (const z of [-0.55, 0.55]) parts.push(tinted(new THREE.BoxGeometry(0.045, REST_Y, 0.045), "#8f7a58", s * POLE_GAP, -REST_Y / 2, z));
  }
  for (let k = -3; k <= 3; k++) parts.push(tinted(new THREE.BoxGeometry(POLE_GAP * 2 + 0.12, 0.022, 0.1), k % 2 ? "#a58e68" : "#b39c74", 0, 0.035, k * 0.21));
  return painted(parts);
}

function sag(cake: THREE.Object3D, cond: number): void {
  const gone = 1 - Math.min(1, Math.max(0, cond / 100));
  cake.scale.set(1 + gone * 0.16, 1 - gone * 0.55, 1 + gone * 0.06);
  cake.rotation.z = gone * 0.2;
}

export function disposeCake(root: THREE.Object3D): void {
  root.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    o.geometry.dispose();
    const m = o.material as THREE.MeshLambertMaterial;
    m.map?.dispose();
    m.dispose();
  });
}

export class BarrowView {
  readonly root = new THREE.Group();
  private readonly cake = buildCake(LONG);
  private readonly lift = [0, 0];
  private slide = 0;
  private pace = 0;

  constructor() {
    this.root.rotation.order = "YXZ";
    this.cake.position.y = 0.046;
    this.root.add(buildBarrow(), this.cake);
  }

  /** `strain` in metres, `front` and `back` whether that end is held, `ground` the height there. */
  set(dt: number, x: number, z: number, yaw: number, cond: number, strain: number, front: boolean, back: boolean, groundF: number, groundB: number): void {
    const k = Math.min(1, dt * 7);
    this.lift[0] += ((front ? HAND_Y : REST_Y) - this.lift[0]) * k;
    this.lift[1] += ((back ? HAND_Y : REST_Y) - this.lift[1]) * k;
    const yf = groundF + this.lift[0];
    const yb = groundB + this.lift[1];
    const pitch = Math.atan2(yf - yb, SPAN_M);
    this.root.position.set(x, (yf + yb) / 2, z);
    this.root.rotation.set(pitch, yaw, 0);
    // the cake slides on its board like a weight on a spring
    const to = Math.max(-0.22, Math.min(0.22, strain * 0.16 + pitch * 0.35));
    const h = Math.min(dt, 0.05);
    this.pace += ((to - this.slide) * 60 - this.pace * 5) * h;
    this.slide += this.pace * h;
    this.cake.position.z = this.slide;
    this.cake.rotation.x = -this.pace * 0.06;
    sag(this.cake, cond);
  }
}

export class PieceView {
  readonly root = new THREE.Group();
  private readonly cake = buildCake(PIECE);

  constructor() {
    this.root.add(this.cake);
  }

  set(x: number, y: number, z: number, yaw: number, cond: number): void {
    this.root.position.set(x - Math.sin(yaw) * 0.46, y + 1.19, z - Math.cos(yaw) * 0.46);
    this.root.rotation.y = yaw + Math.PI / 2;
    sag(this.cake, cond);
  }
}
