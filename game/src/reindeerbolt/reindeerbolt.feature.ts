import * as THREE from "three";
import { defineFeature } from "../features/context";
import { Actors } from "../events/actors";
import { doneEncounters, loadClaimed, saveClaimed } from "../events/done";
import type { Happening } from "../events/schedule";
import { realSecs } from "../huskyrun/sim";
import { animalMove, NAV } from "../npc/animalNav";
import { angDiff } from "../npc/rng";
import { unseen, type Sight } from "../npc/sight";
import type { SimState } from "../sim/types";
import { currentVehicle } from "../sim/vehicle";
import { BOLT_FROM, BOLT_TO, boltSpot, FieldFrame } from "./field";
import { catchPay, FLIGHT_R, goTo, HOME, newBolter, resetBolter, runAlone, stepBolter, type Bolter, type Chaser, type Mood, type Slide } from "./sim";
import { BoltView } from "./view";

declare module "../features/context" {
  interface Handles {
    reindeerbolt: BoltGlue;
  }
}

export type Stage = "off" | "tied" | "loose" | "homing" | "held";

const CLAIMED_KEY = "levi.reindeerbolt.caught";
/** Game minutes the pair is there around the bolt itself: from when the race crew sets up until the race packs up. */
const BEFORE = 65,
  AFTER = 18;
const SEE = 420;
const CUT_M = 40;
const MARK_R = 70;
export const HANDLER = { s: HOME.s - 2.2, l: HOME.l };
export const POST = { s: HANDLER.s, l: HANDLER.l - 1.5 };
const AROUND = 3;
const HAND_H = 1.05;

export const LINES = {
  bolt: ["Tuisku! No! TUISKU!", "She's off! Somebody get behind her!"],
  far: ["Get round behind her and walk her back to me!", "Go wide! Then push her this way!", "She runs from people. Use that!"],
  driven: ["Good, keep behind her. Gently!", "That's it, this way!", "Left a bit! Your other left!"],
  panic: ["Don't run at her!", "You're scaring her! Slow down!", "Give her some room!"],
  lured: ["Easy now. Look, Tuisku, lichen!", "Almost there. Nobody sneeze."],
  home: ["She came back for the lichen. Of course she did."],
} as const;
export const CAUGHT = (eur: number): string =>
  `🦌 The handler grabs the rein and Tuisku dives into the lichen bucket as if nothing had happened. You get €${eur} for the help.`;

export const handlerLine = (mood: Mood, turn: number): string => {
  const set = mood === "loose" ? LINES.far : LINES[mood];
  return set[turn % set.length];
};

export class BoltGlue {
  stage: Stage = "off";
  readonly deer: Bolter = newBolter();
  /** Set when the day has to be looked up again at once. */
  stale = false;
  private id = "";
  private claimed = loadClaimed(CLAIMED_KEY);
  private forced: Happening | null = null;
  private readonly chaser: Chaser = { s: 0, l: 0, loud: false };
  private lastNear = -1;
  private closing = 0;

  constructor(private readonly slide?: Slide) {}

  pick(list: readonly Happening[], now: number): Happening | null {
    if (this.forced && now < this.forced.end + AFTER) return this.forced;
    this.forced = null;
    for (const h of list) if (h.kind === "bolt" && now >= h.start - BEFORE && now < h.end + AFTER) return h;
    return null;
  }

  /** Returns what to pay when the deer has just been caught. */
  update(h: Happening | null, now: number, dt: number, player: { s: number; l: number; loud: boolean } | null): number {
    if (!h) {
      this.stage = "off";
      this.id = "";
      return 0;
    }
    if (this.id !== h.id) this.enter(h, now);
    if (now < h.start) {
      if (this.stage !== "tied") this.tie("tied");
      return 0;
    }
    if (this.stage === "tied" && this.claimed === h.id) this.stage = "held";
    if (this.stage === "tied") {
      this.stage = "loose";
      resetBolter(this.deer);
      this.deer.s = HOME.s;
      this.deer.l = HOME.l;
    }
    if (this.stage === "loose" && now >= h.end) this.stage = "homing";
    if (this.stage === "homing" || this.stage === "held") {
      const d = this.deer;
      const behind = d.s < HOME.s - 1;
      const l = behind ? HANDLER.l + (d.l < HANDLER.l ? -AROUND : AROUND) : HOME.l;
      const clear = !behind || Math.abs(d.l - HANDLER.l) > AROUND - 0.4;
      if (goTo(d, dt, clear ? HOME.s : d.s, l, this.stage === "homing" ? 5.5 : 1.6, Math.PI, this.slide) && !behind) this.stage = "held";
      return 0;
    }
    if (dt <= 0 || !stepBolter(this.deer, dt, this.watch(player, dt), this.closing, this.slide)) return 0;
    this.stage = "held";
    this.claimed = h.id;
    saveClaimed(CLAIMED_KEY, h.id);
    doneEncounters.add(h.id);
    return catchPay(realSecs(h.end - now), realSecs(h.end - h.start), this.deer.panics);
  }

