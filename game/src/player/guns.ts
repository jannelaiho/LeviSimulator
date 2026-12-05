/**
 * Guns: a bolt-action hunting rifle, a pump shotgun and an orange flare pistol, bought at the Erä-Pöllö
 * hunting counter in the back of the Ski Rental (src/sim/crime.ts gun commands; data: src/combat/weapons.ts GUNS).
 *
 *  - draw / sling from the equipment wheel (hold I) or Q; slung automatically indoors / at the wheel (sim side)
 *  - hold RMB (or G) to aim: over-the-shoulder camera, narrower FOV, crosshair (src/player/cameraRig.ts aim)
 *  - LMB / F fires (CrimeGlue.swing hands gun "swings" here): hitscan rays (rifle ~150 m, shotgun pellets in
 *    a cone, the flare a slow glowing projectile) against NPC bodies (people, reindeer, bears…), other
 *    players (HIT_SHOT through the server), vehicles (a light dent / cracked screen), props, walls and snow
 *  - people go down through the existing knockdown (NpcSystem.hitBody), reindeer are bowled over and run
 *  - heat: a shot in the village or near anyone = ★★★ (sim/wanted.ts escalate); in the wilderness nobody
 *    cares except a dog; the poliisi confiscate every gun on arrest (src/sim/guns.ts)
 *  - other players see the gun in the hand (weapon index on the wire) and the flash / hear the bang ("b"/"B")
 */
import * as THREE from "three";
import { GUNS, WEAPONS, isGun, weaponAt, weaponIndex, type AttackMod, type GunId } from "../combat/weapons";
import type { BloodFx } from "../fx/blood";
import { SnowPuffs } from "../fx/snowPuff";
import type { Body, NpcSystem } from "../npc";
import { audio } from "../audio";
import type { Command, SimState, ToastKind } from "../sim";
import type { CrimeCommand } from "../sim/crime";
import { ownedGuns } from "../sim/guns";
import type { MenuEntry } from "../sim/items";
import { VEHICLE_SPECS } from "../sim/vehicle";
import type { World } from "../types";
import type { Net } from "../net";
import { propPhysicsRegistry } from "../world/propPhysics";
import type { Knockable } from "../world/props";
import type { Avatar } from "./avatar";
import type { CameraRig } from "./cameraRig";
import type { WeaponView } from "./weaponView";
import { TOUCH } from "../ui/device"; // (mobile)

export interface GunOptions {
  scene: THREE.Scene;
  world: World;
  npcs: NpcSystem;
  avatar: Avatar;
  commands: Command[];
  getState: () => SimState;
  hudRoot: HTMLElement;
  view: WeaponView;
  blood: BloodFx;
  toast: (text: string, kind?: ToastKind) => void;
  /** a point that follows a body (blood drips) */
  follow: (b: Body) => () => THREE.Vector3 | null;
}

/** (hunt) src/player/hunting.ts: every shot scares the woods, reindeer hits can kill, its own word on legal hunting */
export interface HuntHook {
  /** a shot was fired at (x, z) (remote = another player's) */
  shot(x: number, z: number, gun: GunId, remote: boolean): void;
  /** a reindeer took k (0..~9: hits x falloff) from this gun along (fx, fz) */
  deer(b: Body, k: number, gun: GunId, fx: number, fz: number): void;
  /** after a wilderness shot: true = the hunting glue has said something (no "nobody cares" toast) */
  quiet(hits: string[]): boolean;
}

type Hit =
  | { k: "none" }
  | { k: "ground" | "wall" }
  | { k: "body"; b: Body }
  | { k: "remote"; id: number }
  | { k: "vehicle"; v: { x: number; z: number; yaw: number; dent?: number[]; cracked?: boolean } | null }
  | { k: "prop"; p: Knockable };

interface Flare {
  sprite: THREE.Sprite;
  core: THREE.Mesh;
  p: THREE.Vector3;
  v: THREE.Vector3;
  age: number;
  life: number;
  /** another player's: just for show */
  ghost: boolean;
  landed: boolean;
}

const SHOUTS = ["AMPUU! (He's shooting!)", "Poliisi! POLIISI!", "Hullu turisti! (Crazy tourist!)", "Get down!", "Mitä helvettiä?!", "Run!"];
const HIT_LINES = ["Aaargh!", "Perkele!", "I'm hit!", "Ow! OW!"];
const FLARE_LINES = ["HOT! HOT!", "My jacket!", "Aaah, it burns!", "Is that a flare?!"];

const V = new THREE.Vector3();
const D = new THREE.Vector3();
const O = new THREE.Vector3();
const M = new THREE.Vector3();
const NEAR: Knockable[] = [];
const HITTABLE: Body[] = [];

/** Ray (o + d t) vs an upright cylinder at (cx, cz), radius r, from y0 to y1. Entry t (>= t0) or -1. */
function rayCyl(o: THREE.Vector3, d: THREE.Vector3, t0: number, cx: number, y0: number, cz: number, r: number, y1: number): number {
  const fx = o.x - cx, fz = o.z - cz;
  const a = d.x * d.x + d.z * d.z;
  if (a < 1e-9) {
    // straight up / down
    if (fx * fx + fz * fz > r * r) return -1;
    return o.y >= y0 && o.y <= y1 ? t0 : -1;
  }
  const b = 2 * (fx * d.x + fz * d.z);
  const c = fx * fx + fz * fz - r * r;
  const disc = b * b - 4 * a * c;
  if (disc < 0) return -1;
  const sq = Math.sqrt(disc);
  let tin = (-b - sq) / (2 * a);
  const tout = (-b + sq) / (2 * a);
  if (tout < t0) return -1;
  if (tin < t0) tin = t0;
  // the segment inside the cylinder must cross the body's height span
  const ya = o.y + d.y * tin, yb = o.y + d.y * tout;
  if (Math.max(ya, yb) < y0 || Math.min(ya, yb) > y1) return -1;
  if (ya >= y0 && ya <= y1) return tin;
  // enters above / below and crosses into the span further in
  const ty = d.y !== 0 ? ((ya > y1 ? y1 : y0) - o.y) / d.y : tin;
  return Math.max(tin, Math.min(tout, ty));
}

