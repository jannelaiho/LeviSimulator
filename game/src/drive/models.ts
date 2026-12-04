/**
 * Low-poly drivable vehicle models (front = -z, like everything that uses yaw in the sim),
 * plus a tiny running-person figure for angry owners and evicted drivers.
 */
import * as THREE from "three";
import { box as roundBox } from "../world/mesh";
import type { VehicleKind } from "../sim/driveTypes";

const MAT = {
  dark: new THREE.MeshLambertMaterial({ color: 0x1c2026 }),
  tyre: new THREE.MeshLambertMaterial({ color: 0x141414 }),
  glass: new THREE.MeshLambertMaterial({ color: 0x1d2a36, emissive: 0x0a1018 }),
  snow: new THREE.MeshLambertMaterial({ color: 0xf2f6fc }),
  chrome: new THREE.MeshLambertMaterial({ color: 0x9aa1a8 }),
  seat: new THREE.MeshLambertMaterial({ color: 0x2a2a2e }),
  head: new THREE.MeshBasicMaterial({ color: 0xfff1cc, toneMapped: false }),
  yellow: new THREE.MeshLambertMaterial({ color: 0xffd21a, emissive: 0x7a5a00 }),
  blueBand: new THREE.MeshLambertMaterial({ color: 0x1d3f9e }),
  yellowBand: new THREE.MeshLambertMaterial({ color: 0xf2c200 }),
  orange: new THREE.MeshLambertMaterial({ color: 0xe8701a }),
  screenSnow: new THREE.MeshLambertMaterial({ color: 0xeef3fa }),
};

export interface VehicleModel {
  root: THREE.Group;
  /** visual body (pitched/rolled on the terrain) */
  body: THREE.Group;
  frontWheels: THREE.Object3D[];
  wheels: THREE.Object3D[];
  tail: THREE.MeshBasicMaterial;
  blue: THREE.MeshBasicMaterial[];
  beam: THREE.Mesh | null;
  paint: THREE.MeshLambertMaterial;
  /** driver's eye position for the hood camera (local) */
  eye: THREE.Vector3;
  /** chase camera distance / height */
  cam: [number, number];
  /** smoke source (local) */
  engine: THREE.Vector3;
  wheelR: number;
  /** roof / body snow (scaled by snow cover) */
  snowParts: THREE.Mesh[];
  /** snow slab on the windscreen (scaled by windscreen cover) */
  screenSnow: THREE.Mesh | null;
  /** big mound hiding a snowed-in car */
  bury: THREE.Mesh | null;
}

function box(g: THREE.Object3D, w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material): THREE.Mesh {
  const mesh = new THREE.Mesh(roundBox(w, h, d), m);
  mesh.position.set(x, y, z);
  g.add(mesh);
  return mesh;
}

function wheel(g: THREE.Object3D, x: number, z: number, r: number, w: number): THREE.Object3D {
  const pivot = new THREE.Group();
  pivot.position.set(x, r, z);
  const t = new THREE.Mesh(new THREE.CylinderGeometry(r, r, w, 12).rotateZ(Math.PI / 2), MAT.tyre);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.5, r * 0.5, w + 0.02, 6).rotateZ(Math.PI / 2), MAT.chrome);
  const spin = new THREE.Group();
  spin.add(t, hub);
  spin.name = "spin";
  pivot.add(spin);
  g.add(pivot);
  return pivot;
}

