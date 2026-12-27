import { deed } from "../sim/deeds";
import * as THREE from "three";
import type { Happening } from "../events/schedule";
import type { SimState } from "../sim";
import { Actors, type Actor } from "../events/actors";
import { makeVehicleModel, disposeModel, type VehicleModel } from "../drive/models";
import { defineFeature } from "../features/context";
import { audio, type PlayOpts } from "../audio";
import { Repeat } from "../audio/repeat";
import { FEAT, type Look } from "../npc/rig";
import { PRIORITY, registerAction } from "../player/actions";
import { addHelp } from "../legend/state";
import { addMesh } from "../render/addMesh";
import { CALL_LINE, LOADED_AT_S, LOAD_LINE, newFrame, patrolAt, sledAt, smooth, WAIT_LINE, yawOf } from "./rules";
import { RescueJob, type JobDeps, type Patrol } from "./job";
import { RESCUE_QID } from "./proto";
import { newStoodStill } from "../net/stoodStill";
import { artMaterial } from "../art/hooks";
import { hangsFrom } from "../tow/rope";
import { onTilted, type Placed } from "../player/vehicleSeat";

declare module "../sim/deeds" {
  interface Deeds {
    skier: true;
  }
}

declare module "../features/context" {
  interface Handles {
    rescue: Rescue;
  }
}

/** the lying pose's head points along this offset from the actor's yaw */
const LIE_YAW = Math.PI;
/** seconds the skier takes to slide across onto the rescue sled, ending when they are loaded */
const SLIDE_S = 1.2;
const DRIVER_Z = 0.3;
const PILLION_Z = 0.95;
const UNDER: Placed = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 };
const SEAT = { x: 0, y: 0, z: 0 };

const mats = {
  ski: artMaterial("things", new THREE.MeshLambertMaterial({ color: "#2f6f8f" })),
  shell: artMaterial("things", new THREE.MeshLambertMaterial({ color: "#e8701a" })),
  rail: artMaterial("things", new THREE.MeshLambertMaterial({ color: "#2a2d31" })),
  blanket: artMaterial("things", new THREE.MeshLambertMaterial({ color: "#c8372d" })),
};
const col = (hex: string) => new THREE.Color(hex);

/** the skier's lost skis stuck crossed upright in the snow, as the patrol marks a casualty */
function buildMarker(): THREE.Group {
  const g = new THREE.Group();
  const ski = new THREE.BoxGeometry(0.1, 1.5, 0.02);
  for (const s of [-1, 1]) {
    const o = new THREE.Mesh(ski, mats.ski);
    o.position.set(s * 0.1, 0.7, 0);
    o.rotation.z = s * 0.3;
    o.rotation.x = 0.12;
    o.castShadow = true;
    g.add(o);
  }
  return g;
}

function buildSled(): THREE.Group {
  const g = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number) => addMesh(g, geo, m, x, y, z);
  add(new THREE.BoxGeometry(0.78, 0.1, 1.9), mats.shell, 0, 0.1, 0);
  for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.06, 0.22, 1.9), mats.shell, s * 0.4, 0.2, 0);
  add(new THREE.BoxGeometry(0.78, 0.22, 0.06), mats.shell, 0, 0.2, 0.95);
  const nose = add(new THREE.BoxGeometry(0.78, 0.1, 0.5), mats.shell, 0, 0.2, -1.05);
  nose.rotation.x = 0.45;
  add(new THREE.BoxGeometry(0.62, 0.05, 1.5), mats.blanket, 0, 0.2, 0.1);
  add(new THREE.BoxGeometry(0.05, 0.05, 1.5), mats.rail, 0, 0.18, -1.9);
  return g;
}

