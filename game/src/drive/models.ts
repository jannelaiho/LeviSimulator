/**
 * Low-poly drivable vehicle models (front = -z, like everything that uses yaw in the sim),
 * plus a tiny running-person figure for angry owners and evicted drivers.
 */
import * as THREE from "three";
import { box as roundBox } from "../world/mesh";
import type { VehicleKind } from "../sim/driveTypes";
import {
  lampGlow,
  lensOff,
  pushLamps,
  carVariant,
  fakePlate,
  mergeParts,
  paintMaterial,
  plateMaterial,
  releasePaint,
  roleClass,
  vehicleShape,
  VMAT,
  wheelGeos,
  type ShapeKind,
  type VPart,
  type VShape,
} from "./vehicleLook";
import { snowLook, snowShell } from "./snowShell";
import { BUDGET } from "../render/budget";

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
  /** (vehicles) headlamp lenses: dim when parked, bright (blooming) when driven at night - see setModelLights */
  head: THREE.MeshBasicMaterial;
  /** (vehicles) its own copy of VMAT.light (markers, LED signs): off while parked, see setModelLights */
  lamp?: THREE.MeshBasicMaterial;
  /** (vehicles) the shape it was built from (lamp positions for the low-tier glow) */
  shape?: VShape;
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
  /** big mound hiding a snowed-in car: built the first time the car is buried, from buryOf */
  bury: THREE.Mesh | null;
  buryOf: { kind: ShapeKind; color: string; propId: number } | null;
}