let beamTex: THREE.Texture | null = null;
function beamTexture(): THREE.Texture {
  if (beamTex) return beamTex;
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 128;
  const g = c.getContext("2d")!;
  const img = g.createImageData(64, 128);
  for (let y = 0; y < 128; y++)
    for (let x = 0; x < 64; x++) {
      const v = y / 127;
      const spread = 0.25 + 0.75 * (1 - v);
      const u = (Math.abs(x / 63 - 0.5) * 2) / spread;
      const a = Math.max(0, 1 - u * u) * Math.pow(Math.sin(v * Math.PI * 0.95), 0.8) * (0.25 + 0.75 * v);
      const i = (y * 64 + x) * 4;
      img.data[i] = 255;
      img.data[i + 1] = 240;
      img.data[i + 2] = 205;
      img.data[i + 3] = Math.round(a * 255);
    }
  g.putImageData(img, 0, 0);
  beamTex = new THREE.CanvasTexture(c);
  beamTex.colorSpace = THREE.SRGBColorSpace;
  return beamTex;
}

function labelTexture(text: string, bg: string, fg: string, w = 256, h = 64): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d")!;
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  g.fillStyle = fg;
  g.font = `bold ${Math.round(h * 0.7)}px sans-serif`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(text, w / 2, h / 2 + 2);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const labelCache = new Map<string, THREE.MeshBasicMaterial>();
function labelMat(text: string, bg: string, fg: string): THREE.MeshBasicMaterial {
  const k = text + bg + fg;
  let m = labelCache.get(k);
  if (!m) labelCache.set(k, (m = new THREE.MeshBasicMaterial({ map: labelTexture(text, bg, fg), toneMapped: false })));
  return m;
}

