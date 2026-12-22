import { deed } from "../sim/deeds";
import * as THREE from "three";
import { audio } from "../audio";
import { type Actor, Actors } from "../events/actors";
import { type AppContext, defineFeature } from "../features/context";
import { type Ctx, unseen } from "../npc/common";
import { PRIORITY, registerAction } from "../player/actions";
import { onFoot } from "../player/onFoot";
import { BOARD_REACH } from "../player/reach";
import type { SimState } from "../sim/types";
import { hourOfDay } from "../sim/state";
import { fullOfSoup } from "../peasoup/rules";
import { wx } from "../weather/state";
import type { LiftData } from "../types";
import { JobBoards } from "./board";
import {
  CLASS_NAMES,
  CLOSES_H,
  findSchools,
  lessonLimit,
  lessonPay,
  lessonsOpen,
  LINES,
  MEET_LIMIT_S,
  OPENS_H,
  PUPILS,
  type School,
  settleLesson,
  SkiClass,
} from "./lesson";
import { SharedLesson, type WaitingClass } from "./lessonShare";

declare module "../sim/deeds" {
  interface Deeds {
    lesson: true;
  }
}

declare module "../features/context" {
  interface Handles {
    lesson: { boards: readonly { x: number; z: number }[] };
  }
}

const MEET_M = 6;
const PULL_UP_M = 3.2;
const DRAW_M = 420;
const STATION_M = 16;
const SCARED_AT = 0.35;
const SCARED_EVERY_S = 4;
const SOUP_EVERY_S = 13;

interface Place extends WaitingClass {
  school: School;
  cls: SkiClass;
  names: readonly string[];
  /** a new class steps in only while nobody can see the top of the slope */
  shown: boolean;
  batch: number;
  keys: string[];
  x: number;
  z: number;
}

type LessonSt = ReturnType<typeof createState>;

const keysOf = (lift: string, batch: number): string[] => Array.from({ length: PUPILS }, (_, i) => `lesson:${lift}:${batch}:${i}`);

function createState(ctx: AppContext) {
  const actors = new Actors();
  const places: Place[] = [];
  const share = ctx.get("npcShare");
  const st = {
    ctx,
    events: ctx.get("events"),
    profiles: ctx.get("profiles"),
    boards: new JobBoards(ctx.scene),
    actors,
    places,
    shared: new SharedLesson(
      actors,
      places,
      (): Place | null => st.job,
      (x, z) => share.watched(x, z),
      (p): void => clearWaiting(st, p as Place),
    ),
    job: null as Place | null,
    jobState: null as SimState | null,
    waited: 0,
    scaredT: 0,
    shownS: Number.NaN,
    target: { x: 0, z: 0, label: "", icon: "🎿" },
    mouth: new THREE.Vector3(),
    probe: new THREE.Vector3(),
  };
  return st;
}

function clearWaiting(st: LessonSt, p: Place): void {
  for (const k of p.keys) st.actors.remove(k);
  nextClass(p);
}

function nextClass(p: Place): void {
  p.shown = false;
  p.batch++;
  p.keys = keysOf(p.school.lift, p.batch);
  p.cls.gather();
}

function inStation(lifts: readonly LiftData[], own: string, x: number, z: number): boolean {
  return lifts.some((l) => l.id !== own && [l.points[0], l.points[l.points.length - 1]].some(([lx, lz]) => Math.hypot(lx - x, lz - z) < STATION_M));
}

function placeSchools(st: LessonSt): void {
  const { world } = st.ctx;
  findSchools(world.features.lifts, world.features.pistes).forEach((school, n) => {
    const [bx, bz] = school.base;
    const [dx, dz] = school.liftDir;
    let x = bx - dz * 7;
    let z = bz + dx * 7;
    search: for (const out of [7, 9, 11, 13, 16])
      for (const side of [1, -1])
        for (const back of [2, 6, -2]) {
          st.probe.set(bx - dz * out * side - dx * back, 0, bz + dx * out * side - dz * back);
          if (world.collide(st.probe, 1) || inStation(world.features.lifts, school.lift, st.probe.x, st.probe.z)) continue;
          x = st.probe.x;
          z = st.probe.z;
          break search;
        }
    st.boards.add("SKI INSTRUCTOR WANTED", `beginners · ${OPENS_H}–${CLOSES_H} · tips if nobody falls`, x, world.heightAt(x, z), z, Math.atan2(-dx, -dz));
    st.places.push({
      school,
      cls: new SkiClass(school),
      names: CLASS_NAMES[n % CLASS_NAMES.length],
      shown: false,
      away: 0,
      batch: 0,
      keys: keysOf(school.lift, 0),
      x,
      z,
    });
  });
}

function finish(st: LessonSt): void {
  const p = st.job;
  if (!p) return;
  st.shared.end();
  nextClass(p);
  st.job = null;
  st.jobState = null;
  if (st.events.jobTarget === st.target) st.events.jobTarget = null;
}

