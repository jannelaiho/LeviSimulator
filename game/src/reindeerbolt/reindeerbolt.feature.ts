import * as THREE from "three";
import { defineFeature } from "../features/context";
import { Actors } from "../events/actors";
import { doneEncounters, loadClaimed, saveClaimed } from "../events/done";
import { seedDay, type Happening } from "../events/schedule";
import { CatchNews } from "../huskyrun/share";
import { realSecs } from "../huskyrun/sim";
import { animalMove, NAV } from "../npc/animalNav";
import { angDiff } from "../npc/rng";
import { unseen, type Sight } from "../npc/sight";
import { VEHICLES } from "../net/protocol";
import type { SimState } from "../sim/types";
import { currentVehicle } from "../sim/vehicle";
import { BOLT_FROM, BOLT_TO, boltSpot, CutWatch, FieldFrame } from "./field";
import { Herd, ME } from "./herd";
import { BoltLink } from "./link";
import { BoltNoise } from "./noise";
import { BOLT_QID, decodeDeer, encodeDeer, packPanics, validBolt } from "./proto";
import {
  catchPay,
  FLIGHT_R,
  goTo,
  HELP_MIN_M,
  helperPay,
  HOME,
  newBolter,
  resetBolter,
  runAlone,
  stepBolter,
  type Bolter,
  type Chaser,
  type Mood,
  type Slide,
} from "./sim";
import { BoltView } from "./view";

declare module "../features/context" {
  interface Handles {
    reindeerbolt: BoltGlue;
  }
}

export type Stage = "off" | "tied" | "loose" | "homing" | "held";

const CLAIMED_KEY = "levi.reindeerbolt.caught";
const CATCH_KEY = "levi.reindeerbolt.news";
/** Game minutes the pair is there around the bolt itself: from when the race crew sets up until the race packs up. */
const BEFORE = 65,
  AFTER = 18;
const SEE = 420;
const MARK_R = 70;
export const HANDLER = { s: HOME.s - 2.2, l: HOME.l };
export const POST = { s: HANDLER.s, l: HANDLER.l - 1.5 };
const AROUND = 3;
const HAND_H = 1.05;
const CLOCK_SLACK_SECS = 5;
/** A word from the room is stepped on by the time it took, up to this. */
const LATE_MAX_SECS = 0.5;
const LATE_STEP = 0.05;
/** Further off than this it is put right at once instead of gliding there. */
const SNAP_M = 10;
const GLIDE = 5;
const SAY_R = 400;
const KEEP_R = 200;
const HELP_R = 150;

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
export const HELPED = (nick: string, eur: number): string =>
  `🦌 ${nick} walks Tuisku home to her handler. You headed her off too, so there is €${eur} for you.`;

export const handlerLine = (mood: Mood, turn: number): string => {
  const set = mood === "loose" ? LINES.far : LINES[mood];
  return set[turn % set.length];
};

interface Person {
  s: number;
  l: number;
  loud: boolean;
}

export interface Room {
  self(): number;
  present(id: number): boolean;
  alone(): boolean;
  name(): string;
}
const ALONE: Room = { self: () => 0, present: () => false, alone: () => true, name: () => "" };

export class BoltGlue {
  stage: Stage = "off";
  readonly deer: Bolter = newBolter();
  readonly herd = new Herd();
  readonly news = new CatchNews();
  /** How far the deer is drawn from where it is, while it glides to where the room has it. */
  readonly shift = { s: 0, l: 0, dir: 0 };
  /** Set while another player's word decides when the deer is caught. */
  follows = false;
  /** Set when the day has to be looked up again at once. */
  stale = false;
  private id = "";
  private droveFor = "";
  private live: Happening | null = null;
  private now = 0;
  private claimed = loadClaimed(CLAIMED_KEY);
  private forced: Happening | null = null;
  private chaser: Chaser | null = null;
  private readonly me: Person = { s: 0, l: 0, loud: false };
  private out = false;

  constructor(
    private readonly slide?: Slide,
    private readonly room: Room = ALONE,
  ) {}

