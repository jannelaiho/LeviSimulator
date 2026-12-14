/**
 * Injured skier (a seeded "injured" happening, events/schedule.ts): somebody lies on the Front Slope. Every client shows
 * the same skier at the same time; what a player does with them (call ski patrol, or tow them down on a sled to the
 * base) is local, like the lost wallet, and is remembered per skier so it is not paid twice. A called patrol is drawn
 * here too: a snowmobile with a rescue sled drives up from the base, a medic kneels by the skier, loads them and they
 * drive off; the skier and the medics are characters from the event actors, so they cost no draw calls of their own.
 * Debug: window.__levi.rescue (force(x, z) lays a skier there, state, claimed).
 */
import * as THREE from "three";
import { doneEncounters } from "../events/done";
import { Actors, type Actor } from "../events/actors";
import { makeVehicleModel, disposeModel, type VehicleModel } from "../drive/models";
import { defineFeature } from "../features/context";
import { FEAT, type Look } from "../npc/rig";
import { PRIORITY, registerAction } from "../player/actions";
import { addHelp } from "../legend/state";
import {
  CALL_LINE,
  DROP_LINE,
  LOADED_AT_S,
  LOAD_LINE,
  PATROL_FEE,
  PATROL_LINE,
  TOW_FEE,
  TOW_LINE,
  canReach,
  delivered,
  newFrame,
  patrolAt,
  planPatrol,
  sledAt,
  smooth,
  trail,
  yawOf,
  type Casualty,
  type PatrolRun,
} from "./rules";

declare module "../features/context" {
  interface Handles {
    rescue: Rescue;
  }
}

const CLAIMED_KEY = "levi.rescue.claimed";
/** the lying pose's head points along this offset from the actor's yaw */
const LIE_YAW = Math.PI;
/** seconds the skier takes to slide across onto the rescue sled, ending when they are loaded */
const SLIDE_S = 1.2;
/** from where along the machine (local z, +z is the rear) each rider sits */
const DRIVER_Z = 0.3;
const PILLION_Z = 0.95;