function patrolLook(l: Look): void {
  l.jacket = col("#c8372d");
  l.pants = col("#1d2228");
  l.hat = col("#f1f1ee");
  l.hatType = 1;
  l.hatless = false;
  l.accent = col("#f2c230");
  l.feat = (l.feat ?? 0) | FEAT.REFLECT;
}
function skierLook(l: Look): void {
  l.jacket = col("#3c7bd6");
  l.pants = col("#26303a");
  l.hat = col("#e8c53a");
  l.hatType = 1;
  l.hatless = false;
  l.feat = (l.feat ?? 0) | FEAT.GOGGLES_UP;
}

const onFeet = (s: SimState): boolean =>
  !s.interior && !s.blackout && !s.player.bench && !(s.brawl?.downT ?? 0) && (s.player.mode === "walk" || s.player.mode === "ski");
/** an E pressed just after the prompt went must not make a passenger roll off the sled */
const CARED_S = 2;
/** with a friend this near, a slow sled waits for the push so they can sit down behind */
const FRIEND_M = 15;
const WAIT_SPEED = 3;

export class Rescue {
  readonly group = buildMarker();
  readonly sled = buildSled();
  readonly job: RescueJob;
  private sm: VehicleModel | null = null;
  private drawn: Patrol | null = null;
  private fr = newFrame();
  private sp = { x: 0, z: 0 };
  private readonly plea = new Repeat(7, 12);
  private groans = false;
  private could = false;
  /** seconds left in which the prompt has only just gone */
  private justCared = 0;
  readonly motor = { active: false, type: 3, x: 0, y: 0, z: 0, v: 0 };

  constructor(
    private o: Omit<JobDeps, "sound"> & {
      heightAt: (x: number, z: number) => number;
      actors: Actors;
      scene: THREE.Object3D;
    },
  ) {
    this.group.visible = false;
    this.sled.visible = false;
    this.job = new RescueJob({ ...o, sound: (what, x, z) => this.heard(what, x, z) });
  }

  private heard(what: Parameters<NonNullable<JobDeps["sound"]>>[0], x: number, z: number): void {
    if (what === "home") this.sound("cheer", x, z, { gain: 0.6 });
    else if (what === "calmed") this.sound("hail", x, z, { gain: 0.4, pitch: 0.85 });
    else this.sound("thump", x, z, { gain: what === "dropped" ? 0.5 : 0.6 });
    if (what === "loaded") this.sound("groan", x, z, { gain: 0.6, pitch: 1.15, delay: 0.2 });
  }

  private ground(x: number, z: number): number {
    const g = this.o.heightAt(x, z);
    return Number.isFinite(g) ? g : 0;
  }

  private sound(name: string, x: number, z: number, opts: PlayOpts): void {
    audio.playOutdoors(name, x, this.ground(x, z) + 0.6, z, opts);
  }

  private actor(key: string, look: (l: Look) => void, role: "skier" | "local") {
    return this.o.actors.get(key, "ski", role, look);
  }

  update(dt: number, px: number, pz: number, vx: number, vz: number, sledding: boolean): void {
    this.job.update(dt, px, pz, vx, vz, sledding);
    const can = this.job.canCare(px, pz);
    this.justCared = this.could && !can ? CARED_S : Math.max(0, this.justCared - dt);
    this.could = can;
    this.o.actors.begin();
    if (this.job.patrol !== this.drawn) this.swapPatrol(this.job.patrol);
    if (this.drawn) this.drawPatrol(this.drawn);
    else this.drawSkier();
    this.plead(dt);
    this.o.actors.end();
  }

  private plead(dt: number): void {
    const c = this.job.cas;
    if (!c || (c.phase !== "down" && (this.job.calm || !this.job.shared)) || !this.plea.tick(dt)) return;
    this.groans = !this.groans;
    if (this.groans) this.sound("groan", c.x, c.z, { gain: 0.6, pitch: 1.15 });
    else this.sound("hail", c.x, c.z, { gain: 0.7, ref: 9 });
  }