  pick(list: readonly Happening[], now: number): Happening | null {
    if (this.forced && now < this.forced.end + AFTER) return this.forced;
    this.forced = null;
    for (const h of list) if (h.kind === "bolt" && now >= h.start - BEFORE && now < h.end + AFTER) return h;
    return null;
  }

  /** Returns what to pay when the deer has just been caught. The others on the field are put in `herd` before this. */
  update(h: Happening | null, now: number, dt: number, player: Person | null): number {
    this.live = h;
    this.now = now;
    this.out = !!player;
    if (player) {
      this.me.s = player.s;
      this.me.l = player.l;
    }
    if (!h) {
      this.stage = "off";
      this.id = "";
      return 0;
    }
    if (this.id !== h.id) this.enter(h, now);
    const glide = Math.exp(-Math.max(0, dt) * GLIDE);
    this.shift.s *= glide;
    this.shift.l *= glide;
    this.shift.dir *= glide;
    if (now < h.start) {
      if (this.stage !== "tied") this.tie("tied");
      return 0;
    }
    if (this.stage === "tied" && this.claimed === h.id) this.stage = "held";
    if (this.stage === "tied") {
      this.stage = "loose";
      resetBolter(this.deer);
    }
    if (this.stage === "loose" && now >= h.end) this.stage = "homing";
    const d = this.deer;
    if (this.stage === "homing" || this.stage === "held") {
      const behind = d.s < HOME.s - 1;
      const l = behind ? HANDLER.l + (d.l < HANDLER.l ? -AROUND : AROUND) : HOME.l;
      const clear = !behind || Math.abs(d.l - HANDLER.l) > AROUND - 0.4;
      if (goTo(d, dt, clear ? HOME.s : d.s, l, this.stage === "homing" ? 5.5 : 1.6, Math.PI, this.slide) && !behind) this.stage = "held";
      return 0;
    }
    if (dt <= 0) return 0;
    if (player) this.herd.put(ME, player.s, player.l, player.loud);
    this.chaser = this.herd.pick(d, dt);
    const before = fromHome(d);
    const caught = stepBolter(d, dt, this.chaser, this.herd.closing, this.slide);
    this.herd.credit(before - fromHome(d));
    if (!caught || this.follows) return 0;
    return this.catchIt(h, now);
  }

  private catchIt(h: Happening, now: number): number {
    const best = this.herd.best(this.room.present) ?? (this.room.alone() && this.herd.untouched ? ME : null);
    const lead = best === ME ? this.room.self() : (best ?? 0);
    const centisecs = Math.round(realSecs(now - h.start) * 100);
    const panics = packPanics(this.deer.panics);
    this.settle(h, [seedDay(h), centisecs, lead, panics]);
    return this.payFor(h, centisecs, best === ME, panics);
  }

  private settle(h: Happening, data: number[]): void {
    this.stage = "held";
    this.claimed = h.id;
    saveClaimed(CLAIMED_KEY, h.id);
    this.news.say(data, h.end);
    saveClaimed(CATCH_KEY, [h.id, this.room.name(), ...data].join("|"));
    doneEncounters.add(h.id);
  }

  private payFor(h: Happening, centisecs: number, mine: boolean, panics: number): number {
    const whole = realSecs(h.end - h.start);
    const full = catchPay(whole - centisecs / 100, whole, panics);
    if (mine) return this.herd.tookOver(ME) ? helperPay(HELP_MIN_M, full) : full;
    const near = this.out && Math.hypot(this.me.s - this.deer.s, this.me.l - this.deer.l) < HELP_R;
    return near ? helperPay(this.herd.gained(ME), full) : 0;
  }

  /** The message that puts everybody's deer where this one is, or null when it is not loose. */
  word(): number[] | null {
    const h = this.live;
    return h && this.stage === "loose" ? encodeDeer(seedDay(h), Math.round(realSecs(this.now - h.start) * 100), this.deer) : null;
  }

  private timely(h: Happening | null, day: number, centisecs: number): h is Happening {
    return !!h && seedDay(h) === day && centisecs / 100 <= Math.min(realSecs(h.end - h.start), realSecs(this.now - h.start) + CLOCK_SLACK_SECS);
  }

  /** The race whose deer is loose now, or "" */
  get chase(): string {
    return this.stage === "loose" ? this.id : "";
  }

