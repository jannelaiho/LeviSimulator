import * as THREE from "three";
import type { SimState } from "../sim";
import type { Net } from "../net";
import { registerAction, PRIORITY, aimAt } from "../player/actions";
import { canGrab, hookBack, hookOf, isReversing, mateSpread, mustRelease, pullYaw, ropePull, towedRiders, type RopePull } from "./rope";
import { TOW_TANDEM_ENABLED } from "../flags";
import { currentVehicle } from "../sim/vehicle";
import { RopeEar } from "./ropeEar";
import { audio } from "../audio";
import { towToWire, towerOf } from "./wire";
import { towLoad } from "../sim/towLoad";

const MAX_ROPES = 6;
const DRAW_RANGE = 160;
const MYSELF = -1;

interface Candidate {
  id: number;
  nick: string;
  x: number;
  z: number;
}

export class Tow {
  towing = -1;
  private readonly hook = { x: 0, z: 0 };
  private readonly pull: RopePull = { ax: 0, az: 0, dist: 0 };
  private readonly cand: Candidate = { id: -1, nick: "", x: 0, z: 0 };
  private readonly ropes: THREE.Line[] = [];
  private readonly ends: Float32Array[] = [];
  private readonly prevHook = { x: 0, z: 0 };
  private readonly ear = new RopeEar();
  private reversing = false;
  private tracked = -1;
  private loadT = 0;
  private ownKind = "snowmobile";

  constructor(
    scene: THREE.Scene,
    private readonly net: Net,
    private readonly getState: () => SimState,
    private readonly sledding: () => boolean,
  ) {
    const mat = new THREE.LineBasicMaterial({ color: 0x2a2622 });
    for (let i = 0; i < MAX_ROPES; i++) {
      const g = new THREE.BufferGeometry();
      const a = new Float32Array(6);
      g.setAttribute("position", new THREE.BufferAttribute(a, 3));
      const l = new THREE.Line(g, mat);
      l.frustumCulled = false;
      l.visible = false;
      scene.add(l);
      this.ropes.push(l);
      this.ends.push(a);
    }
    net.towBits = () => (this.towing >= 0 ? towToWire(this.towing) : 0);
    net.towDriver = () => this.towing;
    net.towYaw = () => (TOW_TANDEM_ENABLED && this.towing >= 0 ? pullYaw(this.pull) : null);
    this.registerActions();
  }

  private canSki(s: SimState): boolean {
    const p = s.player;
    if (p.mode !== "ski" || s.interior || s.blackout) return false;
    // a sled keeps its own wire code and carries the tow in it; XC skis are left out: the tow code would replace their stride code
    return p.butt ? this.sledding() : !s.stats.xcSkis;
  }

  private towedBy(driver: number): number {
    let n = 0;
    for (const r of this.net.remotes.map.values()) if (r.cur?.mode === "ski" && towerOf(r.cur.vcol) === driver) n++;
    return n + (this.towing === driver ? 1 : 0);
  }

  private find(s: SimState): Candidate | null {
    if (!this.net.client.isOnline) return null;
    let best = Infinity;
    let found = false;
    for (const [id, r] of this.net.remotes.map) {
      const c = r.visible ? r.car : null;
      if (!c) continue;
      hookOf(c.x, c.z, c.yaw, this.hook, hookBack(c.kind));
      const d = Math.hypot(this.hook.x - s.player.x, this.hook.z - s.player.z);
      // only from behind: beside or in front of the machine E still hops in as a passenger
      const behind = (s.player.x - c.x) * -Math.sin(c.yaw) + (s.player.z - c.z) * -Math.cos(c.yaw);
      if (d >= best || !canGrab(c.kind, c.speed, d, behind, this.towedBy(id))) continue;
      best = d;
      found = true;
      this.cand.id = id;
      this.cand.nick = r.nick;
      this.cand.x = this.hook.x;
      this.cand.z = this.hook.z;
    }
    return found ? this.cand : null;
  }

