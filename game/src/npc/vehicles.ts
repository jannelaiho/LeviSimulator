/**
 * Traffic: cars, taxis, the ski bus and snowmobiles driving the road network on the right-hand lane,
 * with always-on headlights (and light pools on the snow at night). They brake for pedestrians,
 * the player, reindeer and each other.
 */
import * as THREE from "three";
import { mergeParts, paintMaterial, placedWheelParts, roleClass, vehicleLighting, vehicleShape, VMAT, type ShapeKind, type VPart } from "../drive/vehicleLook";
import type { RoadKind, World } from "../types";
import { seatedPose } from "./anim";
import { lodFor, unseen, type Body, type Ctx } from "./common";
import { makeLook } from "./look";
import { newPose, type Look } from "./rig";
import { RoadNet, type Cursor } from "./roads";
import { angDiff, clamp, Rng } from "./rng";

type VType = 0 | 1 | 2 | 3 | 4 | 5 | 6; // car, taxi, bus, snowmobile, snowplough truck, piste groomer, police van
const NTYPES = 7;
const CAP = [34, 8, 4, 10, 2, 6, 2];
const MAX_VEHICLES = 36;
const MAX_GROOMERS = 5;
const SPAWN_R = 500;
const DESPAWN_R = 640; // past the 600 m draw distance
const LEN = [4.4, 4.6, 12, 2.9, 8, 6.5, 5.2];
const TRAFFIC_WID = [1.8, 1.85, 2.55, 1.1, 2.5, 4.2, 2.0]; // (deer) widths, as sim/carPhysics NPC_WID
/** a piste centreline, ordered downhill (x,z pairs, 4 m apart) */
export interface RunLine {
  pts: Float32Array;
  n: number;
  cx: number;
  cz: number;
  rad: number;
}

/**
 * (vehicles) [paint (tinted), fixed (untinted), lights (unlit), shiny (glass / chrome, env-mapped)] per type, built from the
 * shared shapes in src/drive/vehicleLook.ts; vehicles face -z.
 */