let glowTex: THREE.Texture | null = null;
function glow(): THREE.Texture {
  if (glowTex) return glowTex;
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, "rgba(255,255,255,1)");
  gr.addColorStop(0.2, "rgba(255,200,150,0.9)");
  gr.addColorStop(0.5, "rgba(255,80,40,0.35)");
  gr.addColorStop(1, "rgba(255,40,20,0)");
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  glowTex = new THREE.CanvasTexture(c);
  return glowTex;
}

export class GunGlue {
  private rig: CameraRig | null = null;
  private camera: THREE.PerspectiveCamera | null = null;
  private net: Net | null = null;
  /** RMB / G held */
  private aimHeld = false;
  /** LMB / F held with a gun drawn: keeps firing at the gun's cycle rate */
  private triggerHeld = false;
  /** eased 0..1 */
  aim = 0;
  /** seconds until the next shot can go (bolt / pump / reload) */
  private cd = 0;
  private emptyT = 0;
  private wildMsg = false;
  private group = new THREE.Group();
  private puffs: SnowPuffs;
  private flash: THREE.Sprite;
  private flashT = 0;
  private flares: Flare[] = [];
  private cross: HTMLDivElement;
  private ammoEl: HTMLDivElement;
  private lastHudKey = "";
  /** tests / debug: what the last shot did */
  last: { gun: GunId; hits: string[]; heat: string; place?: string; danger?: string } | null = null;
  /** (hunt) set by src/player/hunting.ts */
  hunt: HuntHook | null = null;

  constructor(private o: GunOptions) {
    this.group.name = "guns";
    o.scene.add(this.group);
    this.puffs = new SnowPuffs(this.group, (x, z) => o.world.heightAt(x, z));
    this.flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow(), color: "#ffd9a0", blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    this.flash.visible = false;
    this.group.add(this.flash);
    // crosshair + rounds left (only while a gun is drawn)
    const st = document.createElement("style");
    st.textContent = `.gun-cross{position:fixed;left:50%;top:50%;width:22px;height:22px;margin:-11px 0 0 -11px;pointer-events:none;z-index:30;opacity:0;transition:opacity .12s}
.gun-cross:before,.gun-cross:after{content:"";position:absolute;background:rgba(255,255,255,.85);box-shadow:0 0 2px rgba(0,0,0,.8)}
.gun-cross:before{left:10px;top:0;width:2px;height:22px}.gun-cross:after{top:10px;left:0;height:2px;width:22px}
.gun-cross i{position:absolute;left:9px;top:9px;width:4px;height:4px;background:#ff5a3a;border-radius:2px}
.gun-ammo{position:fixed;right:16px;bottom:268px;padding:6px 9px 4px;background:var(--plate);font:700 15px/1 var(--f-display);letter-spacing:.06em;text-transform:uppercase;color:var(--paper);pointer-events:none;z-index:30;display:none}`;
    document.head.append(st);
    this.cross = document.createElement("div");
    this.cross.className = "gun-cross";
    this.cross.append(document.createElement("i"));
    this.ammoEl = document.createElement("div");
    this.ammoEl.className = "gun-ammo";
    o.hudRoot.append(this.cross, this.ammoEl);
    // hold RMB / G to aim (the shove they'd otherwise be is swallowed in swing())
    const locked = () => !!document.pointerLockElement;
    const keysOk = () => locked() || TOUCH; // (mobile) no pointer lock on touch: the Aim / Hit buttons send G / F
    document.addEventListener("mousedown", (e) => {
      if (e.button === 2 && locked() && this.drawn()) this.aimHeld = true;
      if (e.button === 0 && locked() && this.drawn()) this.triggerHeld = true;
    });
    document.addEventListener("mouseup", (e) => {
      if (e.button === 2) this.aimHeld = false;
      if (e.button === 0) this.triggerHeld = false;
    });
    window.addEventListener("keydown", (e) => {
      if (e.code === "KeyG" && !e.repeat && keysOk() && this.drawn()) this.aimHeld = true;
      if (e.code === "KeyF" && !e.repeat && keysOk() && this.drawn()) this.triggerHeld = true;
    });
    window.addEventListener("keyup", (e) => {
      if (e.code === "KeyG") this.aimHeld = false;
      if (e.code === "KeyF") this.triggerHeld = false;
    });
    window.addEventListener("blur", () => (this.aimHeld = this.triggerHeld = false));
  }

  /** main.ts: the third-person camera (aiming, recoil, where the crosshair points). */
  attach(rig: CameraRig, camera: THREE.PerspectiveCamera): void {
    this.rig = rig;
    this.camera = camera;
  }

  connectNet(net: Net): void {
    this.net = net;
    net.onShot = (id, wi, ax, az, yaw, pitch) => this.remoteShot(id, wi, ax, az, yaw, pitch);
  }

  private cmd(c: CrimeCommand): void {
    this.o.commands.push({ type: "crime", cmd: c });
  }

  /** The gun in hand, outdoors and usable (null otherwise). */
  drawn(s = this.o.getState()): GunId | null {
    const id = s.crime?.weapon?.id;
    const m = s.player.mode;
    if (!isGun(id) || s.interior || (m !== "walk" && m !== "ski")) return null;
    return id;
  }

  /** From CrimeGlue.swing: LMB / F with a gun fires; RMB / G (shove) aims instead. True = handled. */
  swing(kind: "punch" | "haymaker" | "shove"): boolean {
    const s = this.o.getState();
    const id = this.drawn(s);
    if (!id) return false;
    if (kind !== "shove") this.fire(s, id);
    return true;
  }

  // ------------------------------------------------------------------ firing

