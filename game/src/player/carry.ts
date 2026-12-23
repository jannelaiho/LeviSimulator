import * as THREE from "three";
import type { GroundItem, SimState } from "../sim";
import type { Avatar } from "./avatar";
import { lyingAt } from "../world/drawnRoofs";
import { FARM, MOUTH, newArmFrame, newBodyFrame, placeArm, placeFigure } from "../npc/skeleton";
import { CHARACTER_BODY_ENABLED } from "../flags";
import { audio } from "../audio";
import { cueBend, type Reached } from "../hands/cue";
import { BEND_GRIP_S } from "../hands/timing";
import { drinkModel, skiModel } from "./propModels";
import type { World } from "../types";

const EXHALE = CHARACTER_BODY_ENABLED ? MOUTH : new THREE.Vector3(0, 0.12, -0.14);
const DRAG_T = 1.6;
const BY_HAND_M = 2.5;

const _e = new THREE.Euler();
const _t = new THREE.Matrix4();
const _s = new THREE.Vector3();
const BODY = newBodyFrame(),
  ARM = newArmFrame();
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
  private readonly late: { o: THREE.Object3D; reached: Reached; puts: number | null }[] = [];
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

  constructor(
    scene: THREE.Scene,
    private world: World,
    private avatar: Avatar,
  ) {
    this.group.name = "carried-items";
    scene.add(this.group);
    const paper = new THREE.Mesh(new THREE.CylinderGeometry(0.009, 0.009, 0.075, 6).rotateX(Math.PI / 2), new THREE.MeshLambertMaterial({ color: "#f4f1ea" }));
    paper.position.z = -0.045;
    const filter = new THREE.Mesh(
      new THREE.CylinderGeometry(0.0095, 0.0095, 0.025, 6).rotateX(Math.PI / 2),
      new THREE.MeshLambertMaterial({ color: "#d08a3a" }),
    );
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

  update(s: SimState, dt: number, time: number): void {
    const c = s.carry;
    const p = s.player;
    const av = this.avatar;
    const dr = c && c.dragT > 0 ? Math.sin(Math.PI * Math.min(1, (1 - c.dragT / DRAG_T) * 1.7)) : 0;
    av.hold.cup = !!c?.hand && p.mode !== "drive";
    av.hold.smoke = !!c?.smoke && p.mode !== "drive";
    av.hold.drag = Math.max(0, dr);

    if (s !== this.stateRef) {
      this.stateRef = s;
      this.seen.sip = -1;
      this.seen.ground = "";
      this.flySeq = c?.fly?.seq ?? 0;
      for (const [, o] of this.items) this.group.remove(o);
      this.items.clear();
      this.silentGround = true;
    }
    this.sounds(s);
    this.stepLate();
    this.syncGround(s);
    this.updateFly(s, dt);

    const showCig = av.hold.smoke && av.root.visible;
    this.cig.visible = showCig;
    if (showCig) {
      this.limbs(p.yaw);
      this.cig.matrixAutoUpdate = false;
      this.cig.matrix.copy(ARM.fore).multiply(_t.makeTranslation(0, -FARM - 0.035, -0.02));
      this.cig.matrix.decompose(this.cig.position, this.cig.quaternion, this.cig.scale);
      this.cig.matrixAutoUpdate = true;
      this.hand.set(0, 0, -0.088).applyMatrix4(this.cig.matrix);
      (this.tip.material as THREE.MeshBasicMaterial).color.setHSL(0.05, 1, 0.45 + 0.2 * dr + 0.05 * Math.sin(time * 9));
      this.mouth.copy(EXHALE).applyMatrix4(BODY.head);
      this.fwd.set(-Math.sin(p.yaw), 0, -Math.cos(p.yaw));
      this.emitAcc += dt * 7;
      while (this.emitAcc > 1) {
        this.emitAcc--;
        this.spawnPuff(
          this.hand,
          0.15 + Math.random() * 0.15,
          0.06,
          0.35,
          1.6,
          (Math.random() - 0.5) * 0.08,
          0.25 + Math.random() * 0.15,
          (Math.random() - 0.5) * 0.08,
        );
      }
      if (this.exhaleAt > 0 && c && c.dragT < this.exhaleAt) {
        this.exhaleAt = -1;
        for (let i = 0; i < 12; i++) {
          const sp = 0.6 + Math.random() * 0.7;
          this.spawnPuff(
            this.mouth,
            0.1,
            0.18,
            0.55,
            1.4 + Math.random(),
            this.fwd.x * sp + (Math.random() - 0.5) * 0.3,
            0.05 + Math.random() * 0.2,
            this.fwd.z * sp + (Math.random() - 0.5) * 0.3,
          );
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

  private limbs(yaw: number): void {
    const av = this.avatar;
    const at = av.root.position;
    const m = placeFigure(BODY, at.x, at.y, at.z, yaw, av.pose, av.look);
    placeArm(ARM, BODY.torso, m.pose, true, av.look.bulk ?? 1, m);
  }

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

  private syncGround(s: SimState): void {
    const list = s.carry?.ground ?? [];
    const key = list.map((g) => `${g.id}:${g.sips ?? ""}`).join(",");
    if (key === this.seen.ground) {
      this.silentGround = false;
      return;
    }
    const had = new Set(this.items.keys());
    const lifted = this.silentGround ? null : this.liftedNow(s);
    const lift = lifted ? cueBend("pickup", lifted.item, lifted.o.position, "glass") : null;
    if (!this.silentGround) {
      const now = new Set(list.map((g) => g.id));
      for (const g of list) if (!had.has(g.id) && g.kind === "skis") audio.play("clatter", null, { gain: 0.6 });
      for (const id of had) if (!now.has(id)) audio.play("clack", null, { gain: 0.7, delay: lift ? BEND_GRIP_S : 0 });
    }
    this.seen.ground = key;
    const settled = this.silentGround;
    this.silentGround = false;
    for (const [, o] of this.items) {
      if (lift && o === lifted?.o) this.late.push({ o, reached: lift, puts: null });
      else this.group.remove(o);
    }
    this.items.clear();
    for (const g of list) {
      const o = g.kind === "skis" ? this.skiMesh(g) : this.drinkMesh(g.item ?? "beer", g.sips ?? 0, g.total ?? 4);
      o.position.set(g.x, (g.high ? lyingAt(g.x, g.y, g.z) : this.world.heightAt(g.x, g.z)) + (g.kind === "skis" ? 0.04 : 0), g.z);
      o.rotation.y = g.yaw;
      if (g.kind === "skis") {
        const n = this.world.normalAt(g.x, g.z, new THREE.Vector3());
        o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), n).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), g.yaw));
      }
      if (g.kind === "drink" && !g.sips) {
        o.rotation.z = Math.PI / 2;
        o.position.y += 0.035;
      }
      o.visible = !(this.flyT >= 0 && this.flyId === g.id);
      if (g.kind === "drink") o.userData.drink = g.item ?? "beer";
      for (const l of this.late)
        if (l.puts === g.id) {
          l.o = o;
          o.visible = false;
        }
      if (!settled && !had.has(g.id) && s.carry?.put === g.id) {
        const reached = cueBend("putdown", g.item ?? "beer", g, "glass");
        if (reached) {
          o.visible = false;
          this.late.push({ o, reached, puts: g.id });
        }
      }
      this.items.set(g.id, o);
      this.group.add(o);
    }
  }

  private near(s: SimState, x: number, z: number): boolean {
    return Math.hypot(x - s.player.x, z - s.player.z) < BY_HAND_M;
  }

  private liftedNow(s: SimState): { o: THREE.Object3D; item: string } | null {
    const c = s.carry;
    if (!c?.hand) return null;
    for (const [id, o] of this.items)
      if (o.userData.drink === c.hand.item && !c.ground.some((g) => g.id === id) && this.near(s, o.position.x, o.position.z)) return { o, item: c.hand.item };
    return null;
  }

  private stepLate(): void {
    for (let i = this.late.length - 1; i >= 0; i--) {
      const l = this.late[i];
      if (!l.reached()) continue;
      if (l.puts !== null) l.o.visible = true;
      else this.group.remove(l.o);
      this.late.splice(i, 1);
    }
  }

  private skiMesh(g: GroundItem): THREE.Group {
    return skiModel(g.stolen?.kind ?? "normal");
  }

  private drinkMesh(item: string, sips: number, total: number): THREE.Group {
    return drinkModel(item, sips, total);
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
      const vy0 = 2;
      const drop = Math.max(0, this.flyFrom.y - this.flyTo.y);
      this.flyDur = Math.max(0.25, (vy0 + Math.sqrt(vy0 * vy0 + 2 * 9.81 * drop)) / 9.81);
      this.flyVy = vy0;
      const dx = this.flyTo.x - this.flyFrom.x,
        dz = this.flyTo.z - this.flyFrom.z;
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
