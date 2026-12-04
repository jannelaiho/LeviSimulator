/**
 * Render + input side of sim/carry.ts: the cup / cigarette in the local avatar's hands, smoke wisps and
 * exhale puffs, things lying in the snow (skis, drinks, empties), a drink flying out of your hand, sounds,
 * and the old X / Z key aliases (the Q / E actions live in src/player/builtinActions.ts).
 */
import * as THREE from "three";
import type { Command, GroundItem, SimState } from "../sim";
import type { Avatar } from "./avatar";
import type { Look, Pose } from "../npc/rig";
import { HIP_H } from "../npc/rig";
import { audio } from "../audio";
import type { World } from "../types";

// keep in sync with src/npc/rig.ts (arm / neck lengths) and sim/carry.ts (animation lengths)
const UARM = 0.29, FARM = 0.27, SHOULDER_X = 0.2, NECK_Y = 0.6;
const SIP_T = 1.3, DRAG_T = 1.6;

const _e = new THREE.Euler();
const _t = new THREE.Matrix4();
const _s = new THREE.Vector3();
const R0 = new THREE.Matrix4(), R = new THREE.Matrix4(), Pm = new THREE.Matrix4(), Tm = new THREE.Matrix4();
const Sm = new THREE.Matrix4(), Em = new THREE.Matrix4(), Hm = new THREE.Matrix4();
function loc(out: THREE.Matrix4, parent: THREE.Matrix4, tx: number, ty: number, tz: number, rx: number, ry: number, rz: number, order: THREE.EulerOrder): THREE.Matrix4 {
  _e.set(rx, ry, rz, order);
  _t.makeRotationFromEuler(_e);
  _t.elements[12] = tx;
  _t.elements[13] = ty;
  _t.elements[14] = tz;
  return out.multiplyMatrices(parent, _t);
}

const DRINK_COL: Record<string, string> = { beer: "#e0a020", lonkero: "#f3e9a0", glogi: "#7a1020", coffee: "#3b2416", water: "#cfe8ff" };