/** Car-shaped things: estate, van, taxi, pickup, police van. */
function carBody(m: VehicleModel, kind: VehicleKind): void {
  const g = m.body;
  const P = m.paint;
  const van = kind === "van" || kind === "police";
  const pickup = kind === "pickup";
  const L = van ? 4.9 : pickup ? 5.2 : kind === "taxi" ? 4.6 : 4.4;
  const W = van ? 1.95 : pickup ? 1.9 : 1.8;
  const r = pickup ? 0.4 : 0.33;
  const sill = r * 0.9;
  const bodyH = van ? 1.1 : pickup ? 0.75 : 0.62;
  // lower body
  box(g, W, bodyH, L, 0, sill + bodyH / 2, 0, P);
  // bumpers
  box(g, W + 0.04, 0.2, 0.16, 0, sill + 0.1, -L / 2, MAT.dark);
  box(g, W + 0.04, 0.2, 0.16, 0, sill + 0.1, L / 2, MAT.dark);
  const top = sill + bodyH;
  if (van) {
    // tall box cabin with a short sloped nose
    box(g, W - 0.04, 0.85, L - 1.0, 0, top + 0.42, 0.45, P);
    box(g, W - 0.02, 0.5, 0.06, 0, top + 0.45, -L / 2 + 0.98, MAT.glass); // windscreen
    m.screenSnow = box(g, W - 0.06, 0.5, 0.06, 0, top + 0.45, -L / 2 + 0.93, MAT.screenSnow);
    box(g, W + 0.01, 0.42, 1.0, 0, top + 0.48, -L / 2 + 1.6, MAT.glass); // side windows front
    box(g, W - 0.2, 0.08, L - 1.3, 0, top + 0.89, 0.45, MAT.snow);
    m.eye.set(-0.4, top + 0.55, -L / 2 + 1.55);
    m.cam = [8.5, 3.2];
  } else if (pickup) {
    box(g, W - 0.06, 0.7, 1.9, 0, top + 0.35, -0.35, P);
    box(g, W - 0.02, 0.5, 1.92, 0, top + 0.38, -0.35, MAT.glass);
    m.screenSnow = box(g, W - 0.08, 0.48, 0.05, 0, top + 0.38, -1.33, MAT.screenSnow);
    box(g, W - 0.2, 0.07, 1.6, 0, top + 0.74, -0.35, MAT.snow);
    // load bed: walls + snow heap
    box(g, 0.08, 0.45, 1.9, -W / 2 + 0.04, top + 0.22, 1.55, P);
    box(g, 0.08, 0.45, 1.9, W / 2 - 0.04, top + 0.22, 1.55, P);
    box(g, W, 0.45, 0.08, 0, top + 0.22, L / 2 - 0.04, P);
    box(g, W - 0.25, 0.25, 1.6, 0, top + 0.1, 1.5, MAT.snow);
    box(g, W - 0.3, 0.12, 0.12, 0, top + 0.78, -1.35, MAT.dark); // light bar
    m.eye.set(-0.4, top + 0.5, -0.6);
    m.cam = [8, 3];
  } else {
    // estate / taxi: long roof
    const cabL = kind === "taxi" ? 2.4 : 2.65;
    const cz = kind === "taxi" ? 0.15 : 0.35;
    box(g, W - 0.16, 0.56, cabL, 0, top + 0.28, cz, P);
    box(g, W - 0.13, 0.42, cabL + 0.02, 0, top + 0.28, cz, MAT.glass);
    box(g, W - 0.2, 0.05, cabL - 0.05, 0, top + 0.58, cz, P);
    // windscreen and hood slope
    box(g, W - 0.2, 0.06, 0.65, 0, top + 0.24, cz - cabL / 2 - 0.22, MAT.glass).rotation.x = -0.75;
    m.screenSnow = box(g, W - 0.24, 0.07, 0.62, 0, top + 0.28, cz - cabL / 2 - 0.2, MAT.screenSnow);
    m.screenSnow.rotation.x = -0.75;
    box(g, W - 0.36, 0.09, cabL - 0.4, 0, top + 0.64, cz, MAT.snow);
    if (kind === "car") {
      box(g, 0.05, 0.05, cabL - 0.3, -0.6, top + 0.62, cz, MAT.dark); // roof rails
      box(g, 0.05, 0.05, cabL - 0.3, 0.6, top + 0.62, cz, MAT.dark);
    }
    m.eye.set(-0.38, top + 0.4, cz - 0.3);
    m.cam = [7, 2.6];
  }
  if (kind === "taxi") {
    const sign = box(g, 0.6, 0.2, 0.26, 0, top + 0.72, 0.1, MAT.yellow);
    const lm = labelMat("TAKSI", "#ffd21a", "#111");
    box(g, 0.56, 0.16, 0.01, 0, top + 0.72, -0.035, lm);
    box(g, 0.56, 0.16, 0.01, 0, top + 0.72, 0.235, lm).rotation.y = Math.PI;
    void sign;
  }
  if (kind === "police") {
    // blue-yellow battenburg-ish band and POLIISI text, light bar
    box(g, W + 0.02, 0.22, L - 0.3, 0, sill + bodyH * 0.55, 0, MAT.blueBand);
    for (let i = 0; i < 6; i++) box(g, W + 0.03, 0.1, 0.35, 0, sill + bodyH * 0.55 + 0.17, -L / 2 + 0.6 + i * 0.75, i % 2 ? MAT.blueBand : MAT.yellowBand);
    const lm = labelMat("POLIISI", "#ffffff", "#1d3f9e");
    for (const s of [-1, 1]) {
      const t = box(g, 1.6, 0.36, 0.01, (s * (W + 0.04)) / 2, top + 0.3, 0.6, lm);
      t.rotation.y = (s * Math.PI) / 2;
    }
    box(g, 1.2, 0.08, 0.3, 0, top + 0.92, -1.2, MAT.dark);
    for (const s of [-1, 1]) {
      const bm = new THREE.MeshBasicMaterial({ color: 0x1a3cff, toneMapped: false });
      box(g, 0.5, 0.14, 0.26, s * 0.32, top + 1.02, -1.2, bm);
      m.blue.push(bm);
    }
  }
  // lights
  for (const s of [-1, 1]) {
    box(g, 0.34, 0.13, 0.05, s * (W / 2 - 0.3), sill + bodyH * 0.72, -L / 2 - 0.01, MAT.head);
    box(g, 0.3, 0.15, 0.05, s * (W / 2 - 0.25), sill + bodyH * 0.78, L / 2 + 0.01, m.tail);
    box(g, 0.08, 0.1, 0.16, s * (W / 2 + 0.06), top + (van ? 0.3 : 0.15), -L / 2 + (van ? 1.0 : 1.45), MAT.dark); // mirrors
  }
  box(g, 0.5, 0.11, 0.02, 0, sill + 0.28, L / 2 + 0.09, labelMat("ABC-123", "#f4f4f4", "#1a1a1a")).rotation.y = Math.PI;
  box(g, 0.5, 0.11, 0.02, 0, sill + 0.28, -L / 2 - 0.09, labelMat("ABC-123", "#f4f4f4", "#1a1a1a"));
  // snow crust on the sills
  box(g, W + 0.06, 0.07, L - 0.6, 0, sill + 0.03, 0, MAT.snow);
  const wz = L / 2 - (pickup ? 0.95 : 0.85);
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      const wh = wheel(g, sx * (W / 2 - 0.08), sz * wz, r, 0.24);
      m.wheels.push(wh);
      if (sz < 0) m.frontWheels.push(wh);
    }
  m.wheelR = r;
  m.engine.set(0, top + 0.1, -L / 2 + 0.6);
}

