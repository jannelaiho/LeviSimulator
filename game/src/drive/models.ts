import { beamTexture } from "../render/beamTexture";
import * as THREE from "three";
import { hiDetail, quality } from "../render/quality";
import { alpineModel, loadAlpine } from "../world/alpine";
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
import { artMaterial } from "../art/hooks";
import { addOwnersKit } from "../ownsled/kit";
import { isSledPaint } from "../ownsled/paints";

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
const KIT_MAT = VMAT.matte.clone();
KIT_MAT.side = THREE.DoubleSide;
for (const m of [...Object.values(MAT), KIT_MAT]) artMaterial("things", m);

const updates = new Map<VehicleModel, (() => void)[]>();
function refreshDetails() {
  for (const callbacks of updates.values()) for (const update of callbacks) update();
}
function requestDetails() {
  if (hiDetail() && updates.size && !alpineModel("Sled")) void loadAlpine().then(refreshDetails);
}
quality.onChange(() => {
  refreshDetails();
  requestDetails();
});
function detail(m: VehicleModel, update: () => void) {
  const callbacks = updates.get(m) ?? [];
  callbacks.push(update);
  updates.set(m, callbacks);
  update();
}

interface WheelSet {
  tyres: THREE.InstancedMesh;
  rims: THREE.InstancedMesh;
  plain: THREE.BufferGeometry;
  wheels: number[];
  rimLocal: THREE.Matrix4[];
}

export interface VehicleModel {
  root: THREE.Group;
  body: THREE.Group;
  frontWheels: THREE.Object3D[];
  wheels: THREE.Object3D[];
  wheelSpins: THREE.Object3D[];
  wheelSets: WheelSet[];
  wheelFlip: boolean[];
  wheelState: Float64Array;
  tail: THREE.MeshBasicMaterial;
  head: THREE.MeshBasicMaterial;
  lamp?: THREE.MeshBasicMaterial;
  shape?: VShape;
  blue: THREE.MeshBasicMaterial[];
  beam: THREE.Mesh | null;
  paint: THREE.MeshLambertMaterial;
  plate?: THREE.MeshLambertMaterial;
  eye: THREE.Vector3;
  cam: [number, number];
  engine: THREE.Vector3;
  wheelR: number;
  snowParts: THREE.Mesh[];
  screenSnow: THREE.Mesh | null;
  bury: THREE.Mesh | null;
  buryOf: { kind: ShapeKind; color: string; propId: number } | null;
  parts: THREE.Mesh[];
  whole: THREE.Mesh[] | null;
}