  private enter(h: Happening, now: number): void {
    this.id = h.id;
    this.lastNear = -1;
    this.closing = 0;
    if (this.claimed === h.id) {
      doneEncounters.add(h.id);
      this.tie("held");
    } else if (now < h.start || now >= h.end) this.tie(now < h.start ? "tied" : "held");
    else {
      this.stage = "loose";
      runAlone(this.deer, realSecs(now - h.start), this.slide);
    }
  }

  private tie(stage: Stage): void {
    this.stage = stage;
    resetBolter(this.deer);
    this.deer.s = HOME.s;
    this.deer.l = HOME.l;
    this.deer.dir = Math.PI;
  }

  private watch(player: { s: number; l: number; loud: boolean } | null, dt: number): Chaser | null {
    if (!player) {
      this.lastNear = -1;
      this.closing = 0;
      return null;
    }
    const c = this.chaser;
    c.s = player.s;
    c.l = player.l;
    c.loud = player.loud;
    const near = Math.hypot(c.s - this.deer.s, c.l - this.deer.l);
    const v = this.lastNear < 0 ? 0 : (this.lastNear - near) / dt;
    // a teleport is not a charge
    this.closing = Math.abs(v) > 40 ? 0 : this.closing + (v - this.closing) * Math.min(1, dt * 5);
    this.lastNear = near;
    return c;
  }

  force(now: number, lead = 0): void {
    this.claimed = "";
    this.id = "";
    this.stale = true;
    this.forced = {
      id: `debug:bolt:${now}`,
      kind: "bolt",
      icon: "🦌",
      title: "",
      place: "",
      blurb: "",
      x: 0,
      z: 0,
      start: now + lead,
      end: now + lead + BOLT_TO - BOLT_FROM,
      announce: -1,
      surprise: true,
    };
  }
}

const GONE = new Set(["blackout", "crashed"]);
const QUIET = new Set(["walk", "ski"]);