  /** the skier lying on the slope (or on the player's sled, trailing behind), their lost skis beside them */
  private drawSkier(): void {
    const live = this.job.cas;
    this.group.visible = !!live;
    this.sled.visible = false;
    if (!live) {
      this.o.actors.remove("rescue:skier");
      return;
    }
    const y = this.ground(live.x, live.z);
    this.group.position.set(live.x + Math.cos(live.yaw) * 0.9, y, live.z - Math.sin(live.yaw) * 0.9);
    this.group.visible = live.phase === "down";
    const a = this.actor("rescue:skier", skierLook, "skier");
    this.o.actors.set(a, live.x, y + (live.phase === "loaded" ? 0.1 : 0), live.z, live.yaw + LIE_YAW, this.job.calm ? "lie" : "hurt");
  }

  private drawPatrol(p: Patrol): void {
    const A = this.o.actors;
    const f = patrolAt(p.run, p.t, this.fr);
    const sm = this.sm!.root;
    const sy = Math.sin(f.yaw);
    const cy = Math.cos(f.yaw);
    const gy = this.ground(f.x, f.z);
    sm.position.set(f.x, gy, f.z);
    const m = this.motor;
    m.active = true;
    m.x = f.x;
    m.y = gy;
    m.z = f.z;
    m.v = f.speed;
    sm.rotation.order = "YXZ";
    sm.rotation.y = f.yaw;
    sm.rotation.x = Math.atan2(this.ground(f.x - sy * 1.2, f.z - cy * 1.2) - this.ground(f.x + sy * 1.2, f.z + cy * 1.2), 2.4);
    const sl = sledAt(f.x, f.z, f.yaw, this.sp);
    const sgy = this.ground(sl.x, sl.z);
    this.sled.visible = true;
    this.sled.position.set(sl.x, sgy, sl.z);
    this.sled.rotation.order = "YXZ";
    this.sled.rotation.y = f.yaw;
    this.sled.rotation.x = Math.atan2(this.ground(sl.x - sy, sl.z - cy) - this.ground(sl.x + sy, sl.z + cy), 2);
    this.group.visible = false;

    const drv = this.actor("rescue:driver", patrolLook, "local");
    UNDER.x = f.x;
    UNDER.y = gy;
    UNDER.z = f.z;
    UNDER.yaw = f.yaw;
    UNDER.pitch = drv.pitch = sm.rotation.x;
    onTilted(UNDER, 0, 0, DRIVER_Z, SEAT);
    A.set(drv, SEAT.x, SEAT.y, SEAT.z, f.yaw, "ride");
    onTilted(UNDER, 0, 0, PILLION_Z, SEAT);
    const seatX = SEAT.x;
    const seatZ = SEAT.z;
    const med = this.actor("rescue:medic", patrolLook, "local");
    const run = p.run;
    const kx = p.cx - run.dz * 0.8;
    const kz = p.cz + run.dx * 0.8;
    const t = f.tend;
    if (f.stage === "approach" || f.stage === "leave" || t > 6.9) {
      med.pitch = sm.rotation.x;
      A.set(med, seatX, SEAT.y, seatZ, f.yaw, "ride");
    } else if (t < 1.4) {
      this.walk(med, seatX, seatZ, kx, kz, t / 1.4);
    } else if (t < 5.4) {
      A.set(med, kx, this.ground(kx, kz), kz, yawOf(p.cx - kx, p.cz - kz), "kneel");
    } else {
      this.walk(med, kx, kz, seatX, seatZ, Math.min(1, (t - 5.4) / 1.5));
    }

    // the skier waves from the ground until the medic has them on the sled
    const sk = this.actor("rescue:skier", skierLook, "skier");
    const ground = this.ground(p.cx, p.cz);
    if (f.stage === "approach" || (f.stage === "tend" && t < LOADED_AT_S - SLIDE_S)) {
      A.set(sk, p.cx, ground, p.cz, LIE_YAW, this.job.calm ? "lie" : "hurt");
    } else {
      const u = f.stage === "tend" ? smooth(Math.min(1, (t - (LOADED_AT_S - SLIDE_S)) / SLIDE_S)) : 1;
      A.set(sk, p.cx + (sl.x - p.cx) * u, ground + (sgy + 0.1 - ground) * u, p.cz + (sl.z - p.cz) * u, f.yaw + LIE_YAW, "hurt");
    }
  }

