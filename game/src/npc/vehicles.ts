/**
 * Traffic: cars, taxis, the ski bus and snowmobiles driving the road network on the right-hand lane,
 * with always-on headlights (and light pools on the snow at night). They brake for pedestrians,
 * the player, reindeer and each other.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { RoadKind, World } from "../types";
import { seatedPose } from "./anim";
import { lodFor, type Body, type Ctx } from "./common";
import { makeLook } from "./look";
import { newPose, type Look } from "./rig";
import { RoadNet, type Cursor } from "./roads";
import { angDiff, clamp, Rng } from "./rng";

type VType = 0 | 1 | 2 | 3; // car, taxi, bus, snowmobile
const NTYPES = 4;
const CAP = [22, 6, 3, 6];
const MAX_VEHICLES = 22;
const SPAWN_R = 480;
const DESPAWN_R = 560;
const LEN = [4.4, 4.6, 12, 2.9];

function prep(g: THREE.BufferGeometry, c: THREE.ColorRepresentation): THREE.BufferGeometry {
  for (const k of Object.keys(g.attributes)) if (k !== "position" && k !== "normal") g.deleteAttribute(k);
  const col = new THREE.Color(c);
  const n = g.getAttribute("position").count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([col.r, col.g, col.b], i * 3);
  g.setAttribute("color", new THREE.BufferAttribute(a, 3));
  return g.index ? g.toNonIndexed() : g;
}
const box = (w: number, h: number, d: number, x: number, y: number, z: number, c: THREE.ColorRepresentation) =>
  prep(new THREE.BoxGeometry(w, h, d), c).translate(x, y, z);
const wheel = (x: number, z: number, r: number, w: number) =>
  prep(new THREE.CylinderGeometry(r, r, w, 10), 0x15161a).rotateZ(Math.PI / 2).translate(x, r, z);
function merge(gs: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const m = mergeGeometries(gs, false);
  if (!m) throw new Error("vehicle merge failed");
  return m;
}

/** [paint (tinted), fixed (untinted), lights (unlit)] per type; vehicles face -z. */
function vehicleGeos(): THREE.BufferGeometry[][] {
  const W = 0xffffff, DARK = 0x1c2026, GLASS = 0x2a3a48, SNOW = 0xf4f8ff, HEAD = 0xfff4d6, TAIL = 0xff2010;
  const carPaint = merge([
    box(1.8, 0.62, 4.4, 0, 0.62, 0, W),
    box(1.56, 0.5, 2.3, 0, 1.17, 0.25, W),
    box(1.7, 0.18, 1.0, 0, 0.99, -1.55, W), // hood slope
  ]);
  const carFixed = (taxi: boolean) =>
    merge([
      box(1.6, 0.4, 2.34, 0, 1.15, 0.25, GLASS),
      box(1.84, 0.2, 0.25, 0, 0.42, -2.2, DARK),
      box(1.84, 0.2, 0.25, 0, 0.42, 2.2, DARK),
      box(1.4, 0.06, 1.9, 0, 1.45, 0.25, SNOW), // snow on the roof
      wheel(-0.82, -1.38, 0.33, 0.24), wheel(0.82, -1.38, 0.33, 0.24),
      wheel(-0.82, 1.38, 0.33, 0.24), wheel(0.82, 1.38, 0.33, 0.24),
      ...(taxi ? [box(0.55, 0.16, 0.22, 0, 1.53, 0.3, 0xffd21a)] : []),
    ]);
  const carLights = merge([
    box(0.32, 0.12, 0.05, -0.62, 0.78, -2.21, HEAD), box(0.32, 0.12, 0.05, 0.62, 0.78, -2.21, HEAD),
    box(0.3, 0.12, 0.05, -0.65, 0.8, 2.21, TAIL), box(0.3, 0.12, 0.05, 0.65, 0.8, 2.21, TAIL),
  ]);
  const busPaint = merge([box(2.55, 2.0, 12, 0, 1.55, 0, W), box(2.5, 0.35, 11.8, 0, 3.05, 0, W)]);
  const busFixed = merge([
    box(2.58, 0.9, 10.2, 0, 2.05, 0.6, GLASS),
    box(2.4, 1.1, 0.06, 0, 2.0, -6.01, GLASS),
    box(2.3, 0.08, 11, 0, 3.26, 0, SNOW),
    box(2.6, 0.3, 12.1, 0, 0.6, 0, DARK),
    box(2.0, 0.28, 0.05, 0, 2.78, -6.03, 0xff9a1a), // destination sign
    wheel(-1.15, -4.2, 0.5, 0.35), wheel(1.15, -4.2, 0.5, 0.35), wheel(-1.15, 3.6, 0.5, 0.35), wheel(1.15, 3.6, 0.5, 0.35),
  ]);
  const busLights = merge([
    box(0.35, 0.18, 0.05, -0.95, 0.95, -6.03, HEAD), box(0.35, 0.18, 0.05, 0.95, 0.95, -6.03, HEAD),
    box(0.25, 0.3, 0.05, -1.1, 1.0, 6.03, TAIL), box(0.25, 0.3, 0.05, 1.1, 1.0, 6.03, TAIL),
  ]);
  const sledPaint = merge([
    box(1.05, 0.45, 1.5, 0, 0.6, -0.55, W),
    box(0.9, 0.3, 0.5, 0, 0.85, -0.95, W),
  ]);
  const sledFixed = merge([
    box(0.5, 0.3, 1.2, 0, 0.75, 0.55, DARK), // seat
    box(0.6, 0.35, 1.9, 0, 0.3, 0.55, 0x222222), // track
    box(0.08, 0.06, 1.1, -0.45, 0.06, -1.1, 0x8a8f99),
    box(0.08, 0.06, 1.1, 0.45, 0.06, -1.1, 0x8a8f99),
    box(0.7, 0.32, 0.05, 0, 1.12, -0.82, GLASS),
    box(0.8, 0.04, 0.05, 0, 1.0, -0.3, 0x333333), // handlebar
  ]);
  const sledLights = merge([box(0.3, 0.1, 0.05, 0, 0.75, -1.32, HEAD), box(0.25, 0.08, 0.05, 0, 0.75, 1.46, TAIL)]);
  return [
    [carPaint, carFixed(false), carLights],
    [carPaint, carFixed(true), carLights],
    [busPaint, busFixed, busLights],
    [sledPaint, sledFixed, sledLights],
  ];
}

