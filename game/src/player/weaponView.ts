/**
 * Render side of the improvised weapons (src/combat/weapons.ts, src/sim/crime.ts): little procedural
 * meshes for every weapon, the one in the local avatar's right hand (forward kinematics over the
 * avatar's smoothed pose, same chain as src/player/carry.ts), weapons lying about in the world, empty
 * cans, shovelling driveways, busking spots, and thrown snowballs / bottles (simple ballistic arcs).
 */
import * as THREE from "three";
import { WEAPONS, type WeaponId } from "../combat/weapons";
import { HIP_H, type Look, type Pose } from "../npc/rig";
import type { Avatar } from "./avatar";
import type { World } from "../types";

// keep in sync with src/npc/rig.ts
const UARM = 0.29, FARM = 0.27, SHOULDER_X = 0.2;

const _e = new THREE.Euler();
const _t = new THREE.Matrix4();
const _s = new THREE.Vector3();
const R0 = new THREE.Matrix4(), R = new THREE.Matrix4(), Pm = new THREE.Matrix4(), Tm = new THREE.Matrix4();
const Sm = new THREE.Matrix4(), Em = new THREE.Matrix4();
function loc(out: THREE.Matrix4, parent: THREE.Matrix4, tx: number, ty: number, tz: number, rx: number, ry: number, rz: number, order: THREE.EulerOrder): THREE.Matrix4 {
  _e.set(rx, ry, rz, order);
  _t.makeRotationFromEuler(_e);
  _t.elements[12] = tx;
  _t.elements[13] = ty;
  _t.elements[14] = tz;
  return out.multiplyMatrices(parent, _t);
}

const mats = new Map<string, THREE.Material>();
const mat = (c: string, o?: { opacity?: number; basic?: boolean }): THREE.Material => {
  const k = c + (o?.opacity ?? "") + (o?.basic ? "b" : "");
  let m = mats.get(k);
  if (!m) {
    m = o?.basic ? new THREE.MeshBasicMaterial({ color: c }) : new THREE.MeshLambertMaterial({ color: c, transparent: o?.opacity !== undefined, opacity: o?.opacity ?? 1 });
    mats.set(k, m);
  }
  return m;
};
const mesh = (g: THREE.BufferGeometry, c: string, x = 0, y = 0, z = 0, o?: { opacity?: number; basic?: boolean }): THREE.Mesh => {
  const m = new THREE.Mesh(g, mat(c, o));
  m.position.set(x, y, z);
  return m;
};

export interface WeaponModel {
  obj: THREE.Group;
  /** the point held in the fist (model coords) */
  grip: THREE.Vector3;
  /** direction (model coords) that sticks out of the fist */
  axis: THREE.Vector3;
  /** how it lies in the world: leaning upright, flat on the snow, standing (chair) */
  rest: "lean" | "flat" | "stand";
}