  /** Real seconds since the deer got loose. */
  get looseFor(): number {
    return this.live ? realSecs(this.now - this.live.start) : 0;
  }

  concerns(data: readonly number[]): boolean {
    return this.stage === "loose" && this.timely(this.live, data[0], data[1]);
  }

  heardWhere(data: readonly number[]): void {
    const h = this.live;
    if (!h || !this.concerns(data)) return;
    const d = this.deer;
    const { s, l, dir } = d;
    decodeDeer(data, d);
    let late = Math.min(LATE_MAX_SECS, realSecs(this.now - h.start) - data[1] / 100);
    for (; late > 0; late -= LATE_STEP) stepBolter(d, Math.min(LATE_STEP, late), this.chaser, 0, this.slide);
    this.herd.moved();
    const c = this.shift;
    c.s += s - d.s;
    c.l += l - d.l;
    c.dir = angDiff(d.dir, dir + c.dir);
    if (Math.hypot(c.s, c.l) > SNAP_M) c.s = c.l = c.dir = 0;
  }

  /** Returns this player's pay. `quiet`: seconds to leave the telling to others. */
  heardCaught(data: number[], quiet: number): number {
    const h = this.live;
    const [day, centisecs, lead, panics] = data;
    if (!this.timely(h, day, centisecs) || this.stage === "off" || this.stage === "tied") return 0;
    const mine = lead > 0 && lead === this.room.self() && this.herd.minded(ME);
    const fresh = this.claimed !== h.id;
    if (fresh) this.settle(h, data);
    this.news.hush(quiet);
    return fresh ? this.payFor(h, centisecs, mine, panics) : 0;
  }

  /** Ids and catches belong to one room. */
  leaveRoom(): void {
    this.news.clear();
    this.herd.reset();
  }

  private enter(h: Happening, now: number): void {
    this.id = h.id;
    // a dropped connection changes the day for a moment, and what was driven before it still counts
    if (this.droveFor !== h.id) this.herd.reset();
    this.droveFor = h.id;
    this.shift.s = this.shift.l = this.shift.dir = 0;
    if (this.claimed === h.id) {
      doneEncounters.add(h.id);
      this.tie("held");
      const [id, room, ...data] = loadClaimed(CATCH_KEY).split("|");
      const told = data.map(Number);
      if (id === h.id && room === this.room.name() && validBolt("done", told)) this.news.say(told, h.end);
    } else if (now < h.start || now >= h.end) this.tie(now < h.start ? "tied" : "held");
    else {
      this.stage = "loose";
      runAlone(this.deer, realSecs(now - h.start), this.slide);
    }
  }