  private walk(a: Actor, x0: number, z0: number, x1: number, z1: number, u: number): void {
    const x = x0 + (x1 - x0) * u;
    const z = z0 + (z1 - z0) * u;
    this.o.actors.set(a, x, this.ground(x, z), z, yawOf(x1 - x0, z1 - z0), u < 1 ? "walk" : "idle", u < 1 ? 1.5 : 0);
  }

  private swapPatrol(p: Patrol | null): void {
    if (this.sm) disposeModel(this.sm);
    this.sm = null;
    this.drawn = p;
    if (p) {
      this.sm = makeVehicleModel("snowmobile", "#c8372d");
      if (this.sm.beam) this.sm.beam.visible = false;
      this.o.scene.add(this.sm.root);
      return;
    }
    for (const k of ["driver", "medic", "skier"]) this.o.actors.remove(`rescue:${k}`);
    this.sled.visible = false;
    this.motor.active = false;
  }

  canTake(px: number, pz: number): boolean {
    return this.job.canTake(px, pz);
  }
  call(): string {
    if (!this.job.call()) return "";
    audio.play("beep", null, { gain: 0.7 });
    return CALL_LINE;
  }
  load(): string {
    return this.job.load() ? LOAD_LINE : "";
  }
  canCare(px: number, pz: number, aboard: boolean): boolean {
    return (aboard && this.justCared > 0) || this.job.canCare(px, pz);
  }
  care(px: number, pz: number): void {
    if (this.job.canCare(px, pz)) this.job.care();
  }
  dispose(): void {
    this.swapPatrol(null);
  }
  force(x: number, z: number): void {
    this.job.force(x, z);
  }
}