function snowmobile(m: VehicleModel): void {
  const g = m.body;
  const hood = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 6), m.paint);
  hood.scale.set(0.5, 0.32, 0.85);
  hood.position.set(0, 0.62, -0.75);
  g.add(hood);
  box(g, 0.62, 0.32, 1.9, 0, 0.42, 0.55, MAT.dark);
  box(g, 0.48, 0.2, 1.1, 0, 0.72, 0.45, MAT.seat);
  box(g, 0.7, 0.32, 0.03, 0, 1.02, -0.62, MAT.glass).rotation.x = 0.45;
  const bar = new THREE.Group();
  bar.position.set(0, 0.98, -0.35);
  box(bar, 0.78, 0.04, 0.04, 0, 0, 0, MAT.dark);
  g.add(bar);
  m.frontWheels.push(bar);
  for (const s of [-1, 1]) {
    const ski = new THREE.Group();
    ski.position.set(s * 0.48, 0, -1.0);
    box(ski, 0.12, 0.04, 1.15, 0, 0.04, 0, MAT.dark);
    box(ski, 0.04, 0.4, 0.04, 0, 0.25, 0.05, MAT.dark);
    g.add(ski);
    m.frontWheels.push(ski);
  }
  box(g, 0.55, 0.22, 1.7, 0, 0.11, 0.55, MAT.tyre);
  box(g, 0.42, 0.05, 0.6, 0, 0.84, 0.75, MAT.snow);
  box(g, 0.25, 0.08, 0.05, 0, 0.66, -1.53, MAT.head);
  box(g, 0.25, 0.08, 0.05, 0, 0.55, 1.42, m.tail);
  m.eye.set(0, 1.55, 0.4);
  m.cam = [5, 2.1];
  m.engine.set(0, 0.8, -0.8);
  m.wheelR = 0;
}

function kicksled(m: VehicleModel): void {
  const g = m.body;
  const steel = MAT.chrome;
  box(g, 0.025, 0.03, 2.0, -0.2, 0.02, 0.35, steel);
  box(g, 0.025, 0.03, 2.0, 0.2, 0.02, 0.35, steel);
  for (const s of [-1, 1]) {
    const up = box(g, 0.03, 1.0, 0.03, s * 0.2, 0.5, -0.1, steel);
    up.rotation.x = -0.2;
    box(g, 0.03, 0.5, 0.03, s * 0.2, 0.25, -0.58, steel);
  }
  box(g, 0.44, 0.035, 0.42, 0, 0.5, -0.38, m.paint);
  box(g, 0.44, 0.22, 0.03, 0, 0.62, -0.18, m.paint);
  box(g, 0.56, 0.035, 0.035, 0, 1.0, 0.0, MAT.dark);
  m.eye.set(0, 1.7, 0.75);
  m.cam = [5.2, 2.3];
  m.engine.set(0, 0.5, 0);
  m.wheelR = 0;
}