  private fire(s: SimState, id: GunId): void {
    const p = s.player;
    if ((s.brawl?.downT ?? 0) > 0 || this.cd > 0) return;
    const def = GUNS[id];
    const ammo = s.crime?.guns?.[id] ?? 0;
    if (ammo <= 0) {
      this.cd = 0.35;
      audio.play("gunAction", null, { gain: 0.6, variant: 2 });
      if (performance.now() - this.emptyT > 8000) {
        this.emptyT = performance.now();
        this.o.toast(`Click. Out of ${def.ammoName}. Erä-Pöllö (back counter of the Ski Rental) sells more.`, "info");
      }
      return;
    }
    this.cd = def.cycle;
    const wi = weaponIndex(id);
    const aimed = this.aim > 0.6;
    // where the shot starts and where it goes
    const muzzle = this.o.view.muzzlePos(new THREE.Vector3()) ?? new THREE.Vector3(p.x - Math.sin(p.yaw) * 0.7, p.y + 1.35, p.z - Math.cos(p.yaw) * 0.7);
    const chest = new THREE.Vector3(p.x, p.y + 1.35, p.z);
    const origin = new THREE.Vector3();
    const dir = new THREE.Vector3();
    let t0 = 0;
    if (aimed && this.camera) {
      // down the crosshair: from the camera, starting level with the player
      this.camera.getWorldDirection(dir);
      origin.copy(this.camera.position);
      t0 = Math.max(0, V.copy(chest).sub(origin).dot(dir));
    } else {
      origin.copy(chest);
      // from the hip: turn to where the camera looks (the faint crosshair), then a light aim assist
      if (this.rig && this.camera) p.yaw = this.rig.yaw;
      const tgt = this.hipTarget(p.x, p.z, p.yaw, def.range);
      if (tgt) dir.copy(tgt).sub(origin).normalize();
      else dir.set(-Math.sin(p.yaw), 0.02, -Math.cos(p.yaw)).normalize();
    }
    const spread = aimed ? def.spreadAim : def.spreadHip;
    const yawOut = Math.atan2(-dir.x, -dir.z), pitchOut = Math.asin(Math.max(-1, Math.min(1, dir.y)));

    // effects: flash, bang, echo, the bolt / pump
    this.muzzleFlash(muzzle, id === "flaregun" ? 0.5 : 0.9);
    audio.play("gunshot", { x: muzzle.x, y: muzzle.y, z: muzzle.z }, { gain: 0.9, variant: def.snd, ref: 6 });
    if (id !== "flaregun") {
      audio.play("gunshot", null, { gain: 0.35, variant: 3, delay: 0.55 + Math.random() * 0.5 }); // off the fell
      if (id !== "pistol") audio.play("gunAction", null, { gain: 0.5, variant: id === "shotgun" ? 1 : 0, delay: id === "shotgun" ? 0.3 : 0.5 }); // (a pistol cycles itself)
    }
    // recoil: the view kicks up a little
    if (this.rig) {
      this.rig.pitch -= def.recoil * (aimed ? 1 : 0.5);
      this.rig.yaw += (Math.random() - 0.5) * def.recoil * 0.3;
    }
    this.net?.sendShot(wi, yawOut, pitchOut);
    this.hunt?.shot(p.x, p.z, id, false); // (hunt) the whole wood hears it

    const hits: string[] = [];
    let people = false, police = false, deer = false, bear = false;
    let reach = 0; // (huntheat) how far (m, from the shooter) the farthest pellet / bullet got
    if (def.flare) {
      this.launchFlare(muzzle, dir, false);
    } else {
      // pellets: each its own ray; hits on the same thing add up
      const perBody = new Map<Body, { n: number; x: number; y: number; z: number; d: number }>();
      const perRemote = new Map<number, number>();
      for (let i = 0; i < def.pellets; i++) {
        D.copy(dir);
        if (spread > 0) {
          // uniform-ish in a cone
          const a = Math.random() * Math.PI * 2, r = spread * Math.sqrt(Math.random());
          const ux = new THREE.Vector3(-dir.z, 0, dir.x).normalize();
          const uy = new THREE.Vector3().crossVectors(ux, dir).normalize();
          D.addScaledVector(ux, Math.cos(a) * r).addScaledVector(uy, Math.sin(a) * r).normalize();
        }
        const { t, hit } = this.cast(origin, D, t0, def.range, s);
        M.copy(origin).addScaledVector(D, t);
        reach = Math.max(reach, Math.hypot(M.x - p.x, M.z - p.z)); // (huntheat)
        switch (hit.k) {
          case "body": {
            const e = perBody.get(hit.b) ?? { n: 0, x: M.x, y: M.y, z: M.z, d: t - t0 };
            e.n++;
            perBody.set(hit.b, e);
            break;
          }
          case "remote":
            perRemote.set(hit.id, (perRemote.get(hit.id) ?? 0) + 1);
            break;
          case "vehicle":
            this.hitVehicle(hit.v, M, D, i === 0);
            if (i === 0) hits.push("vehicle");
            break;
          case "prop":
            if (i === 0) hits.push("prop:" + hit.p.kind);
            this.hitProp(hit.p, M, D, id === "rifle" ? 1 : 0.3);
            break;
          case "ground":
          case "wall":
            if (i < 3) this.puffs.spawn(M.x, M.z, id === "rifle" ? 0.5 : 0.25, -D.x, -D.z, M.y);
            if (i < 2 && hit.k === "wall") audio.play("clack", { x: M.x, y: M.y, z: M.z }, { gain: 0.4, pitch: 1.6 });
            if (i === 0) hits.push(hit.k);
            break;
        }
      }
      for (const [b, e] of perBody) {
        const fall = Math.max(0.25, 1 - e.d / def.range); // pellets / bullets lose punch with distance
        const k = e.n * fall;
        const kind = b.kind as string;
        const fx = D.x, fz = D.z, fl = Math.hypot(fx, fz) || 1;
        if (kind === "wild") {
          // (hunt) a small forest animal (src/npc/forestLife.ts): its own hit / death; src/player/hunting.ts judges it
          hits.push(`wild:${b.role ?? "animal"}`);
          this.o.npcs.hitBody(b, fx / fl, fz / fl, { range: 0, dmg: def.dmg * k, push: 0, burst: "" });
          continue;
        }
        if (kind === "deer" || b.role === "reindeer") {
          deer = true;
          hits.push("deer");
          // bowled over, then it runs (src/npc/fight.ts launch: after = flee)
          this.o.npcs.launch(b, (fx / fl) * (2 + 3 * Math.min(1, k)), 0.6, (fz / fl) * (2 + 3 * Math.min(1, k)), 2.5 + Math.random() * 2);
          this.puffs.spawn(b.x, b.z, 0.6, fx / fl, fz / fl);
          this.hunt?.deer(b, k, id, fx / fl, fz / fl); // (hunt) enough and it doesn't get up
          continue;
        }
        // (hunt) birdshot barely bothers a bear or a moose
        const big = kind === "bear" || kind === "moose";
        const mod: AttackMod = { range: 0, dmg: def.dmg * k * (big && id === "shotgun" ? 0.3 : 1), push: def.push * Math.min(1.6, k), burst: "" };
        const r = this.o.npcs.hitBody(b, fx / fl, fz / fl, mod);
        if (kind === "bear" || kind === "moose") { // (moose) its own reaction (src/npc/moose.ts): it leaves
          bear = true;
          hits.push(kind);
          continue; // the bear decides what it thinks of that (src/npc bear)
        }
        people = true;
        if (b.role === "police") police = true;
        hits.push(`${b.role ?? "body"}${r.knockedDown ? ":down" : r.hit ? ":hit" : ""}`);
        this.o.blood.burst(e.x, e.y, e.z, fx / fl, fz / fl, Math.min(1.6, 0.6 + k * 0.5));
        if (r.hit) this.o.blood.bleed(this.o.follow(b), 20);
        if (Math.random() < 0.6) this.o.npcs.say(HIT_LINES[Math.floor(Math.random() * HIT_LINES.length)], b.x, b.y + b.h + 0.3, b.z);
      }
      for (const [rid, n] of perRemote) {
        if (id === "shotgun" && n < 2 && Math.random() < 0.5) continue; // a stray pellet or two
        this.net?.shotHit(rid, wi);
        people = true;
        hits.push("player");
        const r = this.net?.remotes.map.get(rid);
        if (r) this.o.blood.burst(r.held.x, r.held.y + 1.3, r.held.z, D.x, D.z, 1.2);
        void n;
      }
    }
    this.heat(s, id, people, police, deer, bear, hits, dir, reach, spread); // (huntheat) + the line of fire
  }