function box(g: THREE.Object3D, w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material): THREE.Mesh {
  const mesh = new THREE.Mesh(roundBox(w, h, d), m);
  mesh.position.set(x, y, z);
  g.add(mesh);
  return mesh;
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
  g.fillText(text, w / 2, h / 2 + 2, w - 8);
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
    if (PLATE_ROLES.has(p.role)) continue;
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

const isBodywork = (b: BuiltMesh): boolean => b.mat === "paint" || b.mat === "matte" || b.mat === "shiny" || b.mat === "glass";

const wholeCache = new Map<VShape, { paint: THREE.BufferGeometry | null; rest: THREE.BufferGeometry | null }>();
function wholeShape(shape: VShape) {
  const hit = wholeCache.get(shape);
  if (hit) return hit;
  const paint: VPart[] = [];
  const rest: VPart[] = [];
  for (const b of buildShape(shape).meshes)
    if (isBodywork(b)) (b.mat === "paint" ? paint : rest).push({ geo: b.geo.clone().translate(b.pos.x, b.pos.y, b.pos.z), role: "black" });
  for (const w of shape.wheels) {
    const { tyre, rim } = wheelGeos(w.r, w.w, 0, shape.rim);
    for (const geo of [tyre, rim]) rest.push({ geo: geo.clone().translate(w.x, w.r, w.z), role: "black" });
  }
  const out = { paint: mergeParts(paint), rest: mergeParts(rest) };
  for (const part of [...paint, ...rest]) part.geo.dispose();
  for (const geo of [out.paint, out.rest]) if (geo) geo.userData.shared = true;
  wholeCache.set(shape, out);
  return out;
}

/** Far away the bodywork, glass and wheels are drawn as two meshes that do not steer, spin or dent. */
export function setModelWhole(m: VehicleModel, on: boolean): void {
  if (!m.shape || on === !!m.whole?.[0]?.visible) return;
  if (!m.whole) {
    const { paint, rest } = wholeShape(m.shape);
    m.whole = [];
    if (paint) m.whole.push(new THREE.Mesh(paint, m.paint));
    if (rest) m.whole.push(new THREE.Mesh(rest, KIT_MAT));
    // the sweep that sets these for new meshes comes up to half a second later
    for (const o of m.whole) o.castShadow = o.receiveShadow = m.parts.some((p) => p.castShadow);
    if (m.whole.length) m.body.add(...m.whole);
  }
  for (const o of m.whole) o.visible = on;
  for (const o of m.parts) o.visible = !on;
}

let modelSeed = 1;
function fromShape(m: VehicleModel, shape: VShape, kind: ShapeKind): void {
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
    if (isBodywork(bm)) m.parts.push(mesh);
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
  if (kind === "snowmobile" || kind === "snowcat" || kind === "pickup") {
    const kit = new THREE.Group();
    kit.name = `${kind}-blender-kit`;
    kit.visible = false;
    g.add(kit);
    detail(m, () => {
      const meshName = kind === "snowmobile" ? "SnowmobileKit" : kind === "snowcat" ? "SnowcatKit" : "PickupKit";
      const geometry = alpineModel(meshName);
      if (geometry && !kit.children.length) kit.add(new THREE.Mesh(geometry, KIT_MAT));
      kit.visible = hiDetail() && kit.children.length > 0;
    });
  }
  if (shape.wheels.length) {
    const sets = new Map<string, WheelSet>();
    const sphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 0);
    shape.wheels.forEach((w, index) => {
      const key = `${w.r}|${w.w}`;
      let set = sets.get(key);
      if (!set) {
        const geos = wheelGeos(w.r, w.w, 1, shape.rim);
        geos.tyre.userData.shared = geos.rim.userData.shared = true;
        const count = shape.wheels.filter((o) => o.r === w.r && o.w === w.w).length;
        const tyres = new THREE.InstancedMesh(geos.tyre, VMAT.matte, count);
        const rims = new THREE.InstancedMesh(geos.rim, VMAT.shiny, count);
        tyres.boundingSphere = rims.boundingSphere = sphere;
        set = { tyres, rims, plain: geos.rim, wheels: [], rimLocal: [] };
        sets.set(key, set);
        g.add(tyres, rims);
        m.parts.push(tyres, rims);
      }
      const pivot = new THREE.Group();
      pivot.position.set(w.x, w.r, w.z);
      const spin = new THREE.Group();
      pivot.add(spin);
      g.add(pivot);
      m.wheels.push(pivot);
      m.wheelSpins.push(spin);
      if (w.front) m.frontWheels.push(pivot);
      set.wheels.push(index);
      set.rimLocal.push(new THREE.Matrix4());
      sphere.radius = Math.max(sphere.radius, Math.hypot(w.x, w.r, w.z) + w.r + w.w);
    });
    m.wheelSets = [...sets.values()];
    m.wheelState = new Float64Array(shape.wheels.length * 2).fill(NaN);
    m.wheelFlip = shape.wheels.map((w) => w.x < 0);
    if (shape.rim === "alloy")
      detail(m, () => {
        const alloy = hiDetail() ? alpineModel("Alloy") : undefined;
        for (const set of m.wheelSets) {
          set.rims.geometry = alloy ?? set.plain;
          set.wheels.forEach((wi, k) => {
            const w = shape.wheels[wi];
            const sc = alloy ? w.r * 0.66 : 1;
            set.rimLocal[k].makeScale(sc, sc, sc).setPosition(alloy ? w.w / 2 - 0.01 : 0, 0, 0);
          });
        }
        m.wheelState.fill(NaN);
        syncWheels(m);
      });
    else syncWheels(m);
  }
  const plate = plateMaterial(fakePlate(modelSeed++));
  m.plate = plate;
  for (const p of shape.plates) {
    const pm = new THREE.Mesh(plateGeo, plate);
    pm.position.set(p.x, p.y, p.z);
    if (p.face < 0) pm.rotation.y = Math.PI;
    g.add(pm);
    m.parts.push(pm);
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

function simpleSled(m: Pick<VehicleModel, "paint">, g: THREE.Group): void {
  const steel = MAT.chrome;
  box(g, 0.025, 0.03, 2.0, -0.2, 0.02, 0.35, steel);
  box(g, 0.025, 0.03, 2.0, 0.2, 0.02, 0.35, steel);
  for (const s of [-1, 1]) {
    const up = box(g, 0.03, 1.0, 0.03, s * 0.2, 0.5, -0.1, steel);
    up.rotation.x = 0.2;
    box(g, 0.03, 0.5, 0.03, s * 0.2, 0.25, -0.58, steel);
  }
  box(g, 0.44, 0.035, 0.42, 0, 0.5, -0.38, m.paint);
  box(g, 0.44, 0.22, 0.03, 0, 0.62, -0.18, m.paint);
  box(g, 0.56, 0.035, 0.035, 0, 1.0, 0.0, MAT.dark);
  for (const s of [-1, 1]) {
    box(g, 0.025, 0.03, 0.35, s * 0.2, 0.1, -0.78, steel).rotation.x = 0.5;
    box(g, 0.07, 0.04, 0.1, s * 0.27, 1.0, 0.0, MAT.dark);
    box(g, 0.03, 0.03, 0.4, s * 0.2, 0.2, 1.25, MAT.dark);
  }
  box(g, 0.44, 0.02, 0.26, 0, 0.08, 1.1, MAT.dark);
  box(g, 0.4, 0.03, 0.03, 0, 0.3, -0.5, steel);
}
export function plainSledGeometry(): THREE.BufferGeometry {
  const g = new THREE.Group();
  simpleSled({ paint: MAT.dark }, g);
  g.updateMatrixWorld(true);
  const parts: VPart[] = [];
  g.traverse((o) => {
    if (o instanceof THREE.Mesh) parts.push({ geo: o.geometry.clone().applyMatrix4(o.matrixWorld), role: "black" });
  });
  return mergeParts(parts)!;
}

function kicksled(m: VehicleModel): void {
  const simple = new THREE.Group();
  const detailed = new THREE.Group();
  simpleSled(m, simple);
  m.body.add(simple, detailed);
  detail(m, () => {
    const frame = alpineModel("Sled");
    const back = alpineModel("Backrest");
    if (frame && back && hiDetail() && !detailed.children.length) {
      detailed.add(new THREE.Mesh(frame, VMAT.shiny), new THREE.Mesh(back, m.paint));
    }
    detailed.visible = hiDetail() && detailed.children.length > 0;
    simple.visible = !detailed.visible;
  });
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
  const paint = kind === "kicksled" ? artMaterial("things", new THREE.MeshLambertMaterial({ color: pc })) : paintMaterial(pc);
  const m: VehicleModel = {
    root,
    body,
    frontWheels: [],
    wheels: [],
    wheelSpins: [],
    wheelState: new Float64Array(0),
    wheelSets: [],
    wheelFlip: [],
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
    parts: [],
    whole: null,
    eye: new THREE.Vector3(0, 1.3, 0),
    cam: [7, 2.6],
    engine: new THREE.Vector3(0, 1, -1.5),
    wheelR: 0.33,
  };
  if (kind === "kicksled") kicksled(m);
  else fromShape(m, vehicleShape(kind, carVariant(color)), kind);
  if (kind === "snowmobile" && isSledPaint(pc)) addOwnersKit(m);
  if (updates.has(m)) requestDetails();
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
    artMaterial("lampPools", beamMat);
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

const WM = new THREE.Matrix4();
const WR = new THREE.Matrix4();
export function syncWheels(m: VehicleModel): void {
  if (!m.wheelSets.length) return;
  const st = m.wheelState;
  let changed = false;
  for (let i = 0; i < m.wheels.length; i++) {
    const steer = m.wheels[i].rotation.y,
      spin = m.wheelSpins[i].rotation.x;
    if (st[i * 2] !== steer || st[i * 2 + 1] !== spin) {
      st[i * 2] = steer;
      st[i * 2 + 1] = spin;
      changed = true;
    }
  }
  if (!changed) return;
  for (const set of m.wheelSets) {
    for (let k = 0; k < set.wheels.length; k++) {
      const wi = set.wheels[k];
      const pivot = m.wheels[wi];
      pivot.updateMatrix();
      WM.copy(pivot.matrix).multiply(WR.makeRotationX(m.wheelSpins[wi].rotation.x));
      if (m.wheelFlip[wi]) WM.multiply(WR.makeRotationY(Math.PI));
      set.tyres.setMatrixAt(k, WM);
      set.rims.setMatrixAt(k, WM.multiply(set.rimLocal[k]));
    }
    set.tyres.instanceMatrix.needsUpdate = true;
    set.rims.instanceMatrix.needsUpdate = true;
  }
}

export function disposeModel(m: VehicleModel): void {
  updates.delete(m);
  for (const set of m.wheelSets) {
    set.tyres.dispose();
    set.rims.dispose();
  }
  m.root.traverse((o) => {
    if (o instanceof THREE.Mesh && !o.geometry.userData.shared) o.geometry.dispose();
  });
  releasePaint(m.paint);
  m.paint.dispose();
  m.plate?.map?.dispose();
  m.plate?.dispose();
  m.tail.dispose();
  m.lamp?.dispose();
  m.head.dispose();
  for (const b of m.blue) b.dispose();
  if (m.beam) (m.beam.material as THREE.Material).dispose();
  m.root.removeFromParent();
}

export class Runner {
  readonly root = new THREE.Group();
  private legs: THREE.Object3D[] = [];
  private arms: THREE.Object3D[] = [];
  constructor(jacket: string) {
    const j = artMaterial("things", new THREE.MeshLambertMaterial({ color: jacket }));
    const pants = artMaterial("things", new THREE.MeshLambertMaterial({ color: 0x24262c }));
    const skin = artMaterial("things", new THREE.MeshLambertMaterial({ color: 0xe8c0a0 }));
    const hat = artMaterial("things", new THREE.MeshLambertMaterial({ color: ["#d12a2a", "#1f6fd1", "#f2c200", "#2bb673"][Math.floor(Math.random() * 4)] }));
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

export function setModelSnow(m: VehicleModel, snow: number, screen: number, buried: boolean): void {
  if (buried && !m.bury && m.buryOf) {
    const { kind, color, propId } = m.buryOf;
    m.buryOf = null;
    const shell = snowShell(kind, carVariant(color), snowLook(color, propId), BUDGET.on, false);
    if (shell) {
      for (const h of shell.hints) h.geo.dispose();
      m.bury = new THREE.Mesh(shell.geo, MAT.snow);
      m.body.add(m.bury);
    }
  }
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
    const dug = Math.min(1, Math.max(0, (1 - snow) / 0.65));
    m.bury.scale.set(1 - 0.03 * dug, 1 - 0.2 * dug, 1 - 0.03 * dug);
  }
}

export function setModelLights(m: VehicleModel, on: boolean, dark: number): void {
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