function puffTexture(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 32;
  const g = c.getContext("2d")!;
  const gr = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  gr.addColorStop(0, "rgba(235,235,240,0.9)");
  gr.addColorStop(1, "rgba(235,235,240,0)");
  g.fillStyle = gr;
  g.fillRect(0, 0, 32, 32);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

interface Puff {
  s: THREE.Sprite;
  m: THREE.SpriteMaterial;
  v: THREE.Vector3;
  age: number;
  life: number;
  size: number;
  op: number;
}

export class CarryView {
  readonly group = new THREE.Group();
  private items = new Map<number, THREE.Object3D>();
  private cig = new THREE.Group();
  private tip: THREE.Mesh;
  private flyer: THREE.Group;
  private flyT = -1;
  private flyFrom = new THREE.Vector3();
  private flyTo = new THREE.Vector3();
  private flyDur = 0.6;
  private flyVy = 2;
  private flyAxis = new THREE.Vector3(1, 0, 0);
  private flySeq = 0;
  private stateRef: SimState | null = null;
  private flyId = -1;
  private puffs: Puff[] = [];
  private puffTex = puffTexture();
  private emitAcc = 0;
  private seen = { sip: -1, drag: -1, light: -1, lit: -1, cough: -1, spill: -1, ground: "" };
  private exhaleAt = -1;
  private silentGround = true;
  private hand = new THREE.Vector3();
  private mouth = new THREE.Vector3();
  private fwd = new THREE.Vector3();

  constructor(scene: THREE.Scene, private world: World, private avatar: Avatar) {
    this.group.name = "carried-items";
    scene.add(this.group);
    // cigarette: paper + filter + glowing tip, pointing forward from the fingers
    const paper = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.075, 6).rotateX(Math.PI / 2), new THREE.MeshLambertMaterial({ color: "#f4f1ea" }));
    paper.position.z = -0.045;
    const filter = new THREE.Mesh(new THREE.CylinderGeometry(0.0095, 0.0095, 0.025, 6).rotateX(Math.PI / 2), new THREE.MeshLambertMaterial({ color: "#d08a3a" }));
    filter.position.z = 0.0;
    this.tip = new THREE.Mesh(new THREE.CylinderGeometry(0.0095, 0.0095, 0.012, 6).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: "#ff6a1a" }));
    this.tip.position.z = -0.088;
    this.cig.add(paper, filter, this.tip);
    this.cig.visible = false;
    this.group.add(this.cig);
    this.flyer = this.drinkMesh("beer", 0, 1);
    this.flyer.visible = false;
    this.group.add(this.flyer);
  }

  // ------------------------------------------------------------------ input / HUD

  /**
   * Old-key aliases (unlisted): X sip (Shift+X smoke) · Z put down / pick up. The listed keys are Q (sip / drag,
   * hold: put down / light up) and E (pick up), registered in src/player/builtinActions.ts. Returns true if used.
   */
  onKey(code: string, shift: boolean, s: SimState, commands: Command[], menuOpen: boolean): boolean {
    if (s.blackout) return false;
    if (code === "KeyX") {
      commands.push({ type: "carry", cmd: { a: "use", smoke: shift } });
      return true;
    }
    if (code === "KeyZ" && !menuOpen) {
      commands.push({ type: "carry", cmd: { a: "drop" } });
      return true;
    }
    return false;
  }

  // ------------------------------------------------------------------ frame

  update(s: SimState, dt: number, time: number): void {
    const c = s.carry;
    const p = s.player;
    const av = this.avatar;
    const sip = c && c.sipT > 0 ? Math.sin(Math.PI * Math.min(1, (1 - c.sipT / SIP_T) * 1.15)) : 0;
    const dr = c && c.dragT > 0 ? Math.sin(Math.PI * Math.min(1, (1 - c.dragT / DRAG_T) * 1.7)) : 0;
    av.hold.cup = !!c?.hand && p.mode !== "drive";
    av.hold.sip = Math.max(0, sip);
    av.hold.smoke = !!c?.smoke && p.mode !== "drive";
    av.hold.drag = Math.max(0, dr);

    if (s !== this.stateRef) {
      // new game / loaded save: resync without replaying sounds or flights
      this.stateRef = s;
      this.seen.sip = -1;
      this.seen.ground = "";
      this.flySeq = c?.fly?.seq ?? 0;
      for (const [, o] of this.items) this.group.remove(o);
      this.items.clear();
      this.silentGround = true;
    }
    this.sounds(s);
    this.syncGround(s);
    this.updateFly(s, dt);

    // cigarette in the left hand (forward kinematics over the avatar's smoothed pose)
    const showCig = av.hold.smoke && av.root.visible;
    this.cig.visible = showCig;
    if (showCig) {
      this.limbs(p.yaw);
      this.cig.matrixAutoUpdate = false;
      this.cig.matrix.copy(Em).multiply(_t.makeTranslation(0, -FARM - 0.035, -0.02));
      this.cig.matrix.decompose(this.cig.position, this.cig.quaternion, this.cig.scale);
      this.cig.matrixAutoUpdate = true;
      this.hand.set(0, 0, -0.088).applyMatrix4(this.cig.matrix);
      (this.tip.material as THREE.MeshBasicMaterial).color.setHSL(0.05, 1, 0.45 + 0.2 * dr + 0.05 * Math.sin(time * 9));
      this.mouth.set(0, 0.12, -0.14).applyMatrix4(Hm);
      this.fwd.set(-Math.sin(p.yaw), 0, -Math.cos(p.yaw));
      // wisps from the tip
      this.emitAcc += dt * 7;
      while (this.emitAcc > 1) {
        this.emitAcc--;
        this.spawnPuff(this.hand, 0.15 + Math.random() * 0.15, 0.06, 0.35, 1.6, (Math.random() - 0.5) * 0.08, 0.25 + Math.random() * 0.15, (Math.random() - 0.5) * 0.08);
      }
      // exhale shortly after the drag
      if (this.exhaleAt > 0 && c && c.dragT < this.exhaleAt) {
        this.exhaleAt = -1;
        for (let i = 0; i < 12; i++) {
          const sp = 0.6 + Math.random() * 0.7;
          this.spawnPuff(this.mouth, 0.1, 0.18, 0.55, 1.4 + Math.random(), this.fwd.x * sp + (Math.random() - 0.5) * 0.3, 0.05 + Math.random() * 0.2, this.fwd.z * sp + (Math.random() - 0.5) * 0.3);
        }
      }
    }
    for (let i = this.puffs.length - 1; i >= 0; i--) {
      const q = this.puffs[i];
      q.age += dt;
      if (q.age >= q.life) {
        this.group.remove(q.s);
        q.m.dispose();
        this.puffs.splice(i, 1);
        continue;
      }
      const u = q.age / q.life;
      q.v.multiplyScalar(1 - dt * 1.2);
      q.v.y += dt * 0.08;
      q.s.position.addScaledVector(q.v, dt);
      const sz = q.size * (1 + u * 2.5);
      q.s.scale.set(sz, sz, sz);
      q.m.opacity = q.op * (1 - u) * Math.min(1, u * 8);
    }
  }

  private spawnPuff(at: THREE.Vector3, size: number, _grow: number, op: number, life: number, vx: number, vy: number, vz: number): void {
    if (this.puffs.length > 80) return;
    const m = new THREE.SpriteMaterial({ map: this.puffTex, transparent: true, depthWrite: false, opacity: 0 });
    const sp = new THREE.Sprite(m);
    sp.position.copy(at);
    sp.scale.setScalar(size);
    this.group.add(sp);
    this.puffs.push({ s: sp, m, v: new THREE.Vector3(vx, vy, vz), age: 0, life, size, op });
  }

  /** Torso / head / left forearm frames of the avatar (same chain as CharacterBatch.add, LOD 0). */
  private limbs(yaw: number): void {
    const av = this.avatar as unknown as { pose: Pose; look: Look; root: THREE.Group };
    const pose = av.pose, look = av.look;
    const sc = look.scale ?? 1, bulk = look.bulk ?? 1, stoop = look.stoop ?? 0;
    _e.set(0, yaw, 0, "YXZ");
    R0.makeRotationFromEuler(_e);
    R0.scale(_s.set(sc, sc, sc));
    R0.elements[12] = av.root.position.x;
    R0.elements[13] = av.root.position.y + pose.rootY;
    R0.elements[14] = av.root.position.z;
    loc(R, R0, 0, 0, 0, pose.rootPitch, 0, pose.rootRoll, "XYZ");
    loc(Pm, R, 0, HIP_H - pose.crouch, 0, 0, pose.pelvisYaw, 0, "XYZ");
    loc(Tm, Pm, 0, 0.05, 0, -(pose.torsoPitch + stoop), pose.torsoYaw, pose.torsoRoll, "XZY");
    loc(Hm, Tm, 0, NECK_Y, 0, -(pose.headPitch - stoop * 0.8), pose.headYaw, 0, "YXZ");
    loc(Sm, Tm, -SHOULDER_X * bulk, 0.48, 0, pose.shL, 0, -pose.armOutL, "ZXY");
    loc(Em, Sm, 0, -UARM, 0, pose.elbowL, 0, 0, "XYZ");
  }

  // ------------------------------------------------------------------ sounds

  private sounds(s: SimState): void {
    const c = s.carry;
    const sn = this.seen;
    if (!c) return;
    const first = sn.sip < 0;
    if (!first) {
      if (c.sipSeq !== sn.sip) audio.play("gulp", null, { delay: 0.45, gain: 0.7 });
      if (c.lightSeq !== sn.light) audio.play("click", null, { gain: 0.9, pitch: 1.6 });
      if (c.litSeq !== sn.lit) audio.play("hiss", null, { delay: 0.1, gain: 0.15, pitch: 2 });
      if (c.dragSeq !== sn.drag) {
        audio.play("breath", null, { delay: 0.9, gain: 0.6 });
        this.exhaleAt = DRAG_T * 0.45;
      }
      if (c.coughSeq !== sn.cough) {
        audio.play("groan", null, { delay: 0.8, gain: 0.6, pitch: 1.8 });
        audio.play("groan", null, { delay: 1.15, gain: 0.5, pitch: 1.9 });
      }
      if (c.spillSeq !== sn.spill) audio.play("splash", null, { gain: 0.25, pitch: 1.8 });
    }
    sn.sip = c.sipSeq;
    sn.light = c.lightSeq;
    sn.lit = c.litSeq;
    sn.drag = c.dragSeq;
    sn.cough = c.coughSeq;
    sn.spill = c.spillSeq;
  }

  // ------------------------------------------------------------------ ground items

  private syncGround(s: SimState): void {
    const list = s.carry?.ground ?? [];
    const key = list.map((g) => `${g.id}:${g.sips ?? ""}`).join(",");
    if (key === this.seen.ground) return;
    const had = new Set(this.items.keys());
    if (!this.silentGround) {
      const now = new Set(list.map((g) => g.id));
      for (const g of list) if (!had.has(g.id) && g.kind === "skis") audio.play("clatter", null, { gain: 0.6 });
      for (const id of had) if (!now.has(id)) audio.play("clack", null, { gain: 0.7 });
    }
    this.seen.ground = key;
    this.silentGround = false;
    for (const [, o] of this.items) this.group.remove(o);
    this.items.clear();
    for (const g of list) {
      const o = g.kind === "skis" ? this.skiMesh(g) : this.drinkMesh(g.item ?? "beer", g.sips ?? 0, g.total ?? 4);
      o.position.set(g.x, this.world.heightAt(g.x, g.z), g.z);
      o.rotation.y = g.yaw;
      if (g.kind === "skis") {
        // skis lie flat on the slope, not level through it
        const n = this.world.normalAt(g.x, g.z, new THREE.Vector3());
        o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), n).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), g.yaw));
      }
      if (g.kind === "drink" && !g.sips) {
        o.rotation.z = Math.PI / 2; // tipped over in the snowbank
        o.position.y += 0.035;
      }
      o.visible = !(this.flyT >= 0 && this.flyId === g.id);
      this.items.set(g.id, o);
      this.group.add(o);
    }
  }

  private skiMesh(g: GroundItem): THREE.Group {
    const grp = new THREE.Group();
    const kind = g.stolen?.kind ?? "normal";
    const col = kind === "race" ? "#d8262a" : kind === "kids" ? "#ff7ac0" : kind === "board" ? "#2a2a33" : "#1d6fd1";
    const mat = new THREE.MeshLambertMaterial({ color: col });
    const len = kind === "kids" ? 0.9 : 1.7;
    if (kind === "board") {
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.03, 1.5), mat);
      b.position.y = 0.02;
      grp.add(b);
      return grp;
    }
    const dark = new THREE.MeshLambertMaterial({ color: "#222" });
    for (const sx of [-0.07, 0.07]) {
      const ski = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.025, len), mat);
      ski.position.set(sx, 0.02, 0);
      const tipM = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.025, 0.16), mat);
      tipM.position.set(sx, 0.05, -len / 2 - 0.06);
      tipM.rotation.x = 0.5;
      const binding = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.05, 0.3), dark);
      binding.position.set(sx, 0.05, 0.05);
      grp.add(ski, tipM, binding);
    }
    // a pair of poles on top
    const pole = new THREE.MeshLambertMaterial({ color: "#555" });
    for (const sx of [-0.18, 0.2]) {
      const pm = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 1.2, 5).rotateX(Math.PI / 2), pole);
      pm.position.set(sx, 0.03, 0.1);
      pm.rotation.y = sx * 0.4;
      grp.add(pm);
    }
    return grp;
  }

  private drinkMesh(item: string, sips: number, total: number): THREE.Group {
    const grp = new THREE.Group();
    const paper = item === "coffee";
    const glass = new THREE.Mesh(
      new THREE.CylinderGeometry(0.045, 0.036, 0.15, 10, 1, true),
      paper ? new THREE.MeshLambertMaterial({ color: "#f2efe6" }) : new THREE.MeshLambertMaterial({ color: "#d8eef8", transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false }),
    );
    glass.position.y = 0.075;
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.01, 10), new THREE.MeshLambertMaterial({ color: paper ? "#f2efe6" : "#d8eef8" }));
    base.position.y = 0.005;
    grp.add(glass, base);
    const f = total > 0 ? sips / total : 0;
    if (f > 0 && !paper) {
      const h = 0.13 * f;
      const liq = new THREE.Mesh(new THREE.CylinderGeometry(0.036 + 0.008 * f, 0.034, h, 10), new THREE.MeshLambertMaterial({ color: DRINK_COL[item] ?? "#e0a020" }));
      liq.position.y = 0.01 + h / 2;
      grp.add(liq);
      if (item === "beer") {
        const foam = new THREE.Mesh(new THREE.CylinderGeometry(0.044, 0.043, 0.02, 10), new THREE.MeshLambertMaterial({ color: "#fff8e8" }));
        foam.position.y = 0.01 + h + 0.01;
        grp.add(foam);
      }
    }
    grp.scale.setScalar(1.6); // readable from the chase camera
    return grp;
  }

  private updateFly(s: SimState, dt: number): void {
    const fl = s.carry?.fly;
    if (fl && fl.seq !== this.flySeq) {
      this.flySeq = fl.seq;
      const g = s.carry!.ground.find((q) => q.id === fl.id);
      if (g) {
        this.flyId = g.id;
        this.flyFrom.set(fl.x, fl.y, fl.z);
        this.flyTo.set(g.x, this.world.heightAt(g.x, g.z) + 0.05, g.z);
        this.flyT = 0;
        this.flyer.visible = true;
        const o = this.items.get(g.id);
        if (o) o.visible = false;
      }
    }
    if (this.flyT < 0) return;
    if (this.flyT === 0) {
      // ballistic: knocked up out of the hand (~2 m/s), lands on the ground item's spot
      const vy0 = 2;
      const drop = Math.max(0, this.flyFrom.y - this.flyTo.y);
      this.flyDur = Math.max(0.25, (vy0 + Math.sqrt(vy0 * vy0 + 2 * 9.81 * drop)) / 9.81);
      this.flyVy = vy0;
      const dx = this.flyTo.x - this.flyFrom.x, dz = this.flyTo.z - this.flyFrom.z;
      const d = Math.hypot(dx, dz) || 1;
      this.flyAxis.set(-dz / d, 0, dx / d);
      this.flyer.quaternion.identity();
    }
    this.flyT += dt;
    const t = Math.min(this.flyT, this.flyDur);
    const u = t / this.flyDur;
    this.flyer.position.x = this.flyFrom.x + (this.flyTo.x - this.flyFrom.x) * u;
    this.flyer.position.z = this.flyFrom.z + (this.flyTo.z - this.flyFrom.z) * u;
    this.flyer.position.y = Math.max(this.flyTo.y, this.flyFrom.y + this.flyVy * t - 4.905 * t * t);
    // tumbles end over end (the liquid sloshes out on the way)
    this.flyer.quaternion.setFromAxisAngle(this.flyAxis, t * 9);
    if (u >= 1) {
      this.flyT = -1;
      this.flyer.visible = false;
      if (this.world.isOnRoad(this.flyTo.x, this.flyTo.z)) audio.play("glass", this.flyTo, { gain: 0.6 });
      else audio.play("thump", this.flyTo, { gain: 0.25, pitch: 1.5 });
      const o = this.items.get(this.flyId);
      if (o) o.visible = true;
      this.flyId = -1;
    }
  }
}
