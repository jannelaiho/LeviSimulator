/**
 * Reindeer (poro): small herds grazing near roads and the forest edge. Now and then one wanders onto
 * a road near the player and just stands there, blocking traffic, as reindeer do.
 */
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { World } from "../types";
import { seatedPose } from "./anim";
import { lodFor, type Body, type Ctx } from "./common";
import { makeLook } from "./look";
import { newPose, type Look } from "./rig";
import type { Vehicles } from "./vehicles";
import { RoadNet } from "./roads";
import { angDiff, clamp, Rng } from "./rng";

const MAX_DEER = 36;
const HERDS = 4;
const HERDER = 4; // herd index of the herder's group
const VILLAGE = { x: -1450, z: -1800, r: 380 };

function prep(g: THREE.BufferGeometry, c: THREE.ColorRepresentation): THREE.BufferGeometry {
  for (const k of Object.keys(g.attributes)) if (k !== "position" && k !== "normal") g.deleteAttribute(k);
  const col = new THREE.Color(c);
  const n = g.getAttribute("position").count;
  const a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) a.set([col.r, col.g, col.b], i * 3);
  g.setAttribute("color", new THREE.BufferAttribute(a, 3));
  return g.index ? g.toNonIndexed() : g;
}
function merge(gs: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const m = mergeGeometries(gs, false);
  if (!m) throw new Error("reindeer merge failed");
  return m;
}

/** body (origin at ground below the body centre), faces -z */
function bodyGeo(): THREE.BufferGeometry {
  const BROWN = 0x6b5847, BELLY = 0xd9d0c4, DARK = 0x3a2f27;
  const torso = prep(new THREE.CapsuleGeometry(0.3, 0.85, 4, 10), BROWN).rotateX(Math.PI / 2).scale(1, 1.1, 1).translate(0, 1.0, 0);
  const belly = prep(new THREE.CapsuleGeometry(0.24, 0.7, 3, 8), BELLY).rotateX(Math.PI / 2).translate(0, 0.85, 0);
  const rump = prep(new THREE.SphereGeometry(0.2, 8, 6), BELLY).translate(0, 1.02, 0.62);
  const tail = prep(new THREE.ConeGeometry(0.06, 0.14, 5), BELLY).rotateX(-2.4).translate(0, 1.12, 0.74);
  const chest = prep(new THREE.SphereGeometry(0.3, 8, 6), DARK).scale(0.9, 1.05, 0.8).translate(0, 1.0, -0.48);
  return merge([torso, belly, rump, tail, chest]);
}
/** neck + head + antlers; origin = pivot at the shoulders */
function headGeo(): THREE.BufferGeometry {
  const MANE = 0xe6ddd0, HEAD = 0x5e4c3e, NOSE = 0x2a221d, ANT = 0x8a7458;
  const neck = prep(new THREE.CylinderGeometry(0.13, 0.19, 0.6, 8), MANE).rotateX(-0.75).translate(0, 0.2, -0.22);
  const mane = prep(new THREE.SphereGeometry(0.17, 8, 6), MANE).scale(0.9, 1.2, 1).translate(0, -0.02, -0.18);
  const head = prep(new THREE.CapsuleGeometry(0.1, 0.26, 3, 8), HEAD).rotateX(Math.PI / 2 + 0.35).translate(0, 0.42, -0.55);
  const nose = prep(new THREE.SphereGeometry(0.075, 6, 5), NOSE).translate(0, 0.33, -0.72);
  const earL = prep(new THREE.ConeGeometry(0.04, 0.12, 4), HEAD).rotateZ(1.2).translate(-0.12, 0.52, -0.45);
  const earR = prep(new THREE.ConeGeometry(0.04, 0.12, 4), HEAD).rotateZ(-1.2).translate(0.12, 0.52, -0.45);
  const parts = [neck, mane, head, nose, earL, earR];
  // antlers: a main beam per side curving back and up, with a few tines
  for (const s of [-1, 1]) {
    const beam = (len: number, rx: number, rz: number, x: number, y: number, z: number, r = 0.022) =>
      prep(new THREE.CylinderGeometry(r * 0.7, r, len, 5), ANT).translate(0, len / 2, 0).rotateX(rx).rotateZ(rz).translate(x, y, z);
    parts.push(beam(0.45, 0.5, s * -0.5, s * 0.07, 0.5, -0.45));
    parts.push(beam(0.4, -0.3, s * -0.25, s * 0.26, 0.86, -0.25, 0.018));
    parts.push(beam(0.25, -1.0, s * -0.1, s * 0.18, 0.72, -0.35, 0.014));
    parts.push(beam(0.22, 0.4, s * -1.0, s * 0.3, 1.1, -0.38, 0.012));
    parts.push(beam(0.2, -0.6, s * 0.3, s * 0.34, 1.12, -0.36, 0.012));
  }
  return merge(parts);
}
function legGeo(): THREE.BufferGeometry {
  const leg = prep(new THREE.CylinderGeometry(0.06, 0.04, 0.78, 6), 0x5a4a3c).translate(0, -0.39, 0);
  const hoof = prep(new THREE.CylinderGeometry(0.06, 0.07, 0.08, 6), 0xd8d2c8).translate(0, -0.79, 0);
  return merge([leg, hoof]);
}