/** A fresh mesh for weapon `id` (grip at `grip`, pointing along `axis`). */
export function weaponModel(id: WeaponId): WeaponModel {
  const g = new THREE.Group();
  const Y = new THREE.Vector3(0, 1, 0);
  switch (id) {
    case "pole": {
      g.add(mesh(new THREE.CylinderGeometry(0.011, 0.011, 1.25, 6), "#8a8f96", 0, 0.625));
      g.add(mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.16, 6), "#1a1a1a", 0, 0.08));
      g.add(mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.01, 10), "#e33", 0, 1.13));
      return { obj: g, grip: new THREE.Vector3(0, 0.07, 0), axis: Y, rest: "lean" };
    }
    case "ski": {
      g.add(mesh(new THREE.BoxGeometry(0.08, 1.6, 0.022), "#d8262a", 0, 0.8));
      const tip = mesh(new THREE.BoxGeometry(0.08, 0.16, 0.022), "#d8262a", 0, 1.66, 0.03);
      tip.rotation.x = -0.5;
      g.add(tip, mesh(new THREE.BoxGeometry(0.085, 0.3, 0.05), "#222", 0, 0.75, -0.03));
      return { obj: g, grip: new THREE.Vector3(0, 0.12, 0), axis: Y, rest: "lean" };
    }
    case "shovel": {
      g.add(mesh(new THREE.CylinderGeometry(0.016, 0.016, 1.05, 6), "#3b3b40", 0, 0.55));
      g.add(mesh(new THREE.BoxGeometry(0.13, 0.03, 0.03), "#222", 0, 0.03));
      g.add(mesh(new THREE.BoxGeometry(0.4, 0.44, 0.03), "#1f6fd8", 0, 1.28, 0.02));
      return { obj: g, grip: new THREE.Vector3(0, 0.05, 0), axis: Y, rest: "lean" };
    }
    case "bottle": {
      g.add(mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.18, 10), "#3a6b2a", 0, 0.2, 0, { opacity: 0.75 }));
      g.add(mesh(new THREE.CylinderGeometry(0.013, 0.02, 0.1, 8), "#3a6b2a", 0, 0.07, 0, { opacity: 0.75 }));
      g.add(mesh(new THREE.CylinderGeometry(0.037, 0.037, 0.07, 10), "#e9e2c8", 0, 0.2));
      return { obj: g, grip: new THREE.Vector3(0, 0.05, 0), axis: Y, rest: "flat" };
    }
    case "fish": {
      const body = mesh(new THREE.SphereGeometry(1, 10, 8), "#8fa3ad", 0, 0.24);
      body.scale.set(0.055, 0.2, 0.032);
      const tail = mesh(new THREE.ConeGeometry(0.06, 0.08, 4), "#7d8f99", 0, 0.05);
      tail.rotation.x = Math.PI;
      tail.scale.z = 0.3;
      g.add(body, tail, mesh(new THREE.SphereGeometry(0.008, 6, 4), "#111", 0.03, 0.38, 0.018));
      return { obj: g, grip: new THREE.Vector3(0, 0.03, 0), axis: Y, rest: "flat" };
    }
    case "chicken": {
      const body = mesh(new THREE.SphereGeometry(1, 10, 8), "#f5d21a", 0, 0.24);
      body.scale.set(0.07, 0.15, 0.07);
      g.add(body, mesh(new THREE.SphereGeometry(0.05, 10, 8), "#f5d21a", 0, 0.42));
      g.add(mesh(new THREE.BoxGeometry(0.012, 0.05, 0.06), "#e0201a", 0, 0.48));
      const beak = mesh(new THREE.ConeGeometry(0.018, 0.05, 6), "#f08a10", 0, 0.42, -0.06);
      beak.rotation.x = -Math.PI / 2;
      g.add(beak, mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.12, 5), "#f08a10", 0, 0.06));
      return { obj: g, grip: new THREE.Vector3(0, 0.02, 0), axis: Y, rest: "flat" };
    }
    case "baguette": {
      g.add(mesh(new THREE.CapsuleGeometry(0.035, 0.58, 4, 8), "#d9a45a", 0, 0.33));
      for (let i = 0; i < 4; i++) {
        const cut = mesh(new THREE.BoxGeometry(0.05, 0.012, 0.01), "#f2d7a0", 0, 0.16 + i * 0.12, -0.034);
        cut.rotation.z = 0.5;
        g.add(cut);
      }
      return { obj: g, grip: new THREE.Vector3(0, 0.06, 0), axis: Y, rest: "flat" };
    }
    case "snowball": {
      g.add(mesh(new THREE.IcosahedronGeometry(0.075, 1), "#f4f8ff"));
      return { obj: g, grip: new THREE.Vector3(0, 0, 0), axis: Y, rest: "flat" };
    }
    case "chair": {
      const wood = "#8a5a32";
      g.add(mesh(new THREE.BoxGeometry(0.44, 0.04, 0.42), wood, 0, 0.45));
      for (const [x, z] of [[-0.19, -0.18], [0.19, -0.18], [-0.19, 0.18], [0.19, 0.18]]) g.add(mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.45, 5), "#333", x, 0.225, z));
      g.add(mesh(new THREE.BoxGeometry(0.44, 0.42, 0.035), wood, 0, 0.7, 0.2));
      return { obj: g, grip: new THREE.Vector3(0, 0.9, 0.2), axis: new THREE.Vector3(0, -1, -0.3).normalize(), rest: "stand" };
    }
    case "sign": {
      g.add(mesh(new THREE.CylinderGeometry(0.022, 0.022, 1.45, 6), "#9aa0a6", 0, 0.72));
      const plate = mesh(new THREE.CylinderGeometry(0.27, 0.27, 0.02, 8), "#d21a1a", 0, 1.55);
      plate.rotation.x = Math.PI / 2;
      g.add(plate, mesh(new THREE.BoxGeometry(0.3, 0.06, 0.005), "#fff", 0, 1.55, -0.012));
      return { obj: g, grip: new THREE.Vector3(0, 0.12, 0), axis: Y, rest: "lean" };
    }
  }
}