const mats = {
  ski: new THREE.MeshLambertMaterial({ color: "#2f6f8f" }),
  shell: new THREE.MeshLambertMaterial({ color: "#e8701a" }),
  rail: new THREE.MeshLambertMaterial({ color: "#2a2d31" }),
  blanket: new THREE.MeshLambertMaterial({ color: "#c8372d" }),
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

/** a rescue sled (akja): an orange shell with a rim, a blanket, and the tow bar forward */
function buildSled(): THREE.Group {
  const g = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number): THREE.Mesh => {
    const o = new THREE.Mesh(geo, m);
    o.position.set(x, y, z);
    o.castShadow = true;
    g.add(o);
    return o;
  };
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

interface Patrol {
  run: PatrolRun;
  /** seconds since the call */
  t: number;
  /** where the skier lay */
  cx: number;
  cz: number;
  /** the fee is paid and the claim recorded once the skier is on the sled */
  paid: boolean;
  sm: VehicleModel;
}

export class Rescue {
  /** the crossed skis that mark the skier */
  readonly group = buildMarker();
  readonly sled = buildSled();
  /** the skier now on the slope, or null */
  cas: Casualty | null = null;
  id = "";
  private patrol: Patrol | null = null;
  /** a skier laid by force() stays whatever the day brings */
  private forced = false;
  private claimed = ((): string => {
    try {
      return localStorage.getItem(CLAIMED_KEY) ?? "";
    } catch {
      return "";
    }
  })();
  private fr = newFrame();
  private sp = { x: 0, z: 0 };

  constructor(
    private o: {
      heightAt: (x: number, z: number) => number;
      base: () => { x: number; z: number };
      pay: (eur: number, text: string) => void;
      addStanding: () => boolean;
      actors: Actors;
      scene: THREE.Object3D;
    },
  ) {
    this.group.visible = false;
    this.sled.visible = false;
  }

  /** the happening's skier appears while it runs; a skier already being helped stays until done */
  sync(h: { id: string; x: number; z: number } | null): void {
    if (this.forced || (this.cas && this.cas.phase !== "down")) return;
    if (!h || h.id === this.claimed) {
      this.cas = null;
      this.id = "";
      this.group.visible = false;
      return;
    }
    if (this.id !== h.id) {
      this.id = h.id;
      this.cas = { x: h.x, z: h.z, yaw: 0, phase: "down", wait: 0 };
      this.group.rotation.y = 0;
    }
  }

  private ground(x: number, z: number): number {
    const g = this.o.heightAt(x, z);
    return Number.isFinite(g) ? g : 0;
  }

  private actor(key: string, look: (l: Look) => void, role: "skier" | "local") {
    return this.o.actors.get(key, "ski", role, look);
  }

  update(dt: number, px: number, pz: number, vx: number, vz: number, sledding: boolean): { line: string } | null {
    this.o.actors.begin();
    let out: { line: string } | null = null;
    const c = this.cas;
    if (c && c.phase === "loaded") {
      if (!sledding) {
        c.phase = "down";
        out = { line: DROP_LINE };
      } else {
        trail(c, px, pz, vx, vz, dt);
        const b = this.o.base();
        if (delivered(c, b.x, b.z)) {
          this.finish(c);
          this.o.pay(TOW_FEE, TOW_LINE(TOW_FEE, this.o.addStanding()));
        }
      }
    }
    if (this.patrol) this.runPatrol(dt);
    else this.drawSkier();
    this.o.actors.end();
    return out;
  }

  /** the skier lying on the slope (or on the player's sled, trailing behind), their lost skis beside them */
  private drawSkier(): void {
    const live = this.cas;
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
    this.o.actors.set(a, live.x, y + (live.phase === "loaded" ? 0.1 : 0), live.z, live.yaw + LIE_YAW, "hurt");
  }

  /** the called patrol: arrives, tends, loads and drives off; the fee is paid as the skier is loaded */
  private runPatrol(dt: number): void {
    const p = this.patrol!;
    const A = this.o.actors;
    p.t += dt;
    const f = patrolAt(p.run, p.t, this.fr);
    const sm = p.sm.root;
    const sy = Math.sin(f.yaw);
    const cy = Math.cos(f.yaw);
    const gy = this.ground(f.x, f.z);
    sm.position.set(f.x, gy, f.z);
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

    // the driver stays aboard; the pillion rider is the medic who gets off
    const drv = this.actor("rescue:driver", patrolLook, "local");
    A.set(drv, f.x + sy * DRIVER_Z, gy, f.z + cy * DRIVER_Z, f.yaw, "ride");
    const seatX = f.x + sy * PILLION_Z;
    const seatZ = f.z + cy * PILLION_Z;
    const med = this.actor("rescue:medic", patrolLook, "local");
    const run = p.run;
    // across from the sled: the skier lies on the downhill side of the stop, the medic kneels on the near side
    const kx = p.cx - run.dz * 0.8;
    const kz = p.cz + run.dx * 0.8;
    const t = f.tend;
    if (f.stage === "approach" || f.stage === "leave" || t > 6.9) {
      A.set(med, seatX, gy, seatZ, f.yaw, "ride");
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
      A.set(sk, p.cx, ground, p.cz, LIE_YAW, "hurt");
    } else {
      const u = f.stage === "tend" ? smooth(Math.min(1, (t - (LOADED_AT_S - SLIDE_S)) / SLIDE_S)) : 1;
      A.set(sk, p.cx + (sl.x - p.cx) * u, ground + (sgy + 0.1 - ground) * u, p.cz + (sl.z - p.cz) * u, f.yaw + LIE_YAW, "hurt");
    }
    if (!p.paid && f.stage !== "approach" && t >= LOADED_AT_S) {
      p.paid = true;
      if (this.cas) this.finish(this.cas);
      this.o.pay(PATROL_FEE, PATROL_LINE(PATROL_FEE));
    }
    if (f.stage === "gone") this.endPatrol();
  }

  private walk(a: Actor, x0: number, z0: number, x1: number, z1: number, u: number): void {
    const x = x0 + (x1 - x0) * u;
    const z = z0 + (z1 - z0) * u;
    this.o.actors.set(a, x, this.ground(x, z), z, yawOf(x1 - x0, z1 - z0), u < 1 ? "walk" : "idle", u < 1 ? 1.5 : 0);
  }

  private endPatrol(): void {
    const p = this.patrol;
    if (!p) return;
    for (const k of ["driver", "medic", "skier"]) this.o.actors.remove(`rescue:${k}`);
    disposeModel(p.sm);
    this.sled.visible = false;
    this.patrol = null;
    // the skier is gone for good (the claim was recorded on loading), so nothing is left to draw
    if (this.cas && this.cas.phase === "patrol") this.cas = null;
  }

  private finish(c: Casualty): void {
    c.phase = "gone";
    this.claimed = this.id;
    doneEncounters.add(this.id);
    this.cas = null;
    try {
      localStorage.setItem(CLAIMED_KEY, this.id);
    } catch {}
  }

  canCall(px: number, pz: number): boolean {
    return !!this.cas && this.cas.phase === "down" && canReach(this.cas, px, pz);
  }
  call(): string {
    const c = this.cas;
    if (!c) return "";
    this.endPatrol();
    c.phase = "patrol";
    const b = this.o.base();
    const sm = makeVehicleModel("snowmobile", "#c8372d");
    if (sm.beam) sm.beam.visible = false;
    this.o.scene.add(sm.root);
    this.patrol = { run: planPatrol(c.x, c.z, b.x, b.z), t: 0, cx: c.x, cz: c.z, paid: false, sm };
    return CALL_LINE;
  }
  load(): string {
    if (!this.cas) return "";
    this.cas.phase = "loaded";
    return LOAD_LINE;
  }
  dispose(): void {
    this.endPatrol();
  }
  /** debug */
  force(x: number, z: number): void {
    this.endPatrol();
    this.claimed = "";
    this.cas = null;
    this.id = "";
    this.forced = false;
    this.sync({ id: `debug:${x}:${z}`, x, z });
    this.forced = true;
  }
}

export default defineFeature("rescue", {
  after: ["events", "sledHill"],
  mount(ctx) {
    const events = ctx.get("events");
    const sled = ctx.get("sledHill");
    const actors = new Actors();
    const r = new Rescue({
      heightAt: (x, z) => ctx.world.heightAt(x, z),
      base: () => ({ x: events.places.torch.base[0], z: events.places.torch.base[1] }),
      pay: (eur, text) => ctx.push({ type: "crime", cmd: { a: "gain", amount: eur, text, kind: "good" } }),
      addStanding: () => addHelp(ctx.state()),
      actors,
      scene: ctx.scene,
    });
    ctx.scene.add(r.group, r.sled);
    // drawn by the NPC system's character batch, like the other scripted characters
    (ctx.npcs as { extras?: ((c: unknown) => void)[] }).extras?.push(actors.draw as (c: unknown) => void);
    ctx.onFrame("afterVehicles", (f) => {
      if (!r.cas || r.cas.phase === "down") r.sync(events.rules.active(f.state.time, "injured"));
      const p = f.state.player;
      const line = r.update(f.paused ? 0 : f.dt, p.x, p.z, p.vx, p.vz, sled.towable);
      if (line) ctx.toast(line.line, "good");
    });
    const near = (s: { player: { x: number; z: number }; interior?: unknown }) => !s.interior && r.canCall(s.player.x, s.player.z);
    registerAction({
      id: "rescue.load",
      key: "E",
      priority: PRIORITY.seat + 12,
      label: (s) => (sled.towable && near(s) ? "Load the skier onto your sled" : null),
      run: (s) => {
        if (!sled.towable || !near(s)) return false;
        ctx.toast(r.load(), "good");
      },
      at: () => (r.cas ? { x: r.cas.x, z: r.cas.z, y: r.group.position.y } : null),
    });
    registerAction({
      id: "rescue.call",
      key: "E",
      priority: 736,
      // not while carrying a sled: E there sits down on it, which is how a tow starts
      label: (s) => (!sled.carry && near(s) ? "Call ski patrol" : null),
      run: (s) => {
        if (sled.carry || !near(s)) return false;
        ctx.toast(r.call(), "good");
      },
      at: () => (r.cas ? { x: r.cas.x, z: r.cas.z, y: r.group.position.y } : null),
    });
    ctx.debug("rescue", r);
    ctx.onDispose(() => {
      r.dispose();
      ctx.scene.remove(r.group, r.sled);
    });
    return r;
  },
});