interface Deer extends Body {
  active: boolean;
  herd: number;
  yaw: number;
  v: number;
  phase: number;
  graze: number;
  /** behaviour timer */
  t: number;
  walking: boolean;
  tint: THREE.Color;
  /** road-block target */
  blocker: boolean;
  bx: number;
  bz: number;
  blockT: number;
  scale: number;
}

const TINTS = [new THREE.Color(1, 1, 1), new THREE.Color(0.85, 0.85, 0.85), new THREE.Color(1.15, 1.1, 1.05), new THREE.Color(0.7, 0.68, 0.66), new THREE.Color(1.5, 1.5, 1.5)];
const M = new THREE.Matrix4();
const Mh = new THREE.Matrix4();
const T = new THREE.Matrix4();
const E = new THREE.Euler();
const Q = new THREE.Quaternion();
const P = new THREE.Vector3();
const S = new THREE.Vector3();

export class Reindeer {
  readonly group = new THREE.Group();
  private deer: Deer[] = [];
  private body: THREE.InstancedMesh;
  private head: THREE.InstancedMesh;
  private legs: THREE.InstancedMesh;
  private rng: Rng;
  private net: RoadNet;
  private segs: number[] = [];
  private herdX: number[] = [];
  private herdZ: number[] = [];
  private blockCooldown = 20;

  constructor(private world: World, seed: number) {
    this.rng = new Rng(seed);
    this.group.name = "reindeer";
    this.net = new RoadNet(world.features.roads, ["main", "street", "track", "service"]);
    const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    const mk = (g: THREE.BufferGeometry, n: number) => {
      const im = new THREE.InstancedMesh(g, mat, n);
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
      im.frustumCulled = false;
      im.count = 0;
      this.group.add(im);
      return im;
    };
    this.body = mk(bodyGeo(), MAX_DEER);
    this.head = mk(headGeo(), MAX_DEER);
    this.legs = mk(legGeo(), MAX_DEER * 4);
    for (let i = 0; i < MAX_DEER; i++)
      this.deer.push({
        active: false, x: 0, y: 0, z: 0, r: 0.8, h: 2.0, role: "reindeer", herd: 0, yaw: 0, v: 0, phase: 0, graze: 0, t: 0,
        walking: false, tint: TINTS[0], blocker: false, bx: 0, bz: 0, blockT: 0, scale: 1, kind: "deer", fight: null, friends: null,
      });
  }

  get activeCount(): number {
    return this.deer.filter((d) => d.active).length;
  }

  vehicles: Vehicles | null = null;
  private herder: { active: boolean; x: number; y: number; z: number; yaw: number; ang: number; cx: number; cz: number; look: Look; color: THREE.Color } = {
    active: false, x: 0, y: 0, z: 0, yaw: 0, ang: 0, cx: 0, cz: 0, look: makeLook(new Rng(9), "local"), color: new THREE.Color("#c81818"),
  };
  private herderPose = newPose();