export default defineFeature("reindeerbolt", {
  after: ["events"],
  mount(ctx) {
    const events = ctx.get("events");
    const f = new FieldFrame(events.places.field);
    const ground = (x: number, z: number) => ctx.world.heightAt(x, z);
    const view = new BoltView(ground);
    ctx.scene.add(view.group);
    const foot = { x: 0, z: 0 };
    const slide: Slide = (b, s0, l0, dt) => {
      foot.x = f.x(s0, l0);
      foot.z = f.z(s0, l0);
      if (!animalMove(ctx.world, foot, f.x(b.s, b.l) - foot.x, f.z(b.s, b.l) - foot.z, 0.6, null, dt)) return;
      b.s = f.s(foot.x, foot.z);
      b.l = f.l(foot.x, foot.z);
      const along = Math.atan2(f.l(NAV.x - NAV.nz, NAV.z + NAV.nx) - f.l(NAV.x, NAV.z), f.s(NAV.x - NAV.nz, NAV.z + NAV.nx) - f.s(NAV.x, NAV.z));
      const turn = angDiff(b.dir, along);
      b.dir += (Math.abs(turn) > Math.PI / 2 ? angDiff(b.dir, along + Math.PI) : turn) * Math.min(1, dt * 8);
    };
    const glue = new BoltGlue(slide);
    const actors = new Actors();
    actors.brawl = ctx.npcs.brawl;
    let sight: Sight | null = null;
    const see = (c: Sight): void => {
      sight = c;
    };
    ctx.npcs.extras.push(see, actors.draw);
    const hx = f.x(HANDLER.s, HANDLER.l),
      hz = f.z(HANDLER.s, HANDLER.l);
    const mouth = new THREE.Vector3(hx, ground(hx, hz) + 2.1, hz);
    const hand = new THREE.Vector3(f.x(HANDLER.s + 0.4, HANDLER.l), ground(hx, hz) + HAND_H, f.z(HANDLER.s + 0.4, HANDLER.l));
    view.placePost(f.x(POST.s, POST.l), f.z(POST.s, POST.l), f.yaw(0));
    const target = { x: hx, z: hz, label: "The reindeer's handler", icon: "🪣" };
    const at = { s: 0, l: 0, loud: false };
    let minute = -1;
    let today: Happening | null = null;
    let shown = false;
    let stage: Stage = "off";
    let mood: Mood = "loose";
    let quiet = 0;
    let turn = 0;
    let marked = false;
    let camX = Infinity,
      camZ = Infinity;
    let indoors = false;

    const say = (text: string): void => ctx.npcs.bubbles.say(text, mouth, { who: "Handler", range: 150 });
    const mark = (on: boolean): void => {
      if (on === marked) return;
      marked = on;
      events.setErrand("bolt", on ? target : null);
    };
    const person = (s: SimState): typeof at | null => {
      if (s.interior || s.blackout || GONE.has(s.player.mode)) return null;
      at.s = f.s(s.player.x, s.player.z);
      at.l = f.l(s.player.x, s.player.z);
      at.loud = !QUIET.has(s.player.mode) && !(s.player.mode === "drive" && currentVehicle(s)?.kind === "kicksled");
      return at;
    };
    const talk = (dt: number, gap: number): void => {
      if (glue.stage !== stage) {
        if (glue.stage === "loose" && stage === "tied") say(LINES.bolt[turn++ % 2]);
        else if (glue.stage === "held" && stage === "homing") say(LINES.home[0]);
        stage = glue.stage;
        quiet = 4;
        return;
      }
      if (stage !== "loose") return;
      quiet -= dt;
      const now = glue.deer.mood;
      const turned = now !== mood && now !== "loose";
      if (gap > 90 || (quiet > 0 && !(turned && quiet < 5))) return;
      mood = now;
      quiet = 8;
      say(handlerLine(now, turn++));
    };

    ctx.onFrame("afterNpcs", (fr) => {
      const s = fr.state;
      const now = s.time;
      const m = Math.floor(now);
      if (m !== minute || glue.stale) {
        minute = m;
        glue.stale = false;
        today = glue.pick(events.rules.around(now), now);
      }
      const dt = fr.paused || !fr.playing ? 0 : Math.min(fr.dt, 0.1);
      const who = person(s);
      const eur = glue.update(today, now, dt, who);
      if (eur) ctx.push({ type: "crime", cmd: { a: "gain", amount: eur, text: CAUGHT(eur), kind: "good" } });

      const d = glue.deer;
      const x = f.x(d.s, d.l),
        z = f.z(d.s, d.l);
      boltSpot.start = glue.stage === "loose" && today ? today.start : Number.NaN;
      boltSpot.x = x;
      boltSpot.z = z;
      const gap = who ? Math.hypot(who.s - d.s, who.l - d.l) : Infinity;
      mark(glue.stage === "loose" && gap < MARK_R);
      talk(dt, gap);

      const cam = ctx.camera.position;
      const near = Math.hypot(hx - cam.x, hz - cam.z) < SEE;
      const cut = indoors || !(Math.hypot(cam.x - camX, cam.z - camZ) < CUT_M);
      camX = cam.x;
      camZ = cam.z;
      indoors = !!s.interior;
      // the pair comes and goes only while nobody is looking, but a loose deer is always there to be chased
      const hidden = cut || !sight || unseen(sight, hx, mouth.y, hz);
      const due = glue.stage === "loose" || glue.stage === "homing" || (glue.stage !== "off" && hidden);
      shown = near && !s.interior && (due || (shown && (glue.stage !== "off" || !hidden)));
      actors.begin();
      if (shown) {
        const tied = glue.stage === "tied" || glue.stage === "held" || glue.stage === "off";
        const holding = tied && Math.hypot(d.s - HOME.s, d.l - HOME.l) < 2;
        view.show(x, z, f.yaw(d.dir), d.v, glue.stage === "held" && holding ? 1 : 0, dt, ctx.camera.position, holding ? hand : null);
        const a = actors.get("bolt:handler", "local", "local");
        const far = glue.stage === "loose" && gap > FLIGHT_R;
        actors.set(a, hx, mouth.y - 2.1, hz, f.yaw(Math.atan2(d.l - HANDLER.l, d.s - HANDLER.s)), far ? "wave" : "idle");
      } else {
        view.hide();
        actors.remove("bolt:handler");
      }
      actors.end();
    });
    ctx.debug("reindeerbolt", glue);
    ctx.onDispose(() => {
      mark(false);
      ctx.scene.remove(view.group);
      view.dispose();
      for (const fn of [see, actors.draw] as unknown[]) {
        const i = (ctx.npcs.extras as unknown[]).indexOf(fn);
        if (i >= 0) ctx.npcs.extras.splice(i, 1);
      }
    });
    return glue;
  },
});