const SHAPES: ShapeKind[] = ["car", "taxi", "bus", "snowmobile", "plow", "snowcat", "police"];
function vehicleGeos(): THREE.BufferGeometry[][] {
  return SHAPES.map((k) => {
    const sh = vehicleShape(k, 1);
    const parts = [...sh.parts, ...placedWheelParts(sh, 1)];
    const groups: VPart[][] = [[], [], [], []];
    for (const p of parts) {
      const c = roleClass(p.role);
      groups[c === "paint" ? 0 : c === "light" ? 2 : c === "shiny" ? 3 : 1].push(p);
    }
    return groups.map((g) => mergeParts(g) ?? new THREE.BufferGeometry());
  });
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

/** (deer) what reindeer see of a traffic vehicle */
export interface TrafficCar {
  readonly active: boolean;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
  readonly v: number;
  readonly type: number;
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
  /** groomers: run index and position (climbing = decreasing s) */
  run: number;
  s: number;
  /** (crash) hit by the player: sliding / spinning to a stop, hazard lights on (src/drive/crash.ts) */
  wreck?: NpcWreck | null;
}

/** (crash) A traffic car after a collision. `hold` s parked with hazards, then it drives on (or, `towed`, waits to vanish unseen). */
export interface NpcWreck {
  vx: number;
  vz: number;
  spin: number;
  hold: number;
  towed: boolean;
  /** 0..1 how bent it is (render tilts it a little) */
  dmg: number;
}

/** beacon height / offset per type (only 4, 5, 6 have beacons) */
const BEACON: Record<number, [number, number, number]> = { 4: [3.0, -2.6, 0], 5: [3.55, -0.2, 0], 6: [2.42, -1.0, 0] };

const PAINTS = ["#f2f2f2", "#111214", "#8a9099", "#b8bec6", "#2a3f66", "#7a1820", "#3a4a3a", "#c9c9c9", "#1f2a36", "#e8e8e8", "#5a1a1a", "#3c4f78"].map((h) => new THREE.Color(h));
const tmp = [0, 0, 0, 0];
const M = new THREE.Matrix4();
const Q = new THREE.Quaternion();
const E = new THREE.Euler();
const P = new THREE.Vector3();
const ONE = new THREE.Vector3(1, 1, 1);
const Mb = new THREE.Matrix4();
/** beacon instances: 16 roof beacons + (crash) 4 hazard blinkers per wrecked car */
const BEACON_CAP = 48;
const HAZ_SCALE = new THREE.Vector3(0.9, 0.55, 0.35);
const BLUE_ON = new THREE.Color(0.3, 0.5, 4), BLUE_OFF = new THREE.Color(0.05, 0.08, 0.4);
const ORANGE_ON = new THREE.Color(4, 1.6, 0.1), ORANGE_OFF = new THREE.Color(0.4, 0.15, 0.02);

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
  private groomers: Vehicle[] = [];
  private runs: RunLine[] = [];
  private beacons: THREE.InstancedMesh;
  private extras: { t: VType; m: THREE.Matrix4; color: THREE.Color }[] = [];
  private extraPool: THREE.Matrix4[] = [];
  /** the police van (one at most) */
  police: Vehicle | null = null;
  private policeLeaving = false;
  /** the police vans are driven by src/npc/police.ts (this.police is just the lead van to draw) */
  policeExternal = false;
  /** the van is on its way to the player (not driving off) */
  get policeChasing(): boolean {
    return !!this.police && !this.policeLeaving;
  }
  private sirenT = 0;
  /** called when the police van reaches the player */
  onArrest: (() => void) | null = null;
  /** honk / driver comments */
  onHonk: ((x: number, y: number, z: number, text: string) => void) | null = null;

  constructor(private world: World, seed: number) {
    this.rng = new Rng(seed);
    this.group.name = "vehicles";
    this.net = new RoadNet(world.features.roads, ["main", "street"]);
    this.snowNet = new RoadNet(world.features.roads, ["track"]);
    const geos = vehicleGeos();
    const mats = [paintMaterial(0xffffff, true), VMAT.matte, VMAT.light, VMAT.shiny]; // (vehicles)
    for (let t = 0; t < NTYPES; t++) {
      const row: THREE.InstancedMesh[] = [];
      for (let k = 0; k < 4; k++) {
        const im = new THREE.InstancedMesh(geos[t][k], mats[k], CAP[t]);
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
    this.beams = new THREE.InstancedMesh(bg, this.beamMat, MAX_VEHICLES + MAX_GROOMERS + 2);
    this.beams.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.beams.frustumCulled = false;
    this.beams.count = 0;
    this.beams.renderOrder = 2;
    this.group.add(this.beams);
    this.beacons = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.16, 0.16, 0.22, 8),
      new THREE.MeshBasicMaterial({ toneMapped: false }),
      BEACON_CAP,
    );
    this.beacons.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(BEACON_CAP * 3), 3);
    this.beacons.frustumCulled = false;
    this.beacons.count = 0;
    this.group.add(this.beacons);
    for (let i = 0; i < MAX_GROOMERS; i++) this.groomers.push(this.blankV());
    for (let i = 0; i < MAX_VEHICLES; i++) this.list.push(this.blankV());
  }

  private blankV(): Vehicle {
    return {
      active: false, x: 0, y: 0, z: 0, r: 1.6, h: 1.8, role: "driver", type: 0, cur: { r: 0, i: 0, dir: 1, t: 0 }, v: 0, vmax: 10,
      yaw: 0, pitch: 0, color: PAINTS[0], look: null, honkT: 0, stopT: 0, run: 0, s: 0,
    };
  }

  setRuns(runs: RunLine[]): void {
    this.runs = runs;
  }

  /** Draw an extra vehicle this frame (e.g. the reindeer herder's snowmobile). */
  drawExtra(t: VType, x: number, y: number, z: number, yaw: number, pitch: number, color: THREE.Color): THREE.Matrix4 {
    const m = this.extraPool[this.extras.length] ?? (this.extraPool[this.extras.length] = new THREE.Matrix4());
    E.set(pitch, yaw, 0, "YXZ");
    Q.setFromEuler(E);
    P.set(x, y, z);
    m.compose(P, Q, ONE);
    this.extras.push({ t, m, color });
    return m;
  }

  /**
   * (crash) The player hit this traffic car: it gets velocity (vx, vz) and a spin, slides to a stop, sits there
   * with hazards for `hold` seconds, then drives on — or, if `towed`, stays until nobody is looking and vanishes.
   */
  crashCar(v: Vehicle, vx: number, vz: number, spin: number, hold: number, towed: boolean, dmg: number): void {
    const w = v.wreck;
    if (w) {
      w.vx += vx;
      w.vz += vz;
      w.spin += spin;
      w.hold = Math.max(w.hold, hold);
      w.towed ||= towed;
      w.dmg = Math.min(1, w.dmg + dmg);
    } else v.wreck = { vx, vz, spin, hold, towed, dmg: Math.min(1, dmg) };
    v.v = 0;
  }

  /** (crash) slide / spin / wait. Returns true when the car is gone (towed away). */
  private stepWreck(v: Vehicle, c: Ctx, dt: number): boolean {
    const w = v.wreck!;
    const hs = Math.hypot(w.vx, w.vz);
    // (crash) tyre friction: rolling along its length is easy, sliding sideways is not; snow off the road stops it sooner
    const mu = this.world.isOnRoad(v.x, v.z) ? 0.35 : 0.6;
    const hfx = -Math.sin(v.yaw), hfz = -Math.cos(v.yaw), hrx = Math.cos(v.yaw), hrz = -Math.sin(v.yaw);
    let vl = w.vx * hfx + w.vz * hfz, vs = w.vx * hrx + w.vz * hrz;
    const dl = mu * 9.81 * 0.8 * dt, ds = mu * 9.81 * dt; // its driver stands on the brake
    vl = Math.abs(vl) <= dl ? 0 : vl - Math.sign(vl) * dl;
    vs = Math.abs(vs) <= ds ? 0 : vs - Math.sign(vs) * ds;
    w.vx = hfx * vl + hrx * vs;
    w.vz = hfz * vl + hrz * vs;
    v.x += w.vx * dt;
    v.z += w.vz * dt;
    v.yaw += w.spin * dt;
    const dw = ((mu * 9.81 * 1.6) / (LEN[v.type] / 2)) * dt;
    w.spin = Math.abs(w.spin) <= dw ? 0 : w.spin - Math.sign(w.spin) * dw;
    v.v = 0;
    const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw);
    const half = LEN[v.type] / 2;
    const fy = this.world.heightAt(v.x + fx * half, v.z + fz * half), by = this.world.heightAt(v.x - fx * half, v.z - fz * half);
    v.y = (fy + by) / 2;
    v.pitch = Math.atan2(fy - by, half * 2);
    if (hs < 0.2) w.hold -= dt;
    if (w.hold <= 0) {
      if (w.towed) {
        if (unseen(c, v.x, v.y, v.z, 600)) {
          v.active = false;
          v.wreck = null;
          return true;
        }
      } else {
        v.wreck = null; // back to the lane and off it goes
        v.v = 0;
      }
    }
    c.bodies.push(v);
    return false;
  }

  get groomerCount(): number {
    return this.groomers.filter((g) => g.active).length;
  }

  /** Send the police van towards (x, z). */
  callPolice(c: Ctx): void {
    if (this.police) {
      this.policeLeaving = false;
      return;
    }
    const v = this.blankV();
    const a = this.rng.next() * Math.PI * 2;
    // come in from a road ~120 m away if there is one, else from the open snow
    const cur = this.net.nearest(c.px + Math.cos(a) * 120, c.pz + Math.sin(a) * 120, 80);
    if (cur) {
      this.net.sample(cur, tmp);
      v.x = tmp[0];
      v.z = tmp[1];
    } else {
      v.x = c.px + Math.cos(a) * 120;
      v.z = c.pz + Math.sin(a) * 120;
    }
    v.type = 6;
    v.color = new THREE.Color("#f4f6f8");
    v.active = true;
    v.vmax = 7.5;
    v.r = 2;
    v.role = null;
    v.y = this.world.heightAt(v.x, v.z);
    this.police = v;
    this.policeLeaving = false;
  }
  dismissPolice(): void {
    if (this.police) this.policeLeaving = true;
  }

  private updatePolice(c: Ctx): void {
    const v = this.police;
    if (!v || this.policeExternal) return;
    const dt = c.dt;
    const dx = c.px - v.x, dz = c.pz - v.z;
    const d = Math.hypot(dx, dz);
    if (this.policeLeaving) {
      v.v = Math.min(v.vmax * 1.4, v.v + 3 * dt);
      v.yaw += angDiff(v.yaw, Math.atan2(dx, dz)) * Math.min(1, dt * 2);
      if (d > 220) this.police = null;
    } else {
      v.yaw += angDiff(v.yaw, Math.atan2(-dx, -dz)) * Math.min(1, dt * 2.5);
      const want = d > 6 ? v.vmax : 0;
      v.v += clamp(want - v.v, -8 * dt, 3 * dt);
      if (d < 4.5 && c.pmode !== "inside") {
        this.onArrest?.();
        this.policeLeaving = true;
      }
      this.sirenT -= dt;
      if (this.sirenT <= 0 && d < 120) {
        this.sirenT = 3;
        c.say("NII-NAU NII-NAU!", v.x, v.y + 3.2, v.z, true);
      }
    }
    if (!this.police) return;
    v.x += -Math.sin(v.yaw) * v.v * dt;
    v.z += -Math.cos(v.yaw) * v.v * dt;
    const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw);
    const fy = this.world.heightAt(v.x + fx * 2.5, v.z + fz * 2.5), by = this.world.heightAt(v.x - fx * 2.5, v.z - fz * 2.5);
    v.y = (fy + by) / 2;
    v.pitch = Math.atan2(fy - by, 5);
  }

  /** Snowcats crawl up the pistes in the evening and night, grooming. */
  private updateGroomers(c: Ctx): void {
    const h = ((c.hour % 24) + 24) % 24;
    const on = (h >= 17 || h < 8) && this.runs.length > 0;
    const target = on ? Math.round(MAX_GROOMERS * c.budget) : 0;
    let n = 0;
    for (const g of this.groomers) if (g.active) n++;
    const dt = c.dt;
    for (const g of this.groomers) {
      if (!g.active) {
        if (n >= target) continue;
        // spawn near the bottom half of a run close to the player
        for (let tries = 0; tries < 8; tries++) {
          const ri = this.rng.int(this.runs.length);
          const run = this.runs[ri];
          if (Math.hypot(run.cx - c.px, run.cz - c.pz) > 700 + run.rad) continue;
          g.run = ri;
          g.s = (run.n - 1) * 4 * this.rng.range(0.3, 1);
          g.type = 5;
          g.color = new THREE.Color(this.rng.chance(0.7) ? "#c8141e" : "#f0f0f0");
          g.active = true;
          g.v = this.rng.range(2, 3.2);
          g.role = null;
          g.r = 3;
          g.x = run.cx; // placed properly on the next update
          g.z = run.cz;
          n++;
          break;
        }
        continue;
      }
      const run = this.runs[g.run];
      g.s -= g.v * dt;
      if (g.s <= 0 || n > target || Math.hypot(run.cx - c.px, run.cz - c.pz) > 800 + run.rad) {
        g.active = false;
        n--;
        continue;
      }
      let f = g.s / 4;
      f = clamp(f, 0, run.n - 1.001);
      const i = Math.floor(f), t = f - i;
      const p = run.pts;
      const x = p[i * 2] + (p[i * 2 + 2] - p[i * 2]) * t, z = p[i * 2 + 1] + (p[i * 2 + 3] - p[i * 2 + 1]) * t;
      // climbing: facing up the run (towards decreasing s)
      const yaw = Math.atan2(p[i * 2 + 2] - p[i * 2], p[i * 2 + 3] - p[i * 2 + 1]);
      g.x = x + Math.cos(g.run) * 4;
      g.z = z;
      g.yaw += angDiff(g.yaw, yaw) * Math.min(1, dt * 1.5);
      const fx = -Math.sin(g.yaw), fz = -Math.cos(g.yaw);
      const fy = this.world.heightAt(g.x + fx * 2.5, g.z + fz * 2.5), by = this.world.heightAt(g.x - fx * 2.5, g.z - fz * 2.5);
      g.y = Math.max(fy, by) - 0.2;
      g.pitch = Math.atan2(fy - by, 5);
      c.bodies.push(g);
      c.obstacles.push(g.x, g.z);
    }
  }

  get activeCount(): number {
    return this.list.filter((v) => v.active).length;
  }

  /** (deer) A moving traffic vehicle whose front half overlaps a body of radius r at (x, z) (src/npc/reindeer.ts). The live object. */
  trafficAt(x: number, z: number, r: number): TrafficCar | null {
    for (const v of this.list) {
      if (!v.active || v.wreck || v.v < 2) continue;
      const dx = x - v.x, dz = z - v.z;
      if (Math.abs(dx) > 9 || Math.abs(dz) > 9) continue;
      const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw);
      const along = dx * fx + dz * fz, side = Math.abs(dx * -fz + dz * fx);
      if (along > 0 && along < LEN[v.type] / 2 + r && side < TRAFFIC_WID[v.type] / 2 + r * 0.6) return v;
    }
    return null;
  }
  /** (deer) length / width of a traffic vehicle type */
  static dims(type: number): [number, number] {
    return [LEN[type] ?? 4.4, TRAFFIC_WID[type] ?? 1.8];
  }

  private lane(v: Vehicle): number {
    const road = (v.type === 3 ? this.snowNet : this.net).roads[v.cur.r];
    return v.type === 3 ? 0.5 : Math.max(1.4, road.width / 4);
  }

  private spawn(v: Vehicle, c: Ctx, initial: boolean): boolean {
    const r = this.rng;
    const roll = r.next();
    const plows = this.list.filter((q) => q.active && q.type === 4).length;
    const type: VType = roll < 0.06 ? 2 : roll < 0.2 ? 1 : roll < 0.28 ? 3 : roll < 0.31 && plows < 1 ? 4 : 0;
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
      if (type !== 3 && road.kind !== "main" && (type === 4 || r.chance(0.5))) continue; // prefer main roads
      const cur = net.cursorAt(s, r);
      net.sample(cur, tmp);
      const d = Math.hypot(tmp[0] - c.px, tmp[1] - c.pz);
      if (d > SPAWN_R || (!initial && (d < 150 || !unseen(c, tmp[0], this.world.heightAt(tmp[0], tmp[1]), tmp[1], 600)))) continue;
      v.type = type;
      v.cur = cur;
      v.vmax = type === 3 ? r.range(7, 12) : road.kind === "main" ? r.range(11, 15) : r.range(6, 9);
      if (type === 2) v.vmax *= 0.8;
      if (type === 4) v.vmax = 7;
      v.v = v.vmax * 0.8;
      v.color = type === 1 ? PAINTS[r.chance(0.5) ? 1 : 0] : type === 2 ? new THREE.Color(r.chance(0.5) ? "#1f5fbf" : "#e7e7e7") : type === 4 ? new THREE.Color("#ff7a00") : type === 3 ? new THREE.Color(r.pick(["#d01818", "#1a1a1a", "#f2c400", "#1e7d32", "#1747a6"])) : r.pick(PAINTS);
      v.look = type === 3 ? makeLook(r, "local") : null;
      if (v.look) v.look.hatType = 1;
      v.x = tmp[0] - tmp[3] * 2;
      v.z = tmp[1] + tmp[2] * 2;
      v.y = this.world.heightAt(v.x, v.z);
      v.yaw = Math.atan2(-tmp[2], -tmp[3]);
      v.r = type === 2 || type === 4 ? 2.5 : type === 3 ? 1.0 : 1.6;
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
    const target = Math.round(MAX_VEHICLES * traffic * roadDensity * c.budget);
    this.updateGroomers(c);
    this.updatePolice(c);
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
      if (d > DESPAWN_R || (active > target + 3 && d > 250 && unseen(c, v.x, v.y, v.z, 600))) {
        v.active = false;
        active--;
        continue;
      }
      if (v.wreck) {
        if (this.stepWreck(v, c, dt)) active--;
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
      if (this.police) check(this.police.x, this.police.z, 2);
      for (const o of this.list) if (o !== v && o.active) check(o.x - fx * LEN[o.type] * 0.5, o.z - fz * LEN[o.type] * 0.5, 1.4);
      const want = Math.min(v.vmax, Math.max(0, (free - 3) * 0.9));
      const acc = want < v.v ? 6 : 2;
      v.v += clamp(want - v.v, -acc * dt, acc * dt);
      if (v.v < 0.3 && free < 10) {
        v.stopT += dt;
        if (v.stopT > 6 && v.honkT <= 0 && this.onHonk && d < 60) {
          v.honkT = 12;
          this.onHonk(v.x, v.y + 2, v.z, v.type === 4 ? "Out of the way, I'm plowing here!" : this.rng.pick(["TÖÖT!", "Poro! Again!", "*honk honk*", "Liiku nyt! (Move it!)", "Perkele…"]));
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
    const counts = [0, 0, 0, 0, 0, 0, 0];
    let nb = 0;
    let nbc = 0;
    const flash = Math.floor(c.time * 5) % 2;
    const beacon = (m: THREE.Matrix4, t: number, i: number) => {
      const b = BEACON[t];
      if (!b || nbc >= BEACON_CAP) return;
      const on = (flash + i) % 2 === 0;
      Mb.makeTranslation(t === 6 ? (i ? 0.5 : -0.5) : 0, b[0], b[1]).scale(new THREE.Vector3(on ? 1.15 : 0.8, 1, on ? 1.15 : 0.8));
      Mb.premultiply(m);
      this.beacons.setMatrixAt(nbc, Mb);
      this.beacons.setColorAt(nbc++, t === 6 ? (on ? BLUE_ON : BLUE_OFF) : on ? ORANGE_ON : ORANGE_OFF);
    };
    const h = ((c.hour % 24) + 24) % 24;
    const dark = clamp(Math.abs(h - 12) / 2.5 - 0.3, 0, 1);
    vehicleLighting(dark); // (vehicles) reflections fade / lamps bloom at night
    this.beamMat.opacity = 0.55 * dark;
    const all = this.police ? [...this.list, ...this.groomers, this.police] : [...this.list, ...this.groomers];
    for (const v of all) {
      if (!v.active) continue;
      if (lodFor(c, v.x, v.y, v.z, v.type === 5 ? 900 : 600) < 0 && Math.hypot(v.x - c.cam.x, v.z - c.cam.z) > 40) continue;
      const t = v.type;
      E.set(v.pitch, v.yaw, v.wreck ? v.wreck.dmg * 0.05 : 0, "YXZ"); // (crash) a wrecked car sits a bit crooked
      Q.setFromEuler(E);
      P.set(v.x, v.y, v.z);
      M.compose(P, Q, ONE);
      const i = counts[t]++;
      if (i >= CAP[t]) continue;
      for (let k = 0; k < 4; k++) this.meshes[t][k].setMatrixAt(i, M);
      this.meshes[t][0].setColorAt(i, v.color);
      if (v.wreck) {
        // (crash) hazard lights: four orange blinkers at the corners
        const on = Math.floor(c.time * 2.4) % 2 === 0;
        const hl = LEN[t] / 2 + 0.02;
        for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
          if (nbc >= BEACON_CAP) break;
          Mb.makeTranslation(sx * 0.72, 0.8, sz * hl).scale(HAZ_SCALE);
          Mb.premultiply(M);
          this.beacons.setMatrixAt(nbc, Mb);
          this.beacons.setColorAt(nbc++, on ? ORANGE_ON : ORANGE_OFF);
        }
      }
      if (dark > 0 && nb < MAX_VEHICLES + MAX_GROOMERS + 2) {
        Mb.copy(M);
        if (t === 2 || t === 4) Mb.multiply(new THREE.Matrix4().makeTranslation(0, 0, -3.8));
        if (t === 5) Mb.multiply(new THREE.Matrix4().makeTranslation(0, 0, -1.5).scale(new THREE.Vector3(1.6, 1, 1.3)));
        this.beams.setMatrixAt(nb++, Mb);
      }
      beacon(M, t, 0);
      if (t === 6) beacon(M, t, 1);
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
    for (const e of this.extras) {
      const i = counts[e.t]++;
      if (i >= CAP[e.t]) continue;
      for (let k = 0; k < 4; k++) this.meshes[e.t][k].setMatrixAt(i, e.m);
      this.meshes[e.t][0].setColorAt(i, e.color);
      if (e.t === 6) {
        beacon(e.m, 6, 0);
        beacon(e.m, 6, 1);
      }
    }
    this.extras.length = 0;
    this.beacons.count = nbc;
    this.beacons.visible = nbc > 0;
    this.beacons.instanceMatrix.needsUpdate = true;
    if (this.beacons.instanceColor) this.beacons.instanceColor.needsUpdate = true;
    for (let t = 0; t < NTYPES; t++)
      for (let k = 0; k < 4; k++) {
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