function box(g: THREE.Object3D, w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material): THREE.Mesh {
  const mesh = new THREE.Mesh(roundBox(w, h, d), m);
  mesh.position.set(x, y, z);
  g.add(mesh);
  return mesh;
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
  g.fillText(text, w / 2, h / 2 + 2, w - 8); // (vehicles) long labels squeeze instead of clipping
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

/**
 * (vehicles) Build a model from a shared shape (src/drive/vehicleLook.ts). Parts are merged per material class and per
 * crash zone (front / middle / rear) so src/drive/crash.ts can still dent, shift and drop them; bumpers, the body shell,
 * the cabin, snow slabs and steering groups stay separate meshes. Merged geometries are cached per shape and shared.
 */
interface BuiltMesh {
  geo: THREE.BufferGeometry;
  mat: "paint" | "matte" | "shiny" | "glass" | "light" | "head" | "tail" | "snow";
  pos: THREE.Vector3;
  pivot: string | null;
}
const builtCache = new Map<VShape, { meshes: BuiltMesh[]; pivots: Map<string, THREE.Vector3> }>();
const PLATE_ROLES = new Set(["plate", "plateBlue", "plateText"]);
function buildShape(shape: VShape) {
  const hit = builtCache.get(shape);
  if (hit) return hit;
  const L = shape.L;
  const groups = new Map<string, { parts: VPart[]; mat: BuiltMesh["mat"]; pivot: string | null }>();
  const pivots = new Map<string, THREE.Vector3>();
  for (const p of shape.parts) {
    if (PLATE_ROLES.has(p.role)) continue; // textured plates instead
    const c = roleClass(p.role);
    const mat: BuiltMesh["mat"] = p.role === "head" ? "head" : p.role === "tail" ? "tail" : c;
    let key: string;
    let pivot: string | null = null;
    if (p.pivot) {
      pivot = p.tag ?? "pivot";
      pivots.set(pivot, new THREE.Vector3(...p.pivot));
      key = `piv|${pivot}|${mat}`;
    } else if (p.tag) key = `tag|${p.tag}|${mat}`;
    else {
      const bb = p.geo.boundingBox ?? (p.geo.computeBoundingBox(), p.geo.boundingBox!);
      const cz = (bb.min.z + bb.max.z) / 2;
      key = `${mat}|${cz < -L / 2 + 0.75 ? "f" : cz > L / 2 - 0.75 ? "r" : "m"}`;
    }
    let gr = groups.get(key);
    if (!gr) groups.set(key, (gr = { parts: [], mat, pivot }));
    gr.parts.push(p);
  }
  const meshes: BuiltMesh[] = [];
  for (const gr of groups.values()) {
    const geo = mergeParts(gr.parts);
    if (!geo) continue;
    geo.computeBoundingBox();
    const bb = geo.boundingBox!;
    const pos = gr.pivot
      ? pivots.get(gr.pivot)!.clone()
      : new THREE.Vector3((bb.min.x + bb.max.x) / 2, gr.mat === "snow" ? bb.min.y : (bb.min.y + bb.max.y) / 2, (bb.min.z + bb.max.z) / 2);
    geo.translate(-pos.x, -pos.y, -pos.z);
    geo.computeBoundingBox();
    geo.userData.shared = true;
    meshes.push({ geo, mat: gr.mat, pos, pivot: gr.pivot });
  }
  const out = { meshes, pivots };
  builtCache.set(shape, out);
  return out;
}

let modelSeed = 1;
function fromShape(m: VehicleModel, shape: VShape): void {
  const g = m.body;
  m.shape = shape;
  const built = buildShape(shape);
  const groups = new Map<string, THREE.Group>();
  for (const bm of built.meshes) {
    const mat =
      bm.mat === "paint"
        ? m.paint
        : bm.mat === "matte"
          ? VMAT.matte
          : bm.mat === "shiny"
            ? VMAT.shiny
            : bm.mat === "glass"
              ? VMAT.glass
              : bm.mat === "light"
                ? (m.lamp ?? VMAT.light)
                : bm.mat === "head"
                  ? m.head
                  : bm.mat === "tail"
                    ? m.tail
                    : MAT.snow;
    const mesh = new THREE.Mesh(bm.geo, mat);
    mesh.position.copy(bm.pos);
    if (bm.pivot) {
      let gr = groups.get(bm.pivot);
      if (!gr) {
        gr = new THREE.Group();
        gr.position.copy(built.pivots.get(bm.pivot)!);
        groups.set(bm.pivot, gr);
        g.add(gr);
        m.frontWheels.push(gr);
      }
      mesh.position.set(0, 0, 0);
      gr.add(mesh);
    } else g.add(mesh);
  }
  // wheels: tyre + rim spin inside a steering pivot
  for (const w of shape.wheels) {
    const geos = wheelGeos(w.r, w.w, 1, shape.rim);
    geos.tyre.userData.shared = geos.rim.userData.shared = true;
    const pivot = new THREE.Group();
    pivot.position.set(w.x, w.r, w.z);
    const spin = new THREE.Group();
    spin.name = "spin";
    const inner = new THREE.Group();
    if (w.x < 0) inner.rotation.y = Math.PI;
    inner.add(new THREE.Mesh(geos.tyre, VMAT.matte), new THREE.Mesh(geos.rim, VMAT.shiny));
    spin.add(inner);
    pivot.add(spin);
    g.add(pivot);
    m.wheels.push(pivot);
    if (w.front) m.frontWheels.push(pivot);
  }
  // Finnish-style plates (fake numbers), labels, beacons, windscreen snow
  const plate = plateMaterial(fakePlate(modelSeed++));
  for (const p of shape.plates) {
    const pm = new THREE.Mesh(plateGeo, plate);
    pm.position.set(p.x, p.y, p.z);
    if (p.face < 0) pm.rotation.y = Math.PI;
    g.add(pm);
  }
  for (const l of shape.labels) {
    const lm = new THREE.Mesh(new THREE.PlaneGeometry(l.w, l.h), labelMat(l.text, l.bg, l.fg));
    lm.position.set(l.x, l.y, l.z);
    lm.rotation.y = l.ry;
    g.add(lm);
  }
  for (const b of shape.beacons) {
    const bm = new THREE.MeshBasicMaterial({ color: b.color, toneMapped: false });
    box(g, b.w, b.h, b.d, b.x, b.y, b.z, bm);
    m.blue.push(bm);
  }
  if (shape.screen) {
    const sc = shape.screen;
    m.screenSnow = box(g, sc.w, 0.06, sc.len, 0, sc.y, sc.z, MAT.screenSnow);
    m.screenSnow.rotation.x = sc.rx;
  }
  m.eye.set(...shape.eye);
  m.cam = [...shape.cam];
  m.engine.set(...shape.engine);
  m.wheelR = shape.wheelR;
}
const plateGeo = new THREE.PlaneGeometry(0.46, 0.12);
plateGeo.userData.shared = true;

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

export function makeVehicleModel(kind: VehicleKind, color: string, propId = -1): VehicleModel {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const pc = kind === "police" ? "#f4f6f8" : kind === "taxi" && !color ? "#111214" : color || "#c9ccd1";
  const paint = kind === "kicksled" ? new THREE.MeshLambertMaterial({ color: pc }) : paintMaterial(pc);
  const m: VehicleModel = {
    root,
    body,
    frontWheels: [],
    wheels: [],
    paint,
    tail: new THREE.MeshBasicMaterial({ color: 0x7a0d0d, toneMapped: false }),
    head: new THREE.MeshBasicMaterial({ color: 0xb8bcc0, toneMapped: false }),
    lamp: VMAT.light.clone(),
    blue: [],
    beam: null,
    snowParts: [],
    screenSnow: null,
    bury: null,
    buryOf: null,
    eye: new THREE.Vector3(0, 1.3, 0),
    cam: [7, 2.6],
    engine: new THREE.Vector3(0, 1, -1.5),
    wheelR: 0.33,
  };
  if (kind === "kicksled") kicksled(m);
  else fromShape(m, vehicleShape(kind, carVariant(color)));
  // snow: everything made of MAT.snow scales with the cover; snowed-in cars get a mound on top
  body.traverse((o) => {
    if (o instanceof THREE.Mesh && o.material === MAT.snow) {
      o.userData.base = o.scale.clone();
      m.snowParts.push(o);
    }
  });
  if (kind === "car" || kind === "van" || kind === "pickup" || kind === "taxi") m.buryOf = { kind, color, propId };
  if (kind !== "kicksled") {
    const beamMat = new THREE.MeshBasicMaterial({
      map: beamTexture(),
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
      opacity: 0.5,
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
    if (o instanceof THREE.Mesh && !o.geometry.userData.shared) o.geometry.dispose();
  });
  releasePaint(m.paint);
  m.paint.dispose();
  m.tail.dispose();
  m.lamp?.dispose();
  m.head.dispose();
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
  if (buried && !m.bury && m.buryOf) {
    // the same snow as the parked snowed-in car this one may have been dug out of; the car itself shows through
    const { kind, color, propId } = m.buryOf;
    m.buryOf = null;
    const shell = snowShell(kind, carVariant(color), snowLook(color, propId), BUDGET.on, false);
    if (shell) {
      for (const h of shell.hints) h.geo.dispose();
      m.bury = new THREE.Mesh(shell.geo, MAT.snow);
      m.body.add(m.bury);
    }
  }
  // a buried car's own roof and bonnet snow is inside the drift and would only poke through it
  const under = buried && !!m.bury;
  for (const p of m.snowParts) {
    const b = p.userData.base as THREE.Vector3;
    p.visible = snow > 0.03 && !under;
    p.scale.set(b.x * (0.55 + 0.45 * snow), b.y * (0.2 + 1.8 * snow), b.z * (0.55 + 0.45 * snow));
  }
  if (m.screenSnow) {
    m.screenSnow.visible = screen > 0.03 && !under;
    m.screenSnow.scale.set(0.4 + 0.6 * screen, 1, 1);
  }
  if (m.bury) {
    m.bury.visible = buried;
    // digging brings the cap down until the roof shows; the car is dug out at snow 0.35 (sim/vehicle.ts)
    const dug = Math.min(1, Math.max(0, (1 - snow) / 0.65));
    m.bury.scale.set(1 - 0.03 * dug, 1 - 0.2 * dug, 1 - 0.03 * dug);
  }
}

/**
 * (vehicles) Lamps: headlights dim when off, bright enough to bloom at night when on; tail lights (colour already set by
 * the caller) get the same night boost. `dark` 0 day .. 1 night.
 */
export function setModelLights(m: VehicleModel, on: boolean, dark: number): void {
  // (vehicles) parked = lights off: the unlit lenses follow the scene light instead of glowing in the dark
  const off = lensOff(dark);
  if (on) m.head.color.setHex(0xfff4dc).multiplyScalar(0.8 + 2.8 * dark);
  else m.head.color.setHex(0xb8bcc0).multiplyScalar(off);
  if (on && dark > 0) m.tail.color.multiplyScalar(1 + 2.2 * dark);
  else if (!on) m.tail.color.multiplyScalar(off * 1.4);
  if (m.lamp) {
    if (on) m.lamp.color.copy(VMAT.light.color);
    else m.lamp.color.setScalar(off);
  }
  if (on && lampGlow.on && m.shape && m.root.visible) {
    m.body.updateWorldMatrix(true, false);
    pushLamps(m.shape, m.body.matrixWorld, true, dark);
  }
}