  /** Hip fire: the nearest person / animal / player in a narrow cone ahead (chest height). */
  private hipTarget(x: number, z: number, yaw: number, range: number): THREE.Vector3 | null {
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    let best: THREE.Vector3 | null = null, bd = Math.min(range, 45);
    const consider = (tx: number, ty: number, tz: number) => {
      const dx = tx - x, dz = tz - z, d = Math.hypot(dx, dz);
      if (d < 0.8 || d > bd || (dx * fx + dz * fz) / d < 0.95) return;
      bd = d;
      best = (best ?? new THREE.Vector3()).set(tx, ty, tz);
    };
    for (const b of this.o.npcs.hittables(HITTABLE)) if (!(b.fight && (b.fight.mode === "down" || b.fight.mode === "air")) && b.role !== "dog" && b.role !== "hunter" && b.role !== "game") consider(b.x, b.y + b.h * 0.6, b.z); // (hunt) the assist never picks the hunters, their dog or a kill
    if (this.net) for (const r of this.net.remotes.map.values()) if (r.visible && r.cur && !r.cur.interior && (r.cur.mode === "walk" || r.cur.mode === "ski")) consider(r.held.x, r.held.y + 1.2, r.held.z);
    return best;
  }

  /** First thing along o + d t (t0..range). */
  private cast(o: THREE.Vector3, d: THREE.Vector3, t0: number, range: number, s: SimState, onlyLook = false): { t: number; hit: Hit } {
    const w = this.o.world;
    let bestT = range, hit: Hit = { k: "none" };
    if (!onlyLook) {
      // NPC bodies (people, kids, reindeer, bears, moving skiers)
      for (const b of this.o.npcs.hittables(HITTABLE)) {
        if (b.fight && (b.fight.mode === "down" || b.fight.mode === "air")) continue;
        const t = rayCyl(o, d, t0, b.x, b.y, b.z, b.r * 1.05 + 0.04, b.y + b.h + 0.12);
        if (t >= 0 && t < bestT) {
          bestT = t;
          hit = { k: "body", b };
        }
      }
      // other players (as drawn)
      if (this.net) {
        for (const [id, r] of this.net.remotes.map) {
          const c = r.cur;
          if (!r.visible || !c || c.interior || (c.mode !== "walk" && c.mode !== "ski" && c.mode !== "crashed")) continue;
          const h = c.mode === "crashed" ? 0.6 : 1.85;
          const t = rayCyl(o, d, t0, r.held.x, r.held.y, r.held.z, 0.42, r.held.y + h);
          if (t >= 0 && t < bestT) {
            bestT = t;
            hit = { k: "remote", id };
          }
        }
      }
      // traffic (big NPC bodies) and the sim's own vehicles (parked / stolen cars)
      for (const b of this.o.npcs.bodies) {
        if (b.r <= 1.2) continue;
        const t = rayCyl(o, d, t0, b.x, b.y, b.z, b.r * 0.8, b.y + 1.6);
        if (t >= 0 && t < bestT) {
          bestT = t;
          hit = { k: "vehicle", v: null };
        }
      }
      for (const v of s.drive?.vehicles ?? []) {
        if (s.drive?.current === v.id) continue;
        const sp = VEHICLE_SPECS[v.kind];
        if (!sp || Math.hypot(v.x - o.x, v.z - o.z) > range + 6) continue;
        const t = this.rayBox(o, d, t0, v.x, v.y, v.z, v.yaw, sp.len / 2, sp.wid / 2, 1.5);
        if (t >= 0 && t < bestT) {
          bestT = t;
          hit = { k: "vehicle", v };
        }
      }
    }
    // march: terrain, walls, props
    const step = 0.5;
    const pp = propPhysicsRegistry.current;
    let lastProp = -9;
    for (let t = Math.max(t0, 0.3); t < bestT; t += step) {
      const x = o.x + d.x * t, y = o.y + d.y * t, z = o.z + d.z * t;
      const g = w.heightAt(x, z);
      if (y <= g) {
        // refine between the last two samples
        let lo = t - step, hi = t;
        for (let i = 0; i < 6; i++) {
          const m = (lo + hi) / 2;
          if (o.y + d.y * m <= w.heightAt(o.x + d.x * m, o.z + d.z * m)) hi = m;
          else lo = m;
        }
        return { t: hi, hit: { k: "ground" } };
      }
      if (y < g + 12 && (w.shotBlocked ? w.shotBlocked(x, z, y - g) : (V.set(x, 0, z), w.collide(V, 0.03)))) {
        return { t: Math.max(t0, t - step * 0.5), hit: { k: "wall" } };
      }
      if (pp && !onlyLook && y < g + 2.6 && t - lastProp >= 1) {
        lastProp = t;
        for (const k of pp.near(x, z, 0.15, NEAR)) {
          const top = k.kind === "lamp" ? 5 : k.kind === "sign" || k.kind === "heater" ? 2.4 : 1.2;
          if (y < g + top) return { t, hit: { k: "prop", p: k } };
        }
      }
    }
    return { t: bestT, hit };
  }