function snowcat(m: VehicleModel): void {
  const g = m.body;
  box(g, 3.2, 1.0, 4.4, 0, 1.2, 0, m.paint);
  box(g, 2.2, 1.3, 1.9, 0, 2.3, -0.4, m.paint);
  box(g, 2.25, 0.9, 1.95, 0, 2.4, -0.4, MAT.glass);
  m.screenSnow = box(g, 2.1, 0.8, 0.06, 0, 2.4, -1.4, MAT.screenSnow);
  box(g, 2.0, 0.12, 1.7, 0, 3.0, -0.4, MAT.snow);
  for (const s of [-1, 1]) {
    box(g, 0.9, 1.0, 5.2, s * 1.65, 0.5, 0, MAT.tyre);
    box(g, 0.92, 0.12, 5.1, s * 1.65, 1.02, 0, MAT.chrome);
  }
  // front blade and rear tiller
  box(g, 4.6, 1.0, 0.2, 0, 0.6, -3.3, MAT.orange).rotation.x = 0.2;
  box(g, 4.4, 0.45, 1.0, 0, 0.35, 3.0, MAT.dark);
  box(g, 4.5, 0.06, 1.2, 0, 0.1, 3.7, MAT.snow);
  // beacon + lights
  const bm = new THREE.MeshBasicMaterial({ color: 0xff9a1a, toneMapped: false });
  box(g, 0.25, 0.2, 0.25, 0.6, 3.15, -0.4, bm);
  m.blue.push(bm);
  for (const s of [-1, 1]) {
    box(g, 0.3, 0.2, 0.05, s * 0.7, 2.9, -1.38, MAT.head);
    box(g, 0.3, 0.2, 0.05, s * 1.2, 1.4, 2.21, m.tail);
  }
  box(g, 1.5, 0.3, 0.02, 0, 1.4, 2.22, labelMat("PISTEBULLIE", "#d22020", "#ffffff"));
  m.eye.set(-0.4, 2.6, -0.6);
  m.cam = [12, 5];
  m.engine.set(0.8, 2.2, 0.8);
  m.wheelR = 0;
}

export function makeVehicleModel(kind: VehicleKind, color: string): VehicleModel {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const paint = new THREE.MeshLambertMaterial({ color: kind === "police" ? "#f4f6f8" : kind === "taxi" && !color ? "#111214" : color || "#c9ccd1" });
  const m: VehicleModel = {
    root, body, frontWheels: [], wheels: [], paint,
    tail: new THREE.MeshBasicMaterial({ color: 0x7a0d0d, toneMapped: false }),
    blue: [], beam: null, snowParts: [], screenSnow: null, bury: null, eye: new THREE.Vector3(0, 1.3, 0), cam: [7, 2.6], engine: new THREE.Vector3(0, 1, -1.5), wheelR: 0.33,
  };
  if (kind === "snowmobile") snowmobile(m);
  else if (kind === "kicksled") kicksled(m);
  else if (kind === "snowcat") snowcat(m);
  else carBody(m, kind);
  // snow: everything made of MAT.snow scales with the cover; snowed-in cars get a mound on top
  body.traverse((o) => {
    if (o instanceof THREE.Mesh && o.material === MAT.snow) {
      o.userData.base = o.scale.clone();
      m.snowParts.push(o);
    }
  });
  if (kind === "car" || kind === "van" || kind === "pickup" || kind === "taxi") {
    const bury = new THREE.Mesh(new THREE.SphereGeometry(1, 12, 7, 0, Math.PI * 2, 0, Math.PI / 2), MAT.snow);
    bury.scale.set(1.35, 1.75, 2.9);
    bury.visible = false;
    body.add(bury);
    m.bury = bury;
  }
  if (kind !== "kicksled") {
    const beamMat = new THREE.MeshBasicMaterial({
      map: beamTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, opacity: 0.5,
    });
    const len = kind === "snowmobile" ? 12 : 18;
    const beam = new THREE.Mesh(new THREE.PlaneGeometry(kind === "snowmobile" ? 3.5 : 5, len).rotateX(-Math.PI / 2).translate(0, 0.25, -len / 2 - 2), beamMat);
    beam.renderOrder = 2;
    root.add(beam);
    m.beam = beam;
  }
  root.traverse((o) => {
    o.matrixAutoUpdate = true;
  });
  return m;
}