/** Place a weapon model lying / leaning at a world spot. */
export function restAt(m: WeaponModel, world: World, x: number, z: number, yaw: number): THREE.Group {
  const outer = new THREE.Group();
  outer.position.set(x, world.heightAt(x, z), z);
  outer.rotation.y = yaw;
  if (m.rest === "lean") {
    m.obj.rotation.x = 0.32; // stuck in the snowbank, leaning
    m.obj.position.y = -0.12;
  } else if (m.rest === "flat") {
    m.obj.rotation.x = Math.PI / 2;
    m.obj.position.y = 0.05;
  }
  outer.add(m.obj);
  return outer;
}

interface Projectile {
  w: WeaponId;
  obj: THREE.Group;
  p: THREE.Vector3;
  v: THREE.Vector3;
  age: number;
  spin: THREE.Vector3;
  /** another player's throw: just for show (their client resolves the hits) */
  ghost?: boolean;
}

export interface ProjectileHit {
  w: WeaponId;
  x: number;
  y: number;
  z: number;
  /** travel direction (unit, horizontal) */
  fx: number;
  fz: number;
}

const DIR = new THREE.Vector3(0, -0.55, -1).normalize();
const Q = new THREE.Quaternion();
const M = new THREE.Matrix4();
const V = new THREE.Vector3();

/** Right forearm frame (into Em) for a rig drawn at (x, y, z, yaw) with pose / look (same chain as rig.ts). */
function handFrame(x: number, y: number, z: number, yaw: number, pose: Pose, look: Look): void {
  const sc = look.scale ?? 1, bulk = look.bulk ?? 1, stoop = look.stoop ?? 0;
  _e.set(0, yaw, 0, "YXZ");
  R0.makeRotationFromEuler(_e);
  R0.scale(_s.set(sc, sc, sc));
  R0.elements[12] = x;
  R0.elements[13] = y + pose.rootY;
  R0.elements[14] = z;
  loc(R, R0, 0, 0, 0, pose.rootPitch, 0, pose.rootRoll, "XYZ");
  loc(Pm, R, 0, HIP_H - pose.crouch, 0, 0, pose.pelvisYaw, 0, "XYZ");
  loc(Tm, Pm, 0, 0.05, 0, -(pose.torsoPitch + stoop), pose.torsoYaw, pose.torsoRoll, "XZY");
  loc(Sm, Tm, SHOULDER_X * bulk, 0.48, 0, pose.shR, pose.twistR ?? 0, pose.armOutR, "ZXY");
  loc(Em, Sm, 0, -UARM, 0, pose.elbowR, 0, 0, "XYZ");
}

interface Holder {
  id: WeaponId;
  m: WeaponModel;
  holder: THREE.Group;
}

export class WeaponView {
  readonly group = new THREE.Group();
  private held: Holder | null = null;
  /** weapons in other players' hands, by player id */
  private others = new Map<number, Holder>();
  private projectiles: Projectile[] = [];
  /** weapons in hands inside an interior (its own scene: add this group to InteriorSystem.scene), by figure id (-1 = local) */
  readonly indoor = new THREE.Group();
  private indoorHeld = new Map<number, Holder>();

  constructor(scene: THREE.Scene, private world: World, private avatar: Avatar) {
    this.group.name = "weapons";
    scene.add(this.group);
  }