  private spawnHerder(c: Ctx): void {
    const r = this.rng;
    for (let tries = 0; tries < 10; tries++) {
      const a = r.next() * Math.PI * 2;
      const x = VILLAGE.x + Math.cos(a) * r.range(450, 650), z = VILLAGE.z + Math.sin(a) * r.range(450, 650);
      if (Math.hypot(x - c.px, z - c.pz) > 480 || this.world.pisteAt(x, z)) continue;
      const h = this.herder;
      h.active = true;
      h.cx = x;
      h.cz = z;
      h.ang = r.next() * 6.28;
      h.x = x;
      h.z = z;
      h.look = makeLook(r, "local");
      h.look.hatType = 2;
      this.herdX[HERDER] = x;
      this.herdZ[HERDER] = z;
      this.placeHerd(HERDER, x, z, 4 + r.int(4));
      return;
    }
  }

  private placeHerd(herd: number, cx: number, cz: number, n: number): void {
    const r = this.rng;
    for (let k = 0; k < n; k++) {
      const d = this.deer.find((q) => !q.active);
      if (!d) return;
      d.active = true;
      d.herd = herd;
      d.x = cx + r.range(-7, 7);
      d.z = cz + r.range(-7, 7);
      d.y = this.world.heightAt(d.x, d.z);
      d.yaw = r.next() * 6.28;
      d.v = 0;
      d.t = r.range(1, 6);
      d.walking = false;
      d.graze = r.next();
      d.phase = r.next() * 6;
      d.tint = r.pick(TINTS);
      d.blocker = false;
      d.fight = null;
      d.scale = r.range(0.85, 1.05) * (k === n - 1 && n > 2 ? 0.7 : 1); // a calf
    }
  }

  private spawnHerd(c: Ctx, herd: number): void {
    const r = this.rng;
    this.net.segmentsNear(c.px, c.pz, 420, this.segs);
    for (let tries = 0; tries < 12; tries++) {
      if (!this.segs.length) return;
      const s = this.segs[r.int(this.segs.length)];
      const x0 = this.net.segX[s], z0 = this.net.segZ[s];
      const dp = Math.hypot(x0 - c.px, z0 - c.pz);
      if (dp < 140 || dp > 420) continue;
      if (Math.hypot(x0 - VILLAGE.x, z0 - VILLAGE.z) < VILLAGE.r) continue;
      if (this.world.pisteAt(x0, z0)) continue;
      const side = r.chance(0.5) ? 1 : -1;
      const ang = r.next() * 6.28;
      const cx = x0 + Math.cos(ang) * 12 * side, cz = z0 + Math.sin(ang) * 12 * side;
      this.herdX[herd] = cx;
      this.herdZ[herd] = cz;
      this.placeHerd(herd, cx, cz, 3 + r.int(5));
      return;
    }
  }