function boardAt(st: LessonSt, s: SimState): Place | null {
  if (!onFoot(s)) return null;
  for (const p of st.places) if (Math.hypot(p.x - s.player.x, p.z - s.player.z) < BOARD_REACH) return p;
  return null;
}

function point(st: LessonSt, at: readonly [number, number], label: string): void {
  st.target.x = at[0];
  st.target.z = at[1];
  st.target.label = label;
}

function take(st: LessonSt, s: SimState, p: Place): void {
  if (st.events.jobTarget) return st.ctx.toast("Finish the job you have first. The kids want your full attention.", "info");
  if (!lessonsOpen(s.time)) return st.ctx.toast(`The ski school is closed. Lessons run from ${OPENS_H}:00 to ${CLOSES_H}:00.`, "info");
  if (!s.stats.hasSkis) return st.ctx.toast(LINES.noSkis, "info");
  st.job = p;
  st.jobState = s;
  st.waited = 0;
  st.scaredT = 0;
  st.shownS = Number.NaN;
  point(st, p.school.top, "Your ski class");
  st.events.jobTarget = st.target;
  st.ctx.toast(LINES.take(lessonPay(p.school.length)), "info");
}

function classAt(st: LessonSt, s: SimState): Place | null {
  const p = st.job;
  if (!p?.shown || p.cls.leading || !onFoot(s)) return null;
  return Math.hypot(p.school.top[0] - s.player.x, p.school.top[1] - s.player.z) < MEET_M + PUPILS ? p : null;
}

const onSkis = (s: SimState): boolean => s.player.mode === "ski" && !s.player.butt;

function speak(st: LessonSt, p: Place, i: number, text: string): void {
  const k = p.cls.pupils[i];
  st.ctx.npcs.bubbles.say(text, st.mouth.set(k.x, st.ctx.world.heightAt(k.x, k.z) + 1.5, k.z), { who: p.names[i] });
}
const anyOf = (list: readonly string[]): string => list[Math.floor(Math.random() * list.length)];

function soupTalk(st: LessonSt, p: Place): void {
  const loud = Math.floor(Math.random() * PUPILS);
  const k = p.cls.pupils[loud];
  audio.play("toot", st.mouth.set(k.x, st.ctx.world.heightAt(k.x, k.z) + 0.6, k.z), { pitch: 1.5, variant: 2, gain: 0.7 });
  speak(st, p, (loud + 1) % PUPILS, LINES.full[Math.floor(Math.random() * LINES.full.length)](p.names[loud]));
}

function installActions(st: LessonSt): void {
  const { ctx } = st;
  ctx.onDispose(
    registerAction({
      id: "lesson:board",
      priority: PRIORITY.door + 10,
      focus: "static",
      label: (s) => (!st.job && boardAt(st, s) ? "Teach a beginners' ski class" : null),
      at: (s) => boardAt(st, s),
      run: (s) => {
        const p = st.job ? null : boardAt(st, s);
        if (!p) return false;
        take(st, s, p);
      },
    }),
  );
  ctx.onDispose(
    registerAction({
      id: "lesson:start",
      priority: PRIORITY.event,
      focus: "static",
      blocks: true,
      label: (s) => (classAt(st, s) ? (onSkis(s) ? "Lead the class down" : "Put your skis on to lead the class") : null),
      at: (s) => {
        const p = classAt(st, s);
        return p ? { x: p.school.top[0], z: p.school.top[1], r: MEET_M } : null;
      },
      run: (s) => {
        const p = classAt(st, s);
        if (!p || !onSkis(s)) return false;
        p.cls.start(s.player.x, s.player.z, fullOfSoup(wx.season, hourOfDay(s)));
        st.shared.start(
          p.keys,
          p.keys.map((k) => pupilActor(st, k)),
          p.cls.pupils,
        );
        ctx.toast(p.cls.full ? LINES.startFull : LINES.start, "info");
      },
    }),
  );
  const fallen = (s: SimState): number => (st.job?.cls.leading && onFoot(s) ? st.job.cls.fallenNear(s.player.x, s.player.z, PULL_UP_M) : -1);
  ctx.onDispose(
    registerAction({
      id: "lesson:up",
      priority: PRIORITY.event + 5,
      focus: "mobile",
      label: (s) => {
        const i = fallen(s);
        return i >= 0 && st.job ? `Pull ${st.job.names[i]} up` : null;
      },
      at: (s) => {
        const i = fallen(s);
        return i >= 0 && st.job ? st.job.cls.pupils[i] : null;
      },
      run: (s) => {
        const i = fallen(s);
        if (i < 0 || !st.job) return false;
        st.job.cls.pullUp(i);
        speak(st, st.job, i, anyOf(LINES.up));
      },
    }),
  );
}