  /** Weapon in the right hand (null = none), drawn every frame. */
  updateHeld(id: WeaponId | null, visible: boolean, yaw: number): void {
    if (this.held && this.held.id !== id) {
      this.group.remove(this.held.holder);
      this.held = null;
    }
    if (!id) return;
    if (!this.held) this.held = this.makeHolder(id);
    const h = this.held.holder;
    h.visible = visible && this.avatar.root.visible;
    if (!h.visible) return;
    this.rightHand(yaw);
    h.matrix.copy(Em).multiply(M.makeTranslation(0, -FARM - 0.03, -0.01));
    h.matrixWorldNeedsUpdate = true;
  }

  /** World position of the right hand (after updateHeld / rightHand). */
  handPos(out: THREE.Vector3, yaw: number): THREE.Vector3 {
    this.rightHand(yaw);
    return out.set(0, -FARM - 0.03, 0).applyMatrix4(Em);
  }

  private rightHand(yaw: number): void {
    const av = this.avatar as unknown as { pose: Pose; look: Look; root: THREE.Group };
    handFrame(av.root.position.x, av.root.position.y, av.root.position.z, yaw, av.pose, av.look);
  }

  /** Weapon in an indoor figure's right hand (id null hides it). Call pruneIndoor with the ids drawn afterwards. */
  updateIndoor(fig: number, id: WeaponId | null, x: number, y: number, z: number, yaw: number, pose: Pose, look: Look): void {
    let o = this.indoorHeld.get(fig);
    if (o && o.id !== id) {
      this.indoor.remove(o.holder);
      this.indoorHeld.delete(fig);
      o = undefined;
    }
    if (!id) return;
    if (!o) this.indoorHeld.set(fig, (o = this.makeHolder(id, this.indoor)));
    handFrame(x, y, z, yaw, pose, look);
    o.holder.visible = true;
    o.holder.matrix.copy(Em).multiply(M.makeTranslation(0, -FARM - 0.03, -0.01));
    o.holder.matrixWorldNeedsUpdate = true;
  }

  pruneIndoor(seen: Set<number>): void {
    for (const [fig, o] of this.indoorHeld) {
      if (seen.has(fig)) continue;
      this.indoor.remove(o.holder);
      this.indoorHeld.delete(fig);
    }
  }

  private makeHolder(id: WeaponId, parent: THREE.Group = this.group): Holder {
    const m = weaponModel(id);
    const holder = new THREE.Group();
    holder.matrixAutoUpdate = false;
    // grip to the origin, axis along DIR
    Q.setFromUnitVectors(m.axis, DIR);
    m.obj.quaternion.copy(Q);
    m.obj.position.copy(m.grip).applyQuaternion(Q).multiplyScalar(-1);
    holder.add(m.obj);
    parent.add(holder);
    return { id, m, holder };
  }

  /**
   * Another player's weapon (src/net/remotes.ts RemotePlayer.held): id null hides it. Returns the hand position
   * in `out` when drawn. Call pruneOthers with the ids seen this frame afterwards.
   */
  updateOther(pid: number, id: WeaponId | null, x: number, y: number, z: number, yaw: number, pose: Pose, look: Look, out?: THREE.Vector3): boolean {
    let o = this.others.get(pid);
    if (o && o.id !== id) {
      this.group.remove(o.holder);
      this.others.delete(pid);
      o = undefined;
    }
    if (!id) return false;
    if (!o) this.others.set(pid, (o = this.makeHolder(id)));
    handFrame(x, y, z, yaw, pose, look);
    o.holder.visible = true;
    o.holder.matrix.copy(Em).multiply(M.makeTranslation(0, -FARM - 0.03, -0.01));
    o.holder.matrixWorldNeedsUpdate = true;
    out?.set(0, -FARM - 0.03, 0).applyMatrix4(Em);
    return true;
  }

  pruneOthers(seen: Set<number>): void {
    for (const [pid, o] of this.others) {
      if (seen.has(pid)) continue;
      this.group.remove(o.holder);
      this.others.delete(pid);
    }
  }

  // ------------------------------------------------------------------ thrown things