function beamTexture(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 128;
  const g = c.getContext("2d")!;
  const img = g.createImageData(64, 128);
  for (let y = 0; y < 128; y++)
    for (let x = 0; x < 64; x++) {
      const v = y / 127; // 0 = far end, 1 = at the car
      const spread = 0.25 + 0.75 * (1 - v);
      const u = Math.abs(x / 63 - 0.5) * 2 / spread;
      const a = Math.max(0, 1 - u * u) * Math.pow(Math.sin(v * Math.PI * 0.95), 0.8) * (0.25 + 0.75 * v);
      const i = (y * 64 + x) * 4;
      img.data[i] = 255;
      img.data[i + 1] = 240;
      img.data[i + 2] = 205;
      img.data[i + 3] = Math.round(a * 255);
    }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

interface Vehicle extends Body {
  active: boolean;
  type: VType;
  cur: Cursor;
  v: number;
  vmax: number;
  yaw: number;
  pitch: number;
  color: THREE.Color;
  look: Look | null;
  honkT: number;
  stopT: number;
}

const PAINTS = ["#f2f2f2", "#111214", "#8a9099", "#b8bec6", "#2a3f66", "#7a1820", "#3a4a3a", "#c9c9c9", "#1f2a36", "#e8e8e8", "#5a1a1a", "#3c4f78"].map((h) => new THREE.Color(h));
const tmp = [0, 0, 0, 0];
const M = new THREE.Matrix4();
const Q = new THREE.Quaternion();
const E = new THREE.Euler();
const P = new THREE.Vector3();
const ONE = new THREE.Vector3(1, 1, 1);
const Mb = new THREE.Matrix4();

export class Vehicles {
  readonly group = new THREE.Group();
  readonly net: RoadNet;
  private snowNet: RoadNet;
  private list: Vehicle[] = [];
  private meshes: THREE.InstancedMesh[][] = [];
  private beams: THREE.InstancedMesh;
  private beamMat: THREE.MeshBasicMaterial;
  private rng: Rng;
  private near: number[] = [];
  private snowNear: number[] = [];
  private nearX = 1e9;
  private nearZ = 1e9;
  private riderPose = newPose();
  /** honk / driver comments */
  onHonk: ((x: number, y: number, z: number, text: string) => void) | null = null;

  constructor(private world: World, seed: number) {
    this.rng = new Rng(seed);
    this.group.name = "vehicles";
    this.net = new RoadNet(world.features.roads, ["main", "street"]);
    this.snowNet = new RoadNet(world.features.roads, ["track"]);
    const geos = vehicleGeos();
    const paintMat = new THREE.MeshLambertMaterial({ vertexColors: true });
    const fixedMat = new THREE.MeshLambertMaterial({ vertexColors: true });
    const lightMat = new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false });
    for (let t = 0; t < NTYPES; t++) {
      const row: THREE.InstancedMesh[] = [];
      for (let k = 0; k < 3; k++) {
        const im = new THREE.InstancedMesh(geos[t][k], k === 0 ? paintMat : k === 1 ? fixedMat : lightMat, CAP[t]);
        im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        if (k === 0) im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(CAP[t] * 3), 3);
        im.frustumCulled = false;
        im.count = 0;
        row.push(im);
        this.group.add(im);
      }
      this.meshes.push(row);
    }
    this.beamMat = new THREE.MeshBasicMaterial({
      map: beamTexture(), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4,
    });
    const bg = new THREE.PlaneGeometry(5, 18).rotateX(-Math.PI / 2).translate(0, 0.2, -11);
    this.beams = new THREE.InstancedMesh(bg, this.beamMat, MAX_VEHICLES);
    this.beams.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.beams.frustumCulled = false;
    this.beams.count = 0;
    this.beams.renderOrder = 2;
    this.group.add(this.beams);
    for (let i = 0; i < MAX_VEHICLES; i++)
      this.list.push({
        active: false, x: 0, y: 0, z: 0, r: 1.6, h: 1.8, role: "driver", type: 0, cur: { r: 0, i: 0, dir: 1, t: 0 }, v: 0, vmax: 10,
        yaw: 0, pitch: 0, color: PAINTS[0], look: null, honkT: 0, stopT: 0,
      });
  }

  get activeCount(): number {
    return this.list.filter((v) => v.active).length;
  }

  private lane(v: Vehicle): number {
    const road = (v.type === 3 ? this.snowNet : this.net).roads[v.cur.r];
    return v.type === 3 ? 0.5 : Math.max(1.4, road.width / 4);
  }

  private spawn(v: Vehicle, c: Ctx, initial: boolean): boolean {
    const r = this.rng;
    const roll = r.next();
    const type: VType = roll < 0.07 ? 2 : roll < 0.22 ? 1 : roll < 0.3 ? 3 : 0;
    const net = type === 3 ? this.snowNet : this.net;
    const list = type === 3 ? this.snowNear : this.near;
    if (!list.length) return false;
    if (type !== 3 && type === 2 && this.list.some((q) => q.active && q.type === 2)) return false;
    let typeCount = 0;
    for (const q of this.list) if (q.active && q.type === type) typeCount++;
    if (typeCount >= CAP[type]) return false;
    for (let tries = 0; tries < 8; tries++) {
      const s = list[r.int(list.length)];
      const road = net.roads[net.segR[s]];
      if (type !== 3 && road.kind !== "main" && r.chance(0.5)) continue; // prefer main roads
      const cur = net.cursorAt(s, r);
      net.sample(cur, tmp);
      const d = Math.hypot(tmp[0] - c.px, tmp[1] - c.pz);
      if (d > SPAWN_R || (!initial && d < 150)) continue;
      v.type = type;
      v.cur = cur;
      v.vmax = type === 3 ? r.range(7, 12) : road.kind === "main" ? r.range(11, 15) : r.range(6, 9);
      if (type === 2) v.vmax *= 0.8;
      v.v = v.vmax * 0.8;
      v.color = type === 1 ? PAINTS[r.chance(0.5) ? 1 : 0] : type === 2 ? new THREE.Color(r.chance(0.5) ? "#1f5fbf" : "#e7e7e7") : type === 3 ? new THREE.Color(r.pick(["#d01818", "#1a1a1a", "#f2c400", "#1e7d32", "#1747a6"])) : r.pick(PAINTS);
      v.look = type === 3 ? makeLook(r, "local") : null;
      if (v.look) v.look.hatType = 1;
      v.x = tmp[0] - tmp[3] * 2;
      v.z = tmp[1] + tmp[2] * 2;
      v.y = this.world.heightAt(v.x, v.z);
      v.yaw = Math.atan2(-tmp[2], -tmp[3]);
      v.r = type === 2 ? 2.5 : type === 3 ? 1.0 : 1.6;
      v.honkT = 0;
      v.stopT = 0;
      v.active = true;
      return true;
    }
    return false;
  }

  update(c: Ctx): void {
    if (Math.hypot(c.px - this.nearX, c.pz - this.nearZ) > 50) {
      this.nearX = c.px;
      this.nearZ = c.pz;
      this.net.segmentsNear(c.px, c.pz, SPAWN_R, this.near);
      this.snowNet.segmentsNear(c.px, c.pz, SPAWN_R, this.snowNear);
    }
    const h = ((c.hour % 24) + 24) % 24;
    const traffic = h < 5 ? 0.25 : h < 7 ? 0.4 : h < 22 ? 1 : 0.6;
    const roadDensity = clamp(this.near.length / 60, 0, 1);
    const target = Math.round(MAX_VEHICLES * traffic * roadDensity);
    let active = this.activeCount;
    const initial = active === 0;
    for (let k = 0; k < (initial ? MAX_VEHICLES : 1) && active < target; k++) {
      const v = this.list.find((q) => !q.active);
      if (!v) break;
      if (this.spawn(v, c, initial)) active++;
    }
    const dt = c.dt;
    const obs = c.obstacles;
    for (const v of this.list) {
      if (!v.active) continue;
      const d = Math.hypot(v.x - c.px, v.z - c.pz);
      if (d > DESPAWN_R || (active > target + 3 && d > 250)) {
        v.active = false;
        active--;
        continue;
      }
      const net = v.type === 3 ? this.snowNet : this.net;
      // brake for anything in our lane ahead
      const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw);
      const half = LEN[v.type] / 2;
      let free = 40;
      const check = (ox: number, oz: number, w: number) => {
        const rx = ox - v.x, rz = oz - v.z;
        const along = rx * fx + rz * fz;
        if (along < 0 || along > 40) return;
        const side = Math.abs(rx * -fz + rz * fx);
        if (side < w) free = Math.min(free, along - half);
      };
      for (let i = 0; i < obs.length; i += 2) check(obs[i], obs[i + 1], 1.5);
      check(c.px, c.pz, 1.8);
      for (const o of this.list) if (o !== v && o.active) check(o.x - fx * LEN[o.type] * 0.5, o.z - fz * LEN[o.type] * 0.5, 1.4);
      const want = Math.min(v.vmax, Math.max(0, (free - 3) * 0.9));
      const acc = want < v.v ? 6 : 2;
      v.v += clamp(want - v.v, -acc * dt, acc * dt);
      if (v.v < 0.3 && free < 10) {
        v.stopT += dt;
        if (v.stopT > 6 && v.honkT <= 0 && this.onHonk && d < 60) {
          v.honkT = 12;
          this.onHonk(v.x, v.y + 2, v.z, this.rng.pick(["TÖÖT!", "Poro! Again!", "*honk honk*", "Liiku nyt! (Move it!)", "Perkele…"]));
        }
      } else v.stopT = 0;
      v.honkT -= dt;
      net.advance(v.cur, v.v * dt, this.rng, (k: RoadKind) => (k === "main" ? 2 : k === "street" ? 0.8 : 1));
      net.sample(v.cur, tmp);
      const lane = this.lane(v);
      const tx = tmp[0] - tmp[3] * lane, tz = tmp[1] + tmp[2] * lane;
      const k = 1 - Math.exp(-6 * dt);
      const mx = (tx - v.x) * k, mz = (tz - v.z) * k;
      v.x += mx;
      v.z += mz;
      if (Math.hypot(mx, mz) > 0.001) v.yaw += angDiff(v.yaw, Math.atan2(-mx, -mz)) * Math.min(1, dt * 5);
      const fy = this.world.heightAt(v.x + fx * half, v.z + fz * half);
      const by = this.world.heightAt(v.x - fx * half, v.z - fz * half);
      v.y = (fy + by) / 2;
      v.pitch = Math.atan2(fy - by, half * 2);
      c.bodies.push(v);
    }
  }

  render(c: Ctx): void {
    const counts = [0, 0, 0, 0];
    let nb = 0;
    const h = ((c.hour % 24) + 24) % 24;
    const dark = clamp(Math.abs(h - 12) / 2.5 - 0.3, 0, 1);
    this.beamMat.opacity = 0.55 * dark;
    for (const v of this.list) {
      if (!v.active) continue;
      if (lodFor(c, v.x, v.y, v.z, 600) < 0 && Math.hypot(v.x - c.cam.x, v.z - c.cam.z) > 40) continue;
      const t = v.type;
      E.set(v.pitch, v.yaw, 0, "YXZ");
      Q.setFromEuler(E);
      P.set(v.x, v.y, v.z);
      M.compose(P, Q, ONE);
      const i = counts[t]++;
      if (i >= CAP[t]) continue;
      for (let k = 0; k < 3; k++) this.meshes[t][k].setMatrixAt(i, M);
      this.meshes[t][0].setColorAt(i, v.color);
      if (dark > 0 && nb < MAX_VEHICLES) {
        Mb.copy(M);
        if (t === 2) Mb.multiply(new THREE.Matrix4().makeTranslation(0, 0, -3.8));
        this.beams.setMatrixAt(nb++, Mb);
      }
      if (t === 3 && v.look) {
        seatedPose(this.riderPose, c.time, 1, false);
        this.riderPose.crouch = 0.25;
        this.riderPose.hipL = this.riderPose.hipR = 1.2;
        this.riderPose.kneeL = this.riderPose.kneeR = 1.6;
        this.riderPose.legOutL = this.riderPose.legOutR = 0.35;
        this.riderPose.shL = this.riderPose.shR = 1.1;
        this.riderPose.elbowL = this.riderPose.elbowR = 0.6;
        this.riderPose.torsoPitch = 0.25;
        this.riderPose.headYaw = 0;
        this.riderPose.headPitch = -0.1;
        P.set(0, 0.0, 0.45).applyMatrix4(M);
        c.batch.add(P.x, P.y, P.z, v.yaw, this.riderPose, v.look, 0);
      }
    }
    for (let t = 0; t < NTYPES; t++)
      for (let k = 0; k < 3; k++) {
        const im = this.meshes[t][k];
        im.count = Math.min(counts[t], CAP[t]);
        im.visible = im.count > 0;
        im.instanceMatrix.needsUpdate = true;
        if (im.instanceColor) im.instanceColor.needsUpdate = true;
      }
    this.beams.count = nb;
    this.beams.visible = nb > 0;
    this.beams.instanceMatrix.needsUpdate = true;
  }
}