export function disposeModel(m: VehicleModel): void {
  m.root.traverse((o) => {
    if (o instanceof THREE.Mesh) o.geometry.dispose();
  });
  m.paint.dispose();
  m.tail.dispose();
  for (const b of m.blue) b.dispose();
  if (m.beam) (m.beam.material as THREE.Material).dispose();
  m.root.removeFromParent();
}

/** A small running person: legs swing with `phase`. */
export class Runner {
  readonly root = new THREE.Group();
  private legs: THREE.Object3D[] = [];
  private arms: THREE.Object3D[] = [];
  constructor(jacket: string) {
    const j = new THREE.MeshLambertMaterial({ color: jacket });
    const pants = new THREE.MeshLambertMaterial({ color: 0x24262c });
    const skin = new THREE.MeshLambertMaterial({ color: 0xe8c0a0 });
    const hat = new THREE.MeshLambertMaterial({ color: ["#d12a2a", "#1f6fd1", "#f2c200", "#2bb673"][Math.floor(Math.random() * 4)] });
    box(this.root, 0.46, 0.62, 0.3, 0, 1.12, 0, j);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.14, 8, 6), skin);
    head.position.set(0, 1.6, 0);
    this.root.add(head);
    const h = new THREE.Mesh(new THREE.SphereGeometry(0.15, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), hat);
    h.position.set(0, 1.63, 0);
    this.root.add(h);
    for (const s of [-1, 1]) {
      const leg = new THREE.Group();
      leg.position.set(s * 0.12, 0.82, 0);
      box(leg, 0.16, 0.8, 0.18, 0, -0.4, 0, pants);
      this.root.add(leg);
      this.legs.push(leg);
      const arm = new THREE.Group();
      arm.position.set(s * 0.3, 1.38, 0);
      box(arm, 0.12, 0.58, 0.14, 0, -0.29, 0, j);
      this.root.add(arm);
      this.arms.push(arm);
    }
  }
  pose(phase: number, run: number, armsUp = false): void {
    const a = Math.sin(phase) * 0.9 * run;
    this.legs[0].rotation.x = a;
    this.legs[1].rotation.x = -a;
    if (armsUp) {
      this.arms[0].rotation.x = this.arms[1].rotation.x = Math.PI * 0.9 + Math.sin(phase * 1.3) * 0.3;
    } else {
      this.arms[0].rotation.x = -a;
      this.arms[1].rotation.x = a;
    }
  }
}

/** Show snow cover on a model: roof/body snow 0..1, windscreen 0..1, buried mound. */
export function setModelSnow(m: VehicleModel, snow: number, screen: number, buried: boolean): void {
  for (const p of m.snowParts) {
    const b = p.userData.base as THREE.Vector3;
    p.visible = snow > 0.03;
    p.scale.set(b.x * (0.55 + 0.45 * snow), b.y * (0.2 + 1.8 * snow), b.z * (0.55 + 0.45 * snow));
  }
  if (m.screenSnow) {
    m.screenSnow.visible = screen > 0.03;
    m.screenSnow.scale.set(0.4 + 0.6 * screen, 1, 1);
  }
  if (m.bury) {
    m.bury.visible = buried;
    const k = 0.6 + 0.4 * snow;
    m.bury.scale.set(1.6 * k, 2.15 * k, 3.3 * k);
  }
}