  private registerActions(): void {
    // above "Hop in" (PRIORITY.vehicle), which the rear zone would otherwise always lose to; on a sled above "Get up"
    for (const [id, priority] of [
      ["tow:grab", PRIORITY.vehicle + 10],
      ["tow:grab-sled", PRIORITY.seat + 10],
    ] as const) {
      const sled = id === "tow:grab-sled";
      registerAction({
        id,
        priority,
        focus: "mobile",
        label: (s) => {
          if (this.towing >= 0 || !this.canSki(s) || !!s.player.butt !== sled) return null;
          const c = this.find(s);
          return c ? `Grab ${c.nick}'s tow rope` : null;
        },
        aim: (s) => {
          const c = this.find(s);
          return c ? aimAt(s.player.x, s.player.z, s.player.yaw, c.x, c.z) : 0;
        },
        run: (s) => {
          if (!!s.player.butt !== sled) return false;
          const c = this.find(s);
          if (!c) return false;
          this.towing = c.id;
        },
      });
    }
    registerAction({
      id: "tow:release",
      priority: PRIORITY.seat + 5,
      label: (s) => (this.towing >= 0 && this.canSki(s) ? "Let go of the rope" : null),
      run: () => {
        if (this.towing < 0) return false;
        this.towing = -1;
      },
    });
  }

  tick(s: SimState, dt: number): void {
    this.countLoad(dt);
    if (this.towing < 0) {
      this.tracked = -1;
      return;
    }
    const p = s.player;
    const r = this.net.remotes.map.get(this.towing);
    const c = r?.visible ? r.car : null;
    if (!c || mustRelease(c.kind, c.speed, 0) || !this.canSki(s) || !this.net.client.isOnline) {
      this.towing = -1;
      return;
    }
    hookOf(c.x, c.z, c.yaw, this.hook, hookBack(c.kind));
    if (TOW_TANDEM_ENABLED) {
      if (this.tracked !== this.towing) {
        this.tracked = this.towing;
        this.reversing = false;
        this.prevHook.x = this.hook.x;
        this.prevHook.z = this.hook.z;
      }
      this.reversing = isReversing(this.prevHook, this.hook, c.yaw, c.speed, this.reversing);
    }
    const along = this.reversing ? -c.speed : c.speed;
    ropePull(p.x, p.z, p.vx, p.vz, this.hook.x, this.hook.z, -Math.sin(c.yaw) * along, -Math.cos(c.yaw) * along, this.pull);
    if (mustRelease(c.kind, 0, this.pull.dist)) {
      this.towing = -1;
      return;
    }
    p.vx += this.pull.ax * dt;
    p.vz += this.pull.az * dt;
    if (TOW_TANDEM_ENABLED) this.spreadFromMates(p, c.yaw, dt);
  }

  private spreadFromMates(p: SimState["player"], yaw: number, dt: number): void {
    const rx = Math.cos(yaw);
    const rz = -Math.sin(yaw);
    for (const r of this.net.remotes.list) {
      if (!r.visible || r.cur?.mode !== "ski" || towerOf(r.cur.vcol) !== this.towing) continue;
      const dx = r.cur.x - p.x;
      const dz = r.cur.z - p.z;
      const a = mateSpread(dx * rx + dz * rz, dx * rz - dz * rx, this.net.selfId > r.id);
      p.vx += rx * a * dt;
      p.vz += rz * a * dt;
    }
  }

  private countLoad(dt: number): void {
    this.loadT -= dt;
    if (this.loadT > 0) return;
    this.loadT = 0.25;
    this.ownKind = currentVehicle(this.getState())?.kind ?? "snowmobile";
    const self = this.net.selfId;
    if (self < 0 || !this.net.client.isOnline) towLoad.riders = 0;
    else if (TOW_TANDEM_ENABLED) towLoad.riders = towedRiders(this.net.remotes.map, self, self, this.towing);
    else towLoad.riders = this.towedBy(self);
  }

