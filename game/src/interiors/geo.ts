/**
 * Geometry bag: collects coloured primitives (boxes, cylinders, spheres) under a transform stack and
 * merges them into one mesh per material class. An entire interior is ~4 draw calls of static geometry.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

export type MatClass = "solid" | "glow" | "glass" | "additive";

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _c = new THREE.Color();

const boxCache = new THREE.BoxGeometry(1, 1, 1);
const cylCache = new Map<string, THREE.BufferGeometry>();
const sphCache = new Map<number, THREE.BufferGeometry>();
function cylBase(seg: number, rTop: number): THREE.BufferGeometry {
  const k = seg + ":" + rTop.toFixed(3);
  let g = cylCache.get(k);
  if (!g) cylCache.set(k, (g = new THREE.CylinderGeometry(rTop, 1, 1, seg, 1)));
  return g;
}

export class GeoBag {
  private lists: Record<MatClass, THREE.BufferGeometry[]> = { solid: [], glow: [], glass: [], additive: [] };
  /** current parent transform */
  private stack: THREE.Matrix4[] = [new THREE.Matrix4()];

  get top(): THREE.Matrix4 {
    return this.stack[this.stack.length - 1];
  }
  /** Push a transform: translate (x,y,z) then rotate yaw about y. */
  push(x: number, y: number, z: number, yaw = 0): void {
    _m.makeRotationY(yaw);
    _m.setPosition(x, y, z);
    this.stack.push(this.top.clone().multiply(_m));
  }
  pop(): void {
    if (this.stack.length > 1) this.stack.pop();
  }

  private add(base: THREE.BufferGeometry, local: THREE.Matrix4, color: THREE.ColorRepresentation, mat: MatClass): void {
    const g = base.clone();
    g.deleteAttribute("uv");
    g.applyMatrix4(_m.multiplyMatrices(this.top, local));
    const n = g.getAttribute("position").count;
    const a = new Float32Array(n * 3);
    _c.set(color);
    for (let i = 0; i < n; i++) {
      a[i * 3] = _c.r;
      a[i * 3 + 1] = _c.g;
      a[i * 3 + 2] = _c.b;
    }
    g.setAttribute("color", new THREE.BufferAttribute(a, 3));
    this.lists[mat].push(g);
  }

  /** Box centred at (x, y, z) — y is the BOTTOM of the box. */
  box(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    color: THREE.ColorRepresentation,
    mat: MatClass = "solid",
    rx = 0,
    ry = 0,
    rz = 0,
  ): void {
    _q.setFromEuler(_e.set(rx, ry, rz));
    const l = new THREE.Matrix4().compose(_p.set(x, y + h / 2, z), _q, _s.set(w, h, d));
    this.add(boxCache, l, color, mat);
  }
  /** Box centred at (x, y, z) (y = centre). */
  boxC(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    color: THREE.ColorRepresentation,
    mat: MatClass = "solid",
    rx = 0,
    ry = 0,
    rz = 0,
  ): void {
    _q.setFromEuler(_e.set(rx, ry, rz));
    const l = new THREE.Matrix4().compose(_p.set(x, y, z), _q, _s.set(w, h, d));
    this.add(boxCache, l, color, mat);
  }
  /** Vertical cylinder, bottom at y. rTop as a fraction of r. */
  cyl(
    x: number,
    y: number,
    z: number,
    r: number,
    h: number,
    color: THREE.ColorRepresentation,
    seg = 10,
    mat: MatClass = "solid",
    rTopK = 1,
    rx = 0,
    rz = 0,
  ): void {
    _q.setFromEuler(_e.set(rx, 0, rz));
    const l = new THREE.Matrix4().compose(_p.set(x, y + h / 2, z), _q, _s.set(r, h, r));
    if (rx || rz) {
      // rotate around the base instead of the centre
      const off = new THREE.Vector3(0, h / 2, 0).applyQuaternion(_q);
      l.setPosition(x + off.x, y + off.y, z + off.z);
    }
    this.add(cylBase(seg, rTopK), l, color, mat);
  }
  sphere(x: number, y: number, z: number, r: number, color: THREE.ColorRepresentation, seg = 8, mat: MatClass = "solid", sy = 1): void {
    let g = sphCache.get(seg);
    if (!g) sphCache.set(seg, (g = new THREE.SphereGeometry(1, seg, Math.max(4, Math.round(seg * 0.6)))));
    const l = new THREE.Matrix4().compose(_p.set(x, y, z), _q.identity(), _s.set(r, r * sy, r));
    this.add(g, l, color, mat);
  }
  /** Raw geometry (already in local units) with a transform. */
  geo(
    g: THREE.BufferGeometry,
    x: number,
    y: number,
    z: number,
    color: THREE.ColorRepresentation,
    mat: MatClass = "solid",
    ry = 0,
    sx = 1,
    sy = 1,
    sz = 1,
    rx = 0,
  ): void {
    _q.setFromEuler(_e.set(rx, ry, 0));
    const l = new THREE.Matrix4().compose(_p.set(x, y, z), _q, _s.set(sx, sy, sz));
    this.add(g, l, color, mat);
  }

  build(mats: Record<MatClass, THREE.Material>): THREE.Group {
    const out = new THREE.Group();
    for (const k of Object.keys(this.lists) as MatClass[]) {
      const list = this.lists[k];
      if (!list.length) continue;
      const merged = mergeGeometries(list, false);
      for (const g of list) g.dispose();
      if (!merged) continue;
      merged.computeBoundingSphere();
      const m = new THREE.Mesh(merged, mats[k]);
      m.name = "interior-" + k;
      m.matrixAutoUpdate = false;
      if (k === "glass" || k === "additive") m.renderOrder = 2;
      out.add(m);
    }
    this.lists = { solid: [], glow: [], glass: [], additive: [] };
    return out;
  }
}