  /** Ray vs a vehicle's oriented box (half length hl along its heading, half width hw, height h). */
  private rayBox(o: THREE.Vector3, d: THREE.Vector3, t0: number, cx: number, cy: number, cz: number, yaw: number, hl: number, hw: number, h: number): number {
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw); // forward
    const rx = -fz, rz = fx; // right
    const ox = o.x - cx, oz = o.z - cz;
    const lo = [ox * fx + oz * fz, ox * rx + oz * rz, o.y - cy];
    const ld = [d.x * fx + d.z * fz, d.x * rx + d.z * rz, d.y];
    const lim = [[-hl, hl], [-hw, hw], [0.15, h]];
    let tmin = t0, tmax = Infinity;
    for (let i = 0; i < 3; i++) {
      if (Math.abs(ld[i]) < 1e-9) {
        if (lo[i] < lim[i][0] || lo[i] > lim[i][1]) return -1;
        continue;
      }
      let a = (lim[i][0] - lo[i]) / ld[i], b = (lim[i][1] - lo[i]) / ld[i];
      if (a > b) [a, b] = [b, a];
      tmin = Math.max(tmin, a);
      tmax = Math.min(tmax, b);
      if (tmin > tmax) return -1;
    }
    return tmin;
  }

  private hitVehicle(v: { x: number; z: number; yaw: number; dent?: number[]; cracked?: boolean } | null, at: THREE.Vector3, d: THREE.Vector3, first: boolean): void {
    if (!first) return;
    const glass = at.y - this.o.world.heightAt(at.x, at.z) > 0.95;
    audio.play(glass ? "glass" : "clunk", { x: at.x, y: at.y, z: at.z }, { gain: 0.7, pitch: glass ? 1.1 : 1.5 });
    if (!v) return;
    // a light dent on the side it came from; a high hit cracks the windscreen
    const fx = -Math.sin(v.yaw), fz = -Math.cos(v.yaw);
    const lx = at.x - v.x, lz = at.z - v.z;
    const hf = lx * fx + lz * fz, hr = lx * -fz + lz * fx;
    const zone = Math.abs(hf) > Math.abs(hr) * 1.6 ? (hf > 0 ? 0 : 1) : hr > 0 ? 3 : 2;
    const dent = v.dent ?? (v.dent = [0, 0, 0, 0]);
    dent[zone] = Math.min(1, dent[zone] + 0.04);
    if (glass && hf > 0) v.cracked = true;
    void d;
  }

  private hitProp(k: Knockable, at: THREE.Vector3, d: THREE.Vector3, power: number): void {
    const metal = k.kind === "sign" || k.kind === "lamp" || k.kind === "heater";
    audio.play(metal ? "clack" : "thump", { x: at.x, y: at.y, z: at.z }, { gain: 0.6, pitch: metal ? 2 : 1.2 });
    if (k.kind === "lamp") audio.play("glass", { x: at.x, y: at.y + 2, z: at.z }, { gain: 0.5, pitch: 1.3 });
    // small things get knocked over; posts just ring
    if (!metal && power > 0.5) propPhysicsRegistry.current?.knock(k, d.x, d.z, 3 * power);
  }

  private muzzleFlash(at: THREE.Vector3, size: number): void {
    this.flash.position.copy(at);
    this.flash.scale.setScalar(size);
    this.flash.material.rotation = Math.random() * Math.PI;
    this.flash.visible = true;
    this.flashT = 0.055;
    this.puffs.spawn(at.x, at.z, 0.12, 0, 0, at.y); // a little smoke
  }

  // ------------------------------------------------------------------ consequences

  /**
   * (huntheat) Where a shot is fired, as the law (and the village) sees it: "" = the wilds (forest, fell, hunting
   * grounds), else why it is a settled place: the village (a venue within 170 m), houses / cabins within 60 m, a
   * piste or a lift line within 30-40 m, a road with traffic (main / street) within 20 m. Decided by the
   * place, not by who happens to hear it. Also window.__levi.crime.guns.place(x, z) for tests / debug.
   */
  place(x: number, z: number): string {
    const w = this.o.world;
    if (w.venueNear(x, z, 170)) return "village";
    const f = w.features;
    const near = (pts: readonly (readonly [number, number])[], r: number, closed: boolean): boolean => {
      const n = pts.length;
      if (!n) return false;
      for (let i = closed ? 0 : 1; i < n; i++) {
        const [ax, az] = pts[i === 0 ? n - 1 : i - 1], [bx, bz] = pts[i];
        const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
        const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
        if (Math.hypot(ax + dx * t - x, az + dz * t - z) < r) return true;
      }
      return n === 1 && Math.hypot(pts[0][0] - x, pts[0][1] - z) < r;
    };
    for (const b of f.buildings) {
      const [bx, bz] = b.points[0] ?? [1e9, 1e9];
      if (Math.abs(bx - x) < 140 && Math.abs(bz - z) < 140 && near(b.points, 60, true)) return "houses";
    }
    if (w.pisteAt(x, z)) return "piste";
    for (let k = 0; k < 8; k++) if (w.pisteAt(x + Math.cos(k * 0.785) * 30, z + Math.sin(k * 0.785) * 30)) return "piste";
    for (const l of f.lifts) if (near(l.points, 40, false)) return "lift";
    for (const r of f.roads) if ((r.kind === "main" || r.kind === "street") && near(r.points, 20 + r.width / 2, false)) return "road"; // the roads cars drive (src/npc/vehicles.ts); 20 m ~ src/player/hunting.ts "next to a road"
    return "";
  }

  private heat(s: SimState, id: GunId, people: boolean, police: boolean, deer: boolean, bear: boolean, hits: string[], dir?: THREE.Vector3, reach = 0, spread = 0): void {
    const p = s.player;
    // (huntheat) was: a venue within 170 m OR anyone (walkers, skiers, other players) within 50 m = "Firing a gun in
    // the village", even deep in the forest. Now the place decides: in a settled place (village, houses, pistes,
    // lifts, roads) people within earshot still bring the police; in the wilds hearing a shot is not a crime, only
    // a shot that endangers somebody (close to the line of fire) is.
    const place = s.interior ? "village" : this.place(p.x, p.z);
    const village = place === "village";
    let near = 0, crowd = 0;
    for (const b of this.o.npcs.bodies) {
      if (!b.role || b.role === "driver" || b.role === "reindeer" || b.r > 1.2 || (b.kind as string) === "bear" || b.kind === "moose" /* (moose) */ || b.kind === "deer") continue;
      if (b.kind === "wild" || b.role === "hunter" || b.role === "dog") continue; // (hunt) animals, the hunting party and its spitz (src/player/hunting.ts has their opinion)
      const d = Math.hypot(b.x - p.x, b.z - p.z);
      if (d < (id === "flaregun" ? 25 : 50)) near++;
      if (d < 35) crowd++;
    }
    if (this.net) for (const r of this.net.remotes.map.values()) if (r.visible && r.cur && !r.cur.interior && Math.hypot(r.held.x - p.x, r.held.z - p.z) < 60) near++;
    // (huntheat) a crowd (a dozen people within 35 m: a forest party, a race) makes any place a public one
    const settled = place !== "" || crowd >= 12;
    const heard = settled && (village || near > 0);
    const danger = !people && !!dir && id !== "flaregun" ? this.endangers(p.x, p.z, dir, reach, spread) : "";
    const fire = (c: Omit<Extract<CrimeCommand, { a: "fired" }>, "a" | "w">, tag: string) => {
      this.cmd({ a: "fired", w: id, ...c });
      this.last = { gun: id, hits, heat: tag, place: place || (settled ? "crowd" : "wild"), danger }; // (huntheat) place / danger: tests / debug
    };
    if (heard || danger) this.o.npcs.panic(p.x, p.z, id === "flaregun" ? 20 : 45, SHOUTS);
    if (police) return fire({ heat: "escalate", reason: "Shooting at a poliisi officer", text: "★★★ You shot a poliisi officer. Every patrol in Lapland is on its way. This will not end with a pulla." }, "escalate");
    if (people) return fire({ heat: "escalate", reason: "Shooting people", text: "★★★ You shot someone. In Lapland. The poliisi are coming, and they are not coming for a chat." }, "escalate");
    if (id === "flaregun") {
      if (heard) return fire({ heat: 40, reason: "firing a signal flare in the village" }, "heat");
      return fire({ text: this.wildMsg ? undefined : "A red star climbs over the fell. Somewhere, mountain rescue sighs and puts the kettle on." }, this.wild());
    }
    if (heard) return fire({ heat: "escalate", reason: "Firing a gun in the village", text: "★★★ BANG. The whole village heard that. So did the poliisi." }, "escalate");
    // (huntheat) anywhere: a shot past someone (or right beside them) is reckless endangerment
    if (danger) return fire({ heat: "escalate", reason: "Endangering people with a gun", text: "★★★ That shot went a few metres past a person. Reckless endangerment: the poliisi are on their way." }, "escalate");
    if (deer) return fire({ heat: 30, reason: "shooting someone's reindeer", text: "Every reindeer in Lapland belongs to someone. That someone will hear about this." }, "heat");
    void bear; // a bear: self-defence, as far as anyone out here is concerned
    if (this.hunt?.quiet(hits)) return fire({}, "hunt"); // (hunt) src/player/hunting.ts had its say
    return fire({ text: this.wildMsg ? undefined : "The shot rolls off the fell and comes back twice. Somewhere, a dog barks. Nobody else cares." }, this.wild());
  }

  /**
   * (huntheat) Did the shot from (x, z) along dir endanger anyone: a person (hunters too; not the spitz) or another
   * player close to the line of fire: within a ~20-degree cone in front of the muzzle, at most 3.5 m from the line
   * (wider by the shot's spread), from a metre in front of the shooter to where the shot stopped (+5 m).
   */
  private endangers(x: number, z: number, dir: THREE.Vector3, reach: number, spread: number): string {
    const l = Math.hypot(dir.x, dir.z);
    if (l < 0.2) return ""; // straight up / down
    const fx = dir.x / l, fz = dir.z / l, end = reach + 5;
    let along = 0, side = 0;
    const close = (bx: number, bz: number): boolean => {
      const dx = bx - x, dz = bz - z;
      along = dx * fx + dz * fz;
      side = Math.abs(dx * fz - dz * fx);
      if (along < 1 || along > end) return false; // beside / behind the shooter is where a hunting partner stands
      // a ~20-degree cone in front of the muzzle (a partner a few metres to the side is safe), at most 3.5 m wide
      return side < Math.min(3.5, 0.5 + along * 0.36) + spread * along;
    };
    const who = (role: string) => `${role} ${along.toFixed(1)} m ahead, ${side.toFixed(1)} m off the line`;
    for (const b of this.o.npcs.bodies) {
      if (!b.role || b.role === "driver" || b.role === "reindeer" || b.role === "dog" || b.role === "game" || b.r > 1.2 || b.kind === "wild" || b.kind === "deer" || b.kind === "moose" || (b.kind as string) === "bear") continue;
      if ((b as { active?: boolean }).active === false) continue;
      if (close(b.x, b.z)) return who(b.role);
    }
    if (this.net) for (const r of this.net.remotes.map.values()) if (r.visible && r.cur && !r.cur.interior && close(r.held.x, r.held.z)) return who("player");
    return "";
  }

  private wild(): string {
    this.wildMsg = true;
    const p = this.o.getState().player;
    if (Math.random() < 0.6) audio.play("dogHowl", { x: p.x + 300, y: p.y, z: p.z - 200 }, { gain: 0.5, ref: 80, delay: 1.2, reverb: 0.5, pitch: 1.4 });
    return "none";
  }

  // ------------------------------------------------------------------ flares

  private launchFlare(from: THREE.Vector3, dir: THREE.Vector3, ghost: boolean): void {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow(), color: "#ff4a2a", blending: THREE.AdditiveBlending, depthWrite: false, transparent: true }));
    sprite.scale.setScalar(1.6);
    const core = new THREE.Mesh(new THREE.SphereGeometry(0.05, 6, 4), new THREE.MeshBasicMaterial({ color: "#fff0e0" }));
    sprite.position.copy(from);
    core.position.copy(from);
    this.group.add(sprite, core);
    this.flares.push({ sprite, core, p: sprite.position, v: dir.clone().multiplyScalar(48), age: 0, life: 9, ghost, landed: false });
  }

  private updateFlares(dt: number, s: SimState): void {
    const w = this.o.world;
    for (let i = this.flares.length - 1; i >= 0; i--) {
      const f = this.flares[i];
      f.age += dt;
      if (!f.landed) {
        const steps = Math.max(1, Math.ceil((f.v.length() * dt) / 0.4));
        const h = dt / steps;
        for (let k = 0; k < steps && !f.landed; k++) {
          const sp = f.v.length();
          f.v.multiplyScalar(1 / (1 + 0.025 * sp * h));
          f.v.y -= 9.81 * h * (f.age > 1.2 ? 0.35 : 1); // burning, tumbling slowly down
          O.copy(f.p);
          f.p.addScaledVector(f.v, h);
          const g = w.heightAt(f.p.x, f.p.z);
          if (f.p.y <= g + 0.05) {
            f.p.y = g + 0.05;
            f.landed = true;
            f.life = Math.min(f.life, f.age + 3.5);
            this.puffs.spawn(f.p.x, f.p.z, 0.3, 0, 0);
            break;
          }
          if (!f.ghost && f.age < 2.5) this.flareHit(f, s);
        }
      }
      const fl = 0.85 + Math.random() * 0.3;
      f.sprite.scale.setScalar((f.landed ? 1.1 : 1.6) * fl);
      f.core.position.copy(f.p);
      if (f.age > f.life) {
        this.group.remove(f.sprite, f.core);
        f.sprite.material.dispose();
        (f.core.material as THREE.Material).dispose();
        f.core.geometry.dispose();
        this.flares.splice(i, 1);
      }
    }
  }

  private flareHit(f: Flare, s: SimState): void {
    const d = V.copy(f.v).normalize();
    for (const b of this.o.npcs.hittables(HITTABLE)) {
      if (b.fight && (b.fight.mode === "down" || b.fight.mode === "air")) continue;
      if (Math.hypot(b.x - f.p.x, b.z - f.p.z) > b.r + 0.25 || f.p.y < b.y || f.p.y > b.y + b.h + 0.15) continue;
      const fl = Math.hypot(d.x, d.z) || 1;
      const kind = b.kind as string;
      if (kind === "deer" || b.role === "reindeer") this.o.npcs.launch(b, (d.x / fl) * 2.5, 0.5, (d.z / fl) * 2.5, 2.5);
      else {
        this.o.npcs.hitBody(b, d.x / fl, d.z / fl, { range: 0, dmg: GUNS.flaregun.dmg, push: GUNS.flaregun.push, burst: "" });
        if (kind !== "bear" && kind !== "moose") { // (moose)
          this.o.npcs.say(FLARE_LINES[Math.floor(Math.random() * FLARE_LINES.length)], b.x, b.y + b.h + 0.3, b.z);
          this.cmd({ a: "fired", w: "flaregun", hitOnly: true, heat: "escalate", reason: "Shooting people with a flare pistol", text: "★★★ You hit someone with a signal flare. Mountain rescue is not coming. The poliisi are." });
        }
      }
      f.v.multiplyScalar(-0.15);
      f.landed = true;
      f.life = Math.min(f.life, f.age + 2.5);
      if (this.last) this.last.hits.push(`flare:${b.role ?? kind}`);
      return;
    }
    if (!this.net) return;
    for (const [id, r] of this.net.remotes.map) {
      const c = r.cur;
      if (!r.visible || !c || c.interior || (c.mode !== "walk" && c.mode !== "ski")) continue;
      if (Math.hypot(r.held.x - f.p.x, r.held.z - f.p.z) > 0.6 || f.p.y < r.held.y || f.p.y > r.held.y + 1.95) continue;
      this.net.shotHit(id, weaponIndex("flaregun"));
      this.cmd({ a: "fired", w: "flaregun", hitOnly: true, heat: "escalate", reason: "Shooting people with a flare pistol" });
      f.landed = true;
      f.life = Math.min(f.life, f.age + 2.5);
      void s;
      return;
    }
  }

  // ------------------------------------------------------------------ other players' shots

  private remoteShot(id: number, wi: number, ax: number, az: number, yaw: number, pitch: number): void {
    const gun = weaponAt(wi);
    if (!isGun(gun) || !this.net) return;
    const r = this.net.remotes.map.get(id);
    const def = GUNS[gun];
    r && ((r.aimUntil = performance.now() / 1000 + 1.6), (r.aimPitch = pitch));
    const s = this.o.getState();
    const y0 = r?.visible ? r.held.y : this.o.world.heightAt(ax, az);
    const m = (r && this.o.view.otherMuzzle(id, new THREE.Vector3())) ?? new THREE.Vector3(ax - Math.sin(yaw) * 0.8, y0 + 1.4, az - Math.cos(yaw) * 0.8);
    const dir = new THREE.Vector3(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
    if (r?.visible && !s.interior) this.muzzleFlash(m, gun === "flaregun" ? 0.5 : 0.9);
    // indoors you still hear it, muffled by distance anyway
    audio.play("gunshot", { x: m.x, y: m.y, z: m.z }, { gain: 0.9, variant: def.snd, ref: 6 });
    if (gun !== "flaregun") audio.play("gunshot", null, { gain: 0.25, variant: 3, delay: 0.6 + Math.random() * 0.5 });
    if (s.interior) return;
    if (def.flare) this.launchFlare(m, dir, true);
    else {
      // where it went (visual only: their client resolves the hits)
      const { t, hit } = this.cast(m, dir, 0.2, def.range, s, true);
      if (hit.k !== "none") {
        M.copy(m).addScaledVector(dir, t);
        this.puffs.spawn(M.x, M.z, gun === "rifle" ? 0.5 : 0.3, -dir.x, -dir.z, M.y);
      }
    }
    // the locals near them run for it (huntheat: in a settled place; a shot out in the hunting woods is just a shot)
    if (this.place(ax, az)) this.o.npcs.panic(ax, az, gun === "flaregun" ? 20 : 45, SHOUTS);
    this.hunt?.shot(ax, az, gun, true); // (hunt) and so do the animals
  }

  // ------------------------------------------------------------------ the Erä-Pöllö hunting counter (Ski Rental)

  /** Extra entries for the rental counter menu. */
  menuEntries(s: SimState, ids: GunId[] = ["pistol", "rifle", "shotgun", "flaregun"], seller = "Erä-Pöllö"): MenuEntry[] {
    const out: MenuEntry[] = [];
    const g = s.crime?.guns ?? {};
    for (const id of ids) {
      const def = GUNS[id], w = WEAPONS[id];
      if (g[id] === undefined) out.push({ kind: "action", id: `crime:gun:buy:${id}`, label: `${seller}: ${w.name.toLowerCase()} + ${def.box} ${def.ammoName}`, price: def.price });
      else out.push({ kind: "action", id: `crime:gun:ammo:${id}`, label: `${seller}: ${def.ammoName} ×${def.box} (you have ${g[id]})`, price: def.boxPrice });
    }
    return out;
  }

  /** A pick from menuEntries: true if it was ours. */
  onPick(e: MenuEntry): boolean {
    const m = /^crime:gun:(buy|ammo):(\w+)$/.exec(e.id);
    if (!m || !isGun(m[2])) return false;
    this.cmd({ a: "gun", op: m[1] as "buy" | "ammo", w: m[2] });
    audio.play("cash", null, { gain: 0.6 });
    return true;
  }

  // ------------------------------------------------------------------ per frame

  update(dt: number, paused: boolean): void {
    const s = this.o.getState();
    const step = paused ? 0 : dt;
    const id = this.drawn(s);
    if (!id) this.aimHeld = this.triggerHeld = false;
    this.cd = Math.max(0, this.cd - step);
    // holding the trigger keeps firing at the gun's own pace (bolt / pump / semi-auto); never dry-clicks on repeat
    if (id && this.triggerHeld && !paused && this.cd <= 0 && (s.crime?.guns?.[id] ?? 0) > 0) this.fire(s, id);
    const want = id && this.aimHeld && (s.brawl?.downT ?? 0) <= 0 ? 1 : 0;
    this.aim += (want - this.aim) * Math.min(1, dt * (want ? 9 : 7));
    if (this.aim < 0.005) this.aim = 0;
    const rig = this.rig;
    if (rig) {
      rig.aim = this.aim;
      // aiming: the body turns with the camera
      if (this.aim > 0.3 && !paused) s.player.yaw = rig.yaw;
    }
    // the pose: low ready .. shouldered, arms following the camera's elevation
    const av = this.o.avatar.hold;
    av.gun = id;
    av.aim = this.aim;
    av.aimPitch = this.camera ? Math.asin(Math.max(-1, Math.min(1, this.camera.getWorldDirection(V).y))) + 0.1 : 0;
    // flash
    if (this.flashT > 0) {
      this.flashT -= dt;
      if (this.flashT <= 0) this.flash.visible = false;
    }
    this.puffs.update(step);
    this.updateFlares(step, s);
    // HUD
    // faint crosshair from the hip (shots go where the camera looks), solid while aiming
    this.cross.style.opacity = id ? String(Math.max(0.35, Math.min(1, this.aim))) : "0";
    const ammo = id ? (s.crime?.guns?.[id] ?? 0) : 0;
    const key = id ? `${id}:${ammo}:${this.cd > 0 ? 1 : 0}` : "";
    if (key !== this.lastHudKey) {
      this.lastHudKey = key;
      this.ammoEl.style.display = id ? "block" : "none";
      if (id) this.ammoEl.textContent = `${WEAPONS[id].name} · ${ammo} ${GUNS[id].ammoName}${this.cd > 0 ? " · …" : ""}`;
    }
  }

  /** Equipment wheel helper (src/player/wheels.ts): owned guns and the drawn one. */
  wheelInfo(s: SimState): { owned: GunId[]; drawn: GunId | null } {
    const c = s.crime?.weapon?.id;
    return { owned: ownedGuns(s), drawn: isGun(c) ? c : null };
  }

  debug(): Record<string, unknown> {
    const s = this.o.getState();
    return { drawn: this.drawn(s), aim: this.aim, cd: this.cd, guns: s.crime?.guns ?? null, flares: this.flares.length, last: this.last };
  }
}