  update(c: Ctx): void {
    const dt = c.dt;
    // keep up to 3 herds around the player
    const herds = new Set<number>();
    for (const d of this.deer) {
      if (!d.active) continue;
      if (Math.hypot(d.x - c.px, d.z - c.pz) > 560) {
        d.active = false;
        d.fight = null;
      } else herds.add(d.herd);
    }
    // the herder circles slowly on his snowmobile; his herd follows
    const H = this.herder;
    if (H.active) {
      if (Math.hypot(H.x - c.px, H.z - c.pz) > 600) {
        H.active = false;
        for (const d of this.deer) if (d.herd === HERDER) d.active = false;
      } else {
        H.ang += dt * 0.025;
        const tx = H.cx + Math.cos(H.ang) * 40, tz = H.cz + Math.sin(H.ang) * 40;
        const mx = tx - H.x, mz = tz - H.z;
        if (Math.hypot(mx, mz) > 0.01) H.yaw += angDiff(H.yaw, Math.atan2(-mx, -mz)) * Math.min(1, dt * 2);
        H.x += mx * Math.min(1, dt * 0.8);
        H.z += mz * Math.min(1, dt * 0.8);
        H.y = this.world.heightAt(H.x, H.z);
        this.herdX[HERDER] = H.x + Math.sin(H.yaw) * 9;
        this.herdZ[HERDER] = H.z + Math.cos(H.yaw) * 9;
      }
    } else if (Math.hypot(c.px - VILLAGE.x, c.pz - VILLAGE.z) < 1000) this.spawnHerder(c);
    if (herds.size < HERDS + (H.active ? 1 : 0)) {
      for (let h = 0; h < HERDS; h++)
        if (!herds.has(h)) {
          this.spawnHerd(c, h);
          break;
        }
    }
    // occasionally send one onto a road near the player
    this.blockCooldown -= dt;
    if (this.blockCooldown <= 0) {
      this.blockCooldown = this.rng.range(50, 110);
      const segs = this.net.segmentsNear(c.px, c.pz, 200, this.segs);
      const mains = segs.filter((s) => {
        const k = this.net.roads[this.net.segR[s]].kind;
        const d = Math.hypot(this.net.segX[s] - c.px, this.net.segZ[s] - c.pz);
        return (k === "main" || k === "street") && d > 40;
      });
      const d = this.deer.find((q) => q.active && !q.blocker && Math.hypot(q.x - c.px, q.z - c.pz) < 450) ?? null;
      if (mains.length && d) {
        const s = mains[this.rng.int(mains.length)];
        d.blocker = true;
        d.bx = this.net.segX[s];
        d.bz = this.net.segZ[s];
        d.blockT = this.rng.range(45, 80);
        // teleport discreetly if far from the target and out of sight
        if (Math.hypot(d.x - d.bx, d.z - d.bz) > 60) {
          d.x = d.bx + this.rng.range(-25, 25);
          d.z = d.bz + this.rng.range(-25, 25);
        }
      }
    }
    for (const d of this.deer) {
      if (!d.active) continue;
      if (d.fight) {
        // charging / fleeing (moved by the brawl system)
        d.v = 6;
        d.walking = true;
        d.phase += 6 * dt * 4.2;
        d.graze += ((d.fight.mode === "charge" ? 0.55 : 0) - d.graze) * Math.min(1, dt * 4);
        c.bodies.push(d);
        continue;
      }
      d.t -= dt;
      let tx = this.herdX[d.herd], tz = this.herdZ[d.herd];
      if (d.blocker) {
        tx = d.bx;
        tz = d.bz;
        const dist = Math.hypot(tx - d.x, tz - d.z);
        if (dist < 1.2) {
          d.walking = false;
          d.blockT -= dt;
          if (d.blockT <= 0) {
            d.blocker = false;
            this.herdX[d.herd] = d.x + this.rng.range(-30, 30);
            this.herdZ[d.herd] = d.z + this.rng.range(-30, 30);
          }
        } else {
          d.walking = true;
          d.yaw += angDiff(d.yaw, Math.atan2(-(tx - d.x), -(tz - d.z))) * Math.min(1, dt * 2);
        }
        if (d.walking) d.v = 1.1;
        c.obstacles.push(d.x, d.z);
      } else if (d.t <= 0) {
        d.t = this.rng.range(3, 10);
        d.walking = this.rng.chance(0.4);
        const far = Math.hypot(tx - d.x, tz - d.z) > 10;
        if (far) {
          d.walking = true;
          d.yaw = Math.atan2(-(tx - d.x), -(tz - d.z)) + this.rng.range(-0.5, 0.5);
        } else if (d.walking) d.yaw += this.rng.range(-1.5, 1.5);
        d.v = d.walking ? this.rng.range(0.5, 0.9) : 0;
      }
      // shy: trot away from the player when very close
      const pd = Math.hypot(d.x - c.px, d.z - c.pz);
      if (pd < 5 && !d.blocker) {
        d.walking = true;
        d.v = 2.2;
        d.yaw += angDiff(d.yaw, Math.atan2(d.x - c.px, d.z - c.pz)) * Math.min(1, dt * 4);
        d.t = 2;
      }
      if (!d.walking) d.v = Math.max(0, d.v - dt);
      d.x += -Math.sin(d.yaw) * d.v * dt;
      d.z += -Math.cos(d.yaw) * d.v * dt;
      d.y = this.world.heightAt(d.x, d.z);
      d.phase += d.v * dt * 4.2;
      d.graze += ((d.walking ? 0 : 1) - d.graze) * Math.min(1, dt * 1.2);
      c.bodies.push(d);
    }
  }