export default defineFeature("rescue", {
  after: ["events", "sledHill", "net", "join"],
  mount(ctx) {
    const events = ctx.get("events");
    const sled = ctx.get("sledHill");
    const join = ctx.get("join");
    const net = ctx.get("net");
    let room = "";
    const actors = new Actors();
    const r = new Rescue({
      heightAt: (x, z) => ctx.world.heightAt(x, z),
      base: () => ({ x: events.places.torch.base[0], z: events.places.torch.base[1] }),
      pay: (eur, text) => ctx.push({ type: "crime", cmd: { a: "gain", amount: eur, text, kind: "good" } }),
      addStanding: () => addHelp(ctx.state()),
      towedHome: () => deed(ctx.state(), "skier"),
      actors,
      scene: ctx.scene,
      say: (text) => ctx.toast(text, "good"),
      friends: {
        self: () => (net.client.isOnline ? net.selfId : 0),
        room: () => room,
        nick: (id) => net.remotes.map.get(id)?.nick ?? "A friend",
        motion: (id, out) => {
          const p = net.remotes.map.get(id);
          if (!p?.cur || p.cur.interior) return false;
          out.x = p.cur.x;
          out.z = p.cur.z;
          out.vx = p.velocityX;
          out.vz = p.velocityZ;
          return true;
        },
        pulled: (id) => net.client.isOnline && ctx.state().player.mode === "drive" && hangsFrom(net.remotes.map, net.selfId, id),
        players: net.remotes.map,
        send: (op, data) => net.sendQuest(op, RESCUE_QID, data),
      },
    });
    const stoodStill = newStoodStill();
    const catchUp = (): void => {
      const secs = stoodStill();
      if (secs) r.job.slept(secs);
    };
    const stopListening = net.listenQuest(RESCUE_QID, (id, _nick, op, data) => {
      catchUp();
      r.job.hear(id, op, data);
    });
    const prevWelcome = net.onWelcome;
    net.onWelcome = (name, resumed) => {
      prevWelcome?.(name, resumed);
      r.job.witness.missedSome();
    };
    let minute = -1;
    let today: Happening | null = null;
    ctx.scene.add(r.group, r.sled);
    audio.motors.push(r.motor);
    // drawn by the NPC system's character batch, like the other scripted characters
    (ctx.npcs as { extras?: ((c: unknown) => void)[] }).extras?.push(actors.draw as (c: unknown) => void);
    ctx.onFrame("afterVehicles", (f) => {
      catchUp();
      const now = f.state.time;
      if (net.client.isOnline) room = net.client.room;
      // looked up about once a game minute: it builds the day's list
      if (Math.floor(now) !== minute) {
        minute = Math.floor(now);
        today = events.rules.active(now, "injured");
      }
      r.job.sync(today && now < today.end ? today : null, now);
      const p = f.state.player;
      // with others around the world goes on behind an open map
      r.update(f.paused && !net.client.isOnline ? 0 : f.dt, p.x, p.z, p.vx, p.vz, sled.driving);
    });
    sled.rescuing = (driver) => r.job.hauledBy(driver);
    sled.wanted = (x, z) => r.canTake(x, z) && friendNear(x, z);
    const friendNear = (x: number, z: number): boolean => {
      for (const f of net.remotes.list) if (f.cur && !f.cur.interior && Math.hypot(f.cur.x - x, f.cur.z - z) < FRIEND_M) return true;
      return false;
    };
    const near = (s: SimState): boolean => !s.interior && r.canTake(s.player.x, s.player.z);
    // a friend beside the skier must not take E away from the skier; alone the nearest thing wins as anywhere
    for (const withFriend of [true, false]) {
      const offered = (s: SimState): boolean => near(s) && friendNear(s.player.x, s.player.z) === withFriend;
      registerAction({
        id: withFriend ? "rescue.loadWithFriend" : "rescue.load",
        key: "E",
        blocks: withFriend,
        priority: PRIORITY.seat + 12,
        label: (s) => (sled.driving && offered(s) ? "Load the skier onto your sled" : null),
        run: (s) => {
          if (!sled.driving || !near(s)) return false;
          const wait = s.player.speed < WAIT_SPEED && friendNear(s.player.x, s.player.z) && sled.waitForPush();
          ctx.toast(wait ? r.load() + WAIT_LINE : r.load(), "good");
        },
        at: () => (r.job.cas ? { x: r.job.cas.x, z: r.job.cas.z, y: r.group.position.y } : null),
      });
      registerAction({
        id: withFriend ? "rescue.callWithFriend" : "rescue.call",
        key: "E",
        blocks: withFriend,
        priority: 736,
        // not while carrying a sled: E there sits down on it, which is how a tow starts
        label: (s) => (!sled.carry && offered(s) ? "Call ski patrol" : null),
        run: (s) => {
          if (sled.carry || !near(s)) return false;
          ctx.toast(r.call(), "good");
        },
        at: () => (r.job.cas ? { x: r.job.cas.x, z: r.job.cas.z, y: r.group.position.y } : null),
      });
    }
    const caring = (s: SimState): boolean => onFeet(s) && !join.busy && !sled.seatOffered(s) && r.canCare(s.player.x, s.player.z, !!s.player.butt);
    registerAction({
      id: "rescue.care",
      key: "E",
      blocks: true,
      priority: PRIORITY.seat + 13,
      focus: "mobile",
      label: (s) => (caring(s) ? "Keep the skier calm" : null),
      run: (s) => {
        if (!caring(s)) return false;
        r.care(s.player.x, s.player.z);
      },
      at: () => (r.job.cas ? { x: r.job.cas.x, z: r.job.cas.z, y: r.group.position.y } : null),
    });
    ctx.debug("rescue", r);
    ctx.onDispose(() => {
      stopListening();
      sled.wanted = null;
      sled.rescuing = null;
      net.onWelcome = prevWelcome;
      r.dispose();
      audio.motors.splice(audio.motors.indexOf(r.motor), 1);
      ctx.scene.remove(r.group, r.sled);
    });
    return r;
  },
});