// ------------------------------------------------------------------ canvas textures
function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return [c, c.getContext("2d")!];
}
function tex(c: HTMLCanvasElement): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Text sign: fg text on bg (bg "" = transparent; neon glow when glow=true). */
export function signTexture(text: string, fg: string, bg: string, aspect: number, glow = false): THREE.CanvasTexture {
  const H = 128;
  const W = Math.max(128, Math.min(1024, Math.round(H * aspect)));
  const [c, g] = canvas(W, H);
  if (bg) {
    g.fillStyle = bg;
    g.fillRect(0, 0, W, H);
    g.strokeStyle = fg;
    g.globalAlpha = 0.5;
    g.lineWidth = 4;
    g.strokeRect(6, 6, W - 12, H - 12);
    g.globalAlpha = 1;
  }
  let size = 84;
  g.font = `bold ${size}px "Trebuchet MS", Arial, sans-serif`;
  while (g.measureText(text).width > W - 30 && size > 18) {
    size -= 4;
    g.font = `bold ${size}px "Trebuchet MS", Arial, sans-serif`;
  }
  g.textAlign = "center";
  g.textBaseline = "middle";
  if (glow) {
    g.shadowColor = fg;
    g.shadowBlur = 22;
    g.fillStyle = fg;
    g.fillText(text, W / 2, H / 2 + 4);
    g.shadowBlur = 8;
    g.fillStyle = "#ffffff";
    g.globalAlpha = 0.85;
    g.fillText(text, W / 2, H / 2 + 4);
    g.globalAlpha = 1;
  } else {
    g.fillStyle = fg;
    g.fillText(text, W / 2, H / 2 + 4);
  }
  return tex(c);
}

/** Chalk menu board listing the venue menu. */
export function menuTexture(title: string, lines: [string, string][]): THREE.CanvasTexture {
  const [c, g] = canvas(512, 256);
  g.fillStyle = "#1e2420";
  g.fillRect(0, 0, 512, 256);
  g.strokeStyle = "#8a6a3a";
  g.lineWidth = 14;
  g.strokeRect(0, 0, 512, 256);
  g.fillStyle = "#f4f0e0";
  g.font = 'bold 34px "Comic Sans MS", "Trebuchet MS", sans-serif';
  g.textAlign = "center";
  g.fillText(title, 256, 46);
  g.font = '22px "Comic Sans MS", "Trebuchet MS", sans-serif';
  lines.slice(0, 6).forEach(([a, b], i) => {
    const y = 86 + i * 30;
    g.textAlign = "left";
    g.fillStyle = i % 2 ? "#ffe9a8" : "#f4f0e0";
    g.fillText(a, 30, y);
    g.textAlign = "right";
    g.fillText(b, 482, y);
  });
  return tex(c);
}