  /** Throw `w` from `from` towards (tx, ty, tz) (or straight ahead along yaw when no target). */
  throwFrom(w: WeaponId, from: THREE.Vector3, yaw: number, target: THREE.Vector3 | null, ghost = false): void {
    const m = weaponModel(w);
    m.obj.position.copy(m.grip).multiplyScalar(-1);
    const obj = new THREE.Group();
    obj.add(m.obj);
    obj.position.copy(from);
    this.group.add(obj);
    const speed = w === "snowball" ? 17 : 13;
    const v = new THREE.Vector3();
    if (target) {
      const dx = target.x - from.x, dz = target.z - from.z;
      const d = Math.hypot(dx, dz) || 1;
      const t = Math.max(0.15, d / speed);
      v.set((dx / d) * speed, (target.y - from.y + 0.5 * 9.8 * t * t) / t, (dz / d) * speed);
    } else v.set(-Math.sin(yaw) * speed, 3.2, -Math.cos(yaw) * speed);
    this.projectiles.push({ w, obj, p: obj.position, v, age: 0, ghost, spin: new THREE.Vector3(Math.random() * 10, Math.random() * 6, Math.random() * 10) });
  }

  /**
   * Fly the projectiles. hitTest(x, y, z) returns true when something was hit at that point (the caller
   * resolves NPC / player hits). Returns the impacts of this frame (ground / wall / body).
   */
  updateProjectiles(dt: number, hitTest: (h: ProjectileHit) => boolean): ProjectileHit[] {
    const out: ProjectileHit[] = [];
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const pr = this.projectiles[i];
      pr.age += dt;
      pr.v.y -= 9.8 * dt;
      pr.p.addScaledVector(pr.v, dt);
      pr.obj.rotation.x += pr.spin.x * dt;
      pr.obj.rotation.y += pr.spin.y * dt;
      pr.obj.rotation.z += pr.spin.z * dt;
      const hl = Math.hypot(pr.v.x, pr.v.z) || 1;
      const h: ProjectileHit = { w: pr.w, x: pr.p.x, y: pr.p.y, z: pr.p.z, fx: pr.v.x / hl, fz: pr.v.z / hl };
      let done = pr.age > 4;
      if (!done && !pr.ghost && hitTest(h)) done = true;
      if (!done) {
        const g = this.world.heightAt(pr.p.x, pr.p.z);
        V.set(pr.p.x, 0, pr.p.z);
        if (pr.p.y <= g + 0.05 || (pr.p.y < g + 6 && this.world.collide(V, 0.1))) {
          done = true;
          out.push(h);
        }
      }
      if (done) {
        this.group.remove(pr.obj);
        this.projectiles.splice(i, 1);
      }
    }
    return out;
  }

  get flying(): number {
    return this.projectiles.length;
  }
}

/** Short "+€" / "−€" popup texts near the money counter. */
export class MoneyPopups {
  private root: HTMLDivElement;
  constructor(parent: HTMLElement) {
    if (!document.getElementById("money-pop-css")) {
      const st = document.createElement("style");
      st.id = "money-pop-css";
      st.textContent = `.money-pops{position:fixed;right:22px;top:64px;z-index:40;pointer-events:none;display:flex;flex-direction:column;align-items:flex-end;gap:2px}
.money-pop{font:800 20px/1.1 system-ui,sans-serif;color:#7dff8a;text-shadow:0 2px 0 #0a3a12,0 0 8px rgba(0,0,0,.6);animation:mpop 1.8s ease-out forwards}
.money-pop.neg{color:#ff7a6a;text-shadow:0 2px 0 #3a0a0a,0 0 8px rgba(0,0,0,.6)}
@keyframes mpop{0%{transform:translateY(10px) scale(.7);opacity:0}15%{transform:translateY(0) scale(1.15);opacity:1}30%{transform:scale(1)}100%{transform:translateY(-26px);opacity:0}}`;
      document.head.append(st);
    }
    this.root = document.createElement("div");
    this.root.className = "money-pops";
    parent.append(this.root);
  }
  show(amount: number): void {
    if (Math.abs(amount) < 0.01) return;
    const e = document.createElement("div");
    e.className = `money-pop${amount < 0 ? " neg" : ""}`;
    const abs = Math.abs(amount);
    e.textContent = `${amount < 0 ? "−" : "+"}€${abs < 10 && abs % 1 ? abs.toFixed(2) : Math.round(abs)}`;
    this.root.append(e);
    while (this.root.children.length > 5) this.root.firstElementChild!.remove();
    setTimeout(() => e.remove(), 1900);
  }
}

export { WEAPONS };