  private tie(stage: Stage): void {
    this.stage = stage;
    resetBolter(this.deer);
    this.deer.dir = Math.PI;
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

const fromHome = (b: Bolter): number => Math.hypot(b.s - HOME.s, b.l - HOME.l);

const GONE = new Set(["blackout", "crashed"]);
const QUIET = new Set(["walk", "ski"]);
const isLoud = (mode: string, vehicle: string | undefined): boolean => !QUIET.has(mode) && !(mode === "drive" && vehicle === "kicksled");

export default defineFeature("reindeerbolt", {
  after: ["events", "net", "quests"],
  mount(ctx) {
    const events = ctx.get("events");
    const net = ctx.get("net");
    const f = new FieldFrame(events.places.field);
    const ground = (x: number, z: number) => ctx.world.heightAt(x, z);
    const view = new BoltView(ground);
    ctx.scene.add(view.group);
    const noise = new BoltNoise(ground);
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
    const self = (): number => (net.client.isOnline ? net.selfId : 0);
    const room: Room = {
      self,
      present: (id) => net.remotes.map.has(id),
      alone: () => net.remotes.list.length === 0,
      name: () => net.client.room,
    };
    const glue = new BoltGlue(slide, room);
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
    const cuts = new CutWatch();

    const say = (text: string, shoutDt = 0): void => {
      ctx.npcs.bubbles.say(text, mouth, { who: "Handler", range: 150 });
      noise.shout(shoutDt, mouth.x, mouth.y, mouth.z);
    };
    const mark = (on: boolean): void => {
      if (on === marked) return;
      marked = on;
      events.setErrand("bolt", on ? target : null);
    };
    const person = (s: SimState): typeof at | null => {
      if (s.interior || s.blackout || GONE.has(s.player.mode)) return null;
      at.s = f.s(s.player.x, s.player.z);
      at.l = f.l(s.player.x, s.player.z);
      at.loud = isLoud(s.player.mode, currentVehicle(s)?.kind);
      return at;
    };
    const gather = (): void => {
      const list = net.remotes.list;
      for (let i = 0; i < list.length; i++) {
        const c = list[i].cur;
        if (!c || c.interior || c.mode === "inside" || GONE.has(c.mode)) continue;
        glue.herd.put(list[i].id, f.s(c.x, c.z), f.l(c.x, c.z), isLoud(c.mode, VEHICLES[c.veh - 1]));
      }
    };
    const gain = (amount: number, text: string): void => ctx.push({ type: "crime", cmd: { a: "gain", amount, text, kind: "good" } });
    const nearField = (x: number, z: number, r: number): boolean => Math.hypot(x - hx, z - hz) < r;
    const link = new BoltLink(glue, {
      ...room,
      now: () => performance.now() / 1000,
      byField: (id) => {
        const c = net.remotes.map.get(id)?.cur;
        return !!c && nearField(c.x, c.z, SAY_R);
      },
      watch: (witness, now) => witness.watch(net.remotes.map, now, f.x(glue.deer.s, glue.deer.l), f.z(glue.deer.s, glue.deer.l)),
      send: (op, data) => net.sendQuest(op, BOLT_QID, data),
      paid: (eur, lead) => gain(eur, lead === self() ? CAUGHT(eur) : HELPED(net.remotes.map.get(lead)?.nick ?? "A friend", eur)),
    });
    const prevQ = net.onQuest;
    net.onQuest = (id, nick, op, qid, data) => {
      if (qid === BOLT_QID) link.hear(id, op, data);
      else prevQ?.(id, nick, op, qid, data);
    };
    const talk = (dt: number, gap: number): void => {
      if (glue.stage !== stage) {
        if (glue.stage === "loose" && stage === "tied") say(LINES.bolt[turn++ % 2], dt);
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
      say(handlerLine(now, turn++), now === "lured" ? 0 : dt);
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
      if (glue.stage === "loose" && dt > 0) gather();
      const eur = glue.update(today, now, dt, who);
      if (eur) gain(eur, CAUGHT(eur));
      link.frame(fr.dt, now, !!who && dt > 0 && nearField(s.player.x, s.player.z, KEEP_R));

      const d = glue.deer;
      const ds = d.s + glue.shift.s,
        dl = d.l + glue.shift.l;
      const x = f.x(ds, dl),
        z = f.z(ds, dl);
      boltSpot.start = glue.stage === "loose" && today ? today.start : Number.NaN;
      boltSpot.x = x;
      boltSpot.z = z;
      const gap = who ? Math.hypot(who.s - ds, who.l - dl) : Infinity;
      mark(glue.stage === "loose" && gap < MARK_R);
      talk(dt, gap);

      const cam = ctx.camera.position;
      const near = Math.hypot(hx - cam.x, hz - cam.z) < SEE;
      const cut = cuts.cut(cam.x, cam.z, now, !!s.interior);
      // the pair comes and goes only while nobody is looking, but a loose deer is always there to be chased
      const hidden = cut || !sight || unseen(sight, hx, mouth.y, hz);
      const due = glue.stage === "loose" || glue.stage === "homing" || (glue.stage !== "off" && hidden);
      shown = near && !s.interior && (due || (shown && (glue.stage !== "off" || !hidden)));
      actors.begin();
      if (shown) {
        const tied = glue.stage === "tied" || glue.stage === "held" || glue.stage === "off";
        const holding = tied && Math.hypot(d.s - HOME.s, d.l - HOME.l) < 2;
        view.show(x, z, f.yaw(d.dir + glue.shift.dir), d.v, glue.stage === "held" && holding ? 1 : 0, dt, ctx.camera.position, holding ? hand : null);
        noise.update(dt, glue.stage, d, x, z);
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
      net.onQuest = prevQ;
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