/** Night view out of a window: polar-night sky, aurora, snowy fells, village lights. */
export function viewTexture(seed: number, aurora = true): THREE.CanvasTexture {
  const [c, g] = canvas(256, 256);
  const sky = g.createLinearGradient(0, 0, 0, 256);
  sky.addColorStop(0, "#050a1c");
  sky.addColorStop(0.6, "#10224a");
  sky.addColorStop(1, "#2a3f6a");
  g.fillStyle = sky;
  g.fillRect(0, 0, 256, 256);
  let s = seed >>> 0 || 1;
  const rnd = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
  g.fillStyle = "#ffffff";
  for (let i = 0; i < 70; i++) g.fillRect(rnd() * 256, rnd() * 150, 1.3, 1.3);
  if (aurora) {
    for (let k = 0; k < 3; k++) {
      g.beginPath();
      const y0 = 50 + k * 18 + rnd() * 20;
      g.moveTo(0, y0);
      for (let x = 0; x <= 256; x += 16) g.lineTo(x, y0 + Math.sin(x * 0.03 + k * 2 + rnd()) * 16);
      g.strokeStyle = k === 1 ? "rgba(140,90,255,0.35)" : "rgba(60,255,150,0.45)";
      g.lineWidth = 16 - k * 3;
      g.shadowColor = "#3dff9a";
      g.shadowBlur = 20;
      g.stroke();
    }
    g.shadowBlur = 0;
  }
  // fells
  g.fillStyle = "#c8d4e8";
  g.beginPath();
  g.moveTo(0, 256);
  g.lineTo(0, 180);
  g.quadraticCurveTo(90, 120, 170, 170);
  g.quadraticCurveTo(220, 150, 256, 175);
  g.lineTo(256, 256);
  g.fill();
  // piste lights + village
  g.fillStyle = "#ffd890";
  for (let i = 0; i < 26; i++) g.fillRect(40 + rnd() * 160, 150 + rnd() * 60, 2, 2);
  // spruce silhouettes
  g.fillStyle = "#0c1626";
  for (let i = 0; i < 14; i++) {
    const x = rnd() * 256;
    const h = 30 + rnd() * 50;
    g.beginPath();
    g.moveTo(x, 256 - h);
    g.lineTo(x - h * 0.22, 256);
    g.lineTo(x + h * 0.22, 256);
    g.fill();
  }
  // snow on the sill
  g.fillStyle = "#eef4ff";
  g.beginPath();
  g.moveTo(0, 256);
  g.quadraticCurveTo(128, 236, 256, 256);
  g.fill();
  return tex(c);
}

/** Ski-racing TV: redrawn a few times a second. */
export class SkiTv {
  readonly texture: THREE.CanvasTexture;
  private g: CanvasRenderingContext2D;
  private t = 0;
  private acc = 0;
  constructor() {
    const [c, g] = canvas(256, 144);
    this.g = g;
    this.texture = tex(c);
    this.draw();
  }
  update(dt: number): void {
    this.t += dt;
    this.acc += dt;
    if (this.acc < 1 / 12) return;
    this.acc = 0;
    this.draw();
    this.texture.needsUpdate = true;
  }
  private draw(): void {
    const g = this.g;
    const t = this.t;
    const run = t % 14;
    // snowy slope, scrolling
    g.fillStyle = "#e8f0ff";
    g.fillRect(0, 0, 256, 144);
    g.fillStyle = "#9fb8d8";
    for (let i = 0; i < 9; i++) {
      const y = ((i * 22 + run * 60) % 200) - 30;
      g.fillRect(0, y, 256, 2);
    }
    // gates
    for (let i = 0; i < 4; i++) {
      const y = ((i * 50 + run * 60) % 200) - 30;
      const x = 128 + Math.sin(i * 1.9 + Math.floor((i * 50 + run * 60) / 200)) * 60;
      g.fillStyle = i % 2 ? "#1f5fd1" : "#d12a2a";
      g.fillRect(x - 3, y - 14, 6, 16);
    }
    // racer
    const x = 128 + Math.sin(run * 2.2) * 50;
    g.fillStyle = "#222";
    g.beginPath();
    g.ellipse(x, 92, 7, 11, Math.cos(run * 2.2) * 0.6, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#ffd23a";
    g.beginPath();
    g.arc(x, 82, 5, 0, Math.PI * 2);
    g.fill();
    // overlay
    g.fillStyle = "rgba(10,20,60,0.85)";
    g.fillRect(0, 118, 256, 26);
    g.fillStyle = "#fff";
    g.font = "bold 14px Arial";
    g.textAlign = "left";
    g.fillText(`SLALOM  RUN 2   ${(run * 3.61 + 40).toFixed(2)}`, 8, 136);
    g.fillStyle = "#d12a2a";
    g.fillRect(212, 6, 38, 16);
    g.fillStyle = "#fff";
    g.font = "bold 11px Arial";
    g.fillText("LIVE", 218, 18);
  }
}

/** Animated LED wall (club): simple equaliser bars. */
export class LedWall {
  readonly texture: THREE.CanvasTexture;
  private g: CanvasRenderingContext2D;
  private acc = 0;
  private t = 0;
  constructor() {
    const [c, g] = canvas(128, 64);
    this.g = g;
    this.texture = tex(c);
    this.texture.magFilter = THREE.NearestFilter;
  }
  update(dt: number, beat: number): void {
    this.t += dt;
    this.acc += dt;
    if (this.acc < 1 / 15) return;
    this.acc = 0;
    const g = this.g;
    g.fillStyle = "#000";
    g.fillRect(0, 0, 128, 64);
    for (let i = 0; i < 16; i++) {
      const h = (0.3 + 0.7 * Math.abs(Math.sin(this.t * (1.3 + i * 0.37) + i))) * (0.5 + 0.5 * beat) * 60;
      g.fillStyle = `hsl(${(i * 22 + this.t * 60) % 360},100%,55%)`;
      for (let y = 0; y < h; y += 4) g.fillRect(i * 8 + 1, 62 - y, 6, 3);
    }
    this.texture.needsUpdate = true;
  }
}