  /** The rope is heard where the rider stands. While `quiet` the changes pass unheard, so they do not all sound afterwards. */
  private listen(rider: number, driver: number, length: number, at: { x: number; y: number; z: number }, quiet: boolean): void {
    const heard = this.ear.hear(rider, driver, length);
    if (!heard || quiet) return;
    if (heard === "hook") audio.playOutdoors("clack", at.x, at.y + 1, at.z, { gain: 0.7, pitch: 1.3 });
    else audio.playOutdoors("treeCrack", at.x, at.y + 1, at.z, { gain: 0.6 });
  }

  private ropeLength(driver: number, x: number, z: number): number {
    const p = this.getState().player;
    const car = this.net.remotes.map.get(driver)?.car;
    if (driver === this.net.selfId) hookOf(p.x, p.z, p.yaw, this.hook, hookBack(this.ownKind));
    else if (car) hookOf(car.x, car.z, car.yaw, this.hook, hookBack(car.kind));
    else return 0;
    return Math.hypot(this.hook.x - x, this.hook.z - z);
  }

  sounds(paused: boolean): void {
    this.listen(MYSELF, this.towing, this.pull.dist, this.getState().player, paused);
    for (const [id, r] of this.net.remotes.map) {
      const cur = r.visible ? r.cur : null;
      if (!cur) {
        this.ear.forget(id);
        continue;
      }
      const driver = cur.mode === "ski" ? towerOf(cur.vcol) : -1;
      this.listen(id, driver, driver >= 0 ? this.ropeLength(driver, cur.x, cur.z) : 0, cur, paused);
    }
  }

  frame(): void {
    const s = this.getState();
    const p = s.player;
    let n = 0;
    if (this.net.client.isOnline) {
      const self = this.net.selfId;
      const drive = p.mode === "drive";
      for (const r of this.net.remotes.map.values()) {
        const cur = r.cur;
        // vcol is a paint colour in other modes
        if (n >= MAX_ROPES || !r.visible || !cur || cur.mode !== "ski") continue;
        const d = towerOf(cur.vcol);
        if (d < 0) continue;
        const e = this.ends[n];
        if (d === self) {
          if (!drive) continue;
          hookOf(p.x, p.z, p.yaw, this.hook, hookBack(this.ownKind));
          e[0] = this.hook.x;
          e[1] = p.y + 0.5;
          e[2] = this.hook.z;
        } else {
          const c = this.net.remotes.map.get(d)?.car;
          if (!c) continue;
          hookOf(c.x, c.z, c.yaw, this.hook, hookBack(c.kind));
          e[0] = this.hook.x;
          e[1] = c.y + 0.5;
          e[2] = this.hook.z;
        }
        if (Math.hypot(e[0] - p.x, e[2] - p.z) > DRAW_RANGE) continue;
        e[3] = cur.x;
        e[4] = cur.y + 1;
        e[5] = cur.z;
        this.show(n++);
      }
      if (this.towing >= 0 && n < MAX_ROPES) {
        const c = this.net.remotes.map.get(this.towing)?.car;
        if (c) {
          const e = this.ends[n];
          hookOf(c.x, c.z, c.yaw, this.hook, hookBack(c.kind));
          e[0] = this.hook.x;
          e[1] = c.y + 0.5;
          e[2] = this.hook.z;
          e[3] = p.x;
          e[4] = p.y + 1;
          e[5] = p.z;
          this.show(n++);
        }
      }
    }
    for (let i = n; i < MAX_ROPES; i++) this.ropes[i].visible = false;
  }

  private show(i: number): void {
    const l = this.ropes[i];
    l.visible = true;
    (l.geometry.getAttribute("position") as THREE.BufferAttribute).needsUpdate = true;
  }

  debugHold(driver: number): void {
    this.towing = driver;
  }
}