  render(c: Ctx): void {
    let n = 0;
    const H = this.herder;
    if (H.active && this.vehicles && lodFor(c, H.x, H.y, H.z, 500) >= 0) {
      const m = this.vehicles.drawExtra(3, H.x, H.y, H.z, H.yaw, 0, H.color);
      const p = this.herderPose;
      seatedPose(p, c.time, 2, false);
      p.crouch = 0.25;
      p.hipL = p.hipR = 1.2;
      p.kneeL = p.kneeR = 1.6;
      p.legOutL = p.legOutR = 0.35;
      p.shL = p.shR = 1.1;
      p.elbowL = p.elbowR = 0.6;
      p.torsoPitch = 0.25;
      p.headYaw = Math.sin(c.time * 0.4) * 0.8; // keeping an eye on the herd
      P.set(0, 0, 0.45).applyMatrix4(m);
      c.batch.add(P.x, P.y, P.z, H.yaw, p, H.look, lodFor(c, H.x, H.y, H.z, 500));
    }
    for (const d of this.deer) {
      if (!d.active) continue;
      if (lodFor(c, d.x, d.y, d.z, 500) < 0) continue;
      const fx = -Math.sin(d.yaw), fz = -Math.cos(d.yaw);
      const pitch = Math.atan2(this.world.heightAt(d.x + fx, d.z + fz) - this.world.heightAt(d.x - fx, d.z - fz), 2);
      E.set(clamp(pitch, -0.4, 0.4), d.yaw, 0, "YXZ");
      Q.setFromEuler(E);
      P.set(d.x, d.y + Math.abs(Math.sin(d.phase)) * 0.02 * d.v, d.z);
      S.setScalar(d.scale);
      M.compose(P, Q, S);
      this.body.setMatrixAt(n, M);
      this.body.setColorAt(n, d.tint);
      // head: grazing lowers it, idle looks around
      const look = Math.sin(c.time * 0.4 + d.phase) * 0.5 * (1 - d.graze);
      const chew = Math.sin(c.time * 6 + d.phase) * 0.03 * d.graze;
      E.set(-1.15 * d.graze + chew + Math.sin(d.phase * 2) * 0.05, look, 0, "YXZ");
      T.makeRotationFromEuler(E).setPosition(0, 1.12, -0.55);
      Mh.multiplyMatrices(M, T);
      this.head.setMatrixAt(n, Mh);
      this.head.setColorAt(n, d.tint);
      for (let k = 0; k < 4; k++) {
        const front = k < 2;
        const side = k % 2 ? 1 : -1;
        const ph = d.phase + (front ? 0 : Math.PI) + (side > 0 ? Math.PI : 0);
        const swing = Math.sin(ph) * 0.45 * Math.min(1, d.v);
        T.makeRotationX(swing).setPosition(side * 0.17, 0.82, front ? -0.45 : 0.5);
        Mh.multiplyMatrices(M, T);
        this.legs.setMatrixAt(n * 4 + k, Mh);
        this.legs.setColorAt(n * 4 + k, d.tint);
      }
      n++;
    }
    for (const im of [this.body, this.head]) {
      im.count = n;
      im.instanceMatrix.needsUpdate = true;
      im.instanceColor!.needsUpdate = true;
    }
    this.legs.count = n * 4;
    this.legs.instanceMatrix.needsUpdate = true;
    this.legs.instanceColor!.needsUpdate = true;
  }
}