function pay(st: LessonSt, s: SimState, p: Place): void {
  const r = settleLesson(p.school.length, p.cls.secs, p.cls.falls);
  s.stats.money += r.paid + r.tip;
  deed(s, "lesson");
  audio.play("cash", null, { gain: 0.6 });
  st.profiles.save(s);
  st.ctx.toast(r.late ? LINES.late(r.paid) : LINES.paid(r.paid, r.tip, p.cls.falls), r.late ? "info" : "good");
  finish(st);
}

function lead(st: LessonSt, s: SimState, p: Place, dt: number): void {
  const { cls } = p;
  const pl = s.player;
  const crashed = pl.mode === "crashed";
  const fell = cls.step(dt, pl.x, pl.z, Math.hypot(pl.vx, pl.vz), onSkis(s), crashed);
  if (fell) {
    if (crashed) st.ctx.toast(LINES.copied, "bad");
    else speak(st, p, Math.log2(fell & -fell), anyOf(LINES.fell));
  }
  st.scaredT -= dt;
  if (st.scaredT <= 0 && cls.full) {
    st.scaredT = SOUP_EVERY_S;
    soupTalk(st, p);
  } else if (st.scaredT <= 0)
    for (let i = 0; i < PUPILS; i++)
      if (cls.pupils[i].fear > SCARED_AT) {
        st.scaredT = SCARED_EVERY_S;
        speak(st, p, i, anyOf(LINES.scared));
        break;
      }
  if (cls.arrived(pl.x, pl.z)) pay(st, s, p);
  else if (s.interior || pl.mode === "lift" || pl.mode === "drive" || cls.abandoned) {
    st.ctx.toast(LINES.lost, "bad");
    finish(st);
  }
}

function mark(st: LessonSt, p: Place): void {
  const down = p.cls.pupils.findIndex(isDown);
  const left = Math.max(-1, Math.ceil(lessonLimit(p.school.length) - p.cls.secs));
  const shown = left * 10 + down;
  if (shown === st.shownS) return;
  st.shownS = shown;
  const clock = left < 0 ? "late" : `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
  if (down < 0) point(st, p.school.bottom, `Bottom of the slope · ${clock}`);
  else {
    const k = p.cls.pupils[down];
    st.target.x = k.x;
    st.target.z = k.z;
    st.target.label = `${p.names[down]} fell · ${clock}`;
  }
}
const isDown = (p: { down: number }): boolean => p.down > 0;

function pupilActor(st: LessonSt, key: string): Actor {
  const a = st.actors.get(key, "kid", "kid");
  a.look.hatType = 1;
  a.plough = 1;
  return a;
}

function drawClass(st: LessonSt, p: Place): void {
  const { world } = st.ctx;
  for (let i = 0; i < PUPILS; i++) {
    const k = p.cls.pupils[i];
    const a = pupilActor(st, p.keys[i]);
    const act = k.down > 0 ? "hurt" : "ski";
    st.actors.set(a, k.x, world.heightAt(k.x, k.z), k.z, Math.atan2(-k.dirX, -k.dirZ), act, k.v);
  }
}

function installFrame(st: LessonSt): void {
  st.ctx.onFrame("afterVehicles", (f) => {
    const s = f.state;
    const p = st.job;
    if (p && s !== st.jobState) finish(st);
    else if (p && f.playing && !f.paused) {
      if (p.cls.leading) lead(st, s, p, f.dt);
      else {
        st.waited += f.dt;
        if (st.waited > MEET_LIMIT_S) {
          st.ctx.toast(LINES.cold, "bad");
          finish(st);
        }
      }
      if (st.job && st.job.cls.leading) mark(st, st.job);
    }
    st.actors.begin();
    for (const q of st.places) {
      if (q !== st.job && !lessonsOpen(s.time)) q.shown = false;
      if (q.shown) drawClass(st, q);
    }
    st.actors.end();
    st.shared.frame(f.paused ? 0 : f.dt);
  });
  st.ctx.npcs.extras.push((c: Ctx) => {
    for (const q of st.places) {
      if (q.shown || q.away > 0 || (q !== st.job && !lessonsOpen(c.hour * 60))) continue;
      const k = q.cls.pupils[1];
      const near = Math.hypot(k.x - c.px, k.z - c.pz) < DRAW_M;
      if (near && unseen(c, k.x, st.ctx.world.heightAt(k.x, k.z), k.z)) q.shown = true;
    }
    st.actors.draw(c);
  });
}

export default defineFeature("lesson", {
  after: ["profiles", "events", "jobs", "npcShare"],
  mount(ctx) {
    const st = createState(ctx);
    placeSchools(st);
    const share = ctx.get("npcShare");
    share.classes = st.shared;
    installActions(st);
    installFrame(st);
    ctx.debug("lesson", {
      schools: st.places,
      job: () => st.job,
      take: (n: number) => take(st, ctx.state(), st.places[n]),
    });
    ctx.onDispose(() => {
      finish(st);
      share.classes = null;
      st.boards.dispose();
    });
    return { boards: st.places };
  },
});
