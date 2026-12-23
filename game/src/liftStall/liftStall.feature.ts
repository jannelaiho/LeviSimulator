import { HeardLimit } from "../net/heard";
import * as THREE from "three";
import { type AppContext, defineFeature } from "../features/context";
import { audio } from "../audio";
import { Repeat } from "../audio/repeat";
import { PRIORITY, registerAction } from "../player/actions";
import { hash01 } from "../npc/rng";
import type { SimState } from "../sim";
import { LIFTSTOP_QID, validLiftStop } from "./proto";
import { HOLD_S, MIN_GAP_S, LINES, PANIC_PER_S, START_PANIC, crossed, dayOf, onLine, stallAt, stalls, talk, tip } from "./rules";
import { LiftStops } from "./stops";
import { person } from "../airporterrands/tourist";
import type { StandIn } from "../events/standIn";
import type { TakenSeat } from "../npc/riders";
import { crashPose, seatedPose } from "../npc/anim";
import type { Pose } from "../npc/rig";

declare module "../features/context" {
  interface Handles {
    liftStall: { panic: number; active: boolean; force(): void };
  }
}

const SEED = 0x6c73;
const SAY_AGAIN_S = 10;
const STOPS_TOLD_S = 600;
/** two honest stops of a lift can follow each other: players on different trip days have their own */
const toldStops = (): HeardLimit<string> => new HeardLimit(2, STOPS_TOLD_S);
const STATION_M = 20;
const BESIDE_M = 60;
const SAME_LINE_M = 10;
const CHAIR_AHEAD_M = 10;
const REACH_M = 60;
const SEAT_DROP = 0.85;

type StallSt = ReturnType<typeof createState>;

function buildRider(ctx: AppContext): StandIn {
  const rider = person(ctx, "lift:rider", undefined, "ski");
  rider.act((pose, a, t) => {
    const falling = rider.at.rotation.x > 0;
    if (falling) crashPose(pose, 0, t, 1);
    else hangOn(pose, t, a.seed);
  });
  return rider;
}

function hangOn(pose: Pose, t: number, seed: number): void {
  seatedPose(pose, t * 2, seed, true);
  pose.poles = false;
  pose.rootY = -SEAT_DROP;
  pose.shR = 2.5 + Math.sin(t * 6 + seed) * 0.3;
  pose.elbowR = 0.3;
  pose.expr = 1;
}

function createState(ctx: AppContext) {
  const rider = buildRider(ctx);
  return {
    ctx,
    net: ctx.get("net"),
    stops: new LiftStops((lift, stopped) => ctx.world.stallLift(lift, stopped)),
    seenAt: performance.now(),
    stoppedOn: new Map<string, number>(),
    toldStop: toldStops(),
    talked: false,
    sayIn: 0,
    sayDone: null as string | null,
    hanging: null as string | null,
    rider,
    seat: null as TakenSeat | null,
    active: false,
    panic: 0,
    clock: 0,
    lastTalk: -99,
    moan: 0,
    doneDay: 0,
    forced: false,
    lastState: null as SimState | null,
    at: new THREE.Vector3(),
    fallY: 0,
    fallV: 0,
    fallT: 0,
    sway: new Repeat(2.5, 5),
  };
}

/** Sits the rider in one of the lift's own chairs, near the player. */
function sitDown(st: StallSt, lift: string): void {
  const path = st.ctx.simWorld.liftPath(lift);
  const p = st.ctx.state().player;
  if (!path) return;
  let i = 0;
  while (i < path.points.length - 2 && path.cum[i + 1] < p.liftS) i++;
  const dx = path.points[i + 1].x - path.points[i].x;
  const dz = path.points[i + 1].z - path.points[i].z;
  const d = Math.hypot(dx, dz) || 1;
  st.seat = st.ctx.npcs.riders.takeSeat(p.x, p.z, dx / d, dz / d, REACH_M);
  if (!st.seat) return;
  const { look } = st.seat;
  st.rider.recast("lift:rider", (l) => Object.assign(l, look));
  st.rider.at.position.set(st.seat.x, st.seat.y, st.seat.z);
  st.rider.at.rotation.set(0, st.seat.yaw, 0);
  st.rider.at.visible = true;
}

function riderSound(st: StallSt, name: string, gain: number, pitch: number): void {
  const p = st.rider.at.position;
  audio.playOutdoors(name, p.x, p.y + 0.9, p.z, { gain, pitch });
}

function jolt(p: SimState["player"]): void {
  audio.playOutdoors("clunk", p.x, p.y + 3, p.z);
  audio.playOutdoors("creak", p.x, p.y + 3, p.z, { gain: 0.9, pitch: 0.8, delay: 0.15 });
}

function endEncounter(st: StallSt, bail = false) {
  st.active = false;
  if (bail && st.rider.at.visible) {
    st.fallT = 5;
    st.fallV = 0;
    st.fallY = st.rider.at.position.y;
    st.seat = null;
  } else rideOn(st);
}

function rideOn(st: StallSt): void {
  if (!st.seat) return;
  st.seat.giveBack();
  st.seat = null;
  st.rider.at.visible = false;
}

function sinceSeen(st: StallSt): number {
  const now = performance.now();
  const passed = (now - st.seenAt) / 1000;
  st.seenAt = now;
  return passed;
}

/** Whoever rides past the fault point is taken to have had the day's stop, perhaps before we joined the room. */
function someoneIsPast(st: StallSt, path: NonNullable<ReturnType<AppContext["simWorld"]["liftPath"]>>, fault: number): boolean {
  if (!st.net.client.isOnline) return false;
  for (const r of st.net.remotes.map.values()) {
    const c = r.samples.at(-1);
    if (c?.mode !== "lift") continue;
    const { off, along } = onLine(path.points, path.cum, c.x, c.z);
    if (off <= SAME_LINE_M && along > fault + CHAIR_AHEAD_M) return true;
  }
  return false;
}

function maybeStop(st: StallSt, s: SimState): void {
  const p = s.player;
  const path = p.mode === "lift" && p.liftId ? st.ctx.simWorld.liftPath(p.liftId) : null;
  if (!path || !p.liftId || path.type !== "chair_lift") return;
  const day = dayOf(s.time);
  if (day === st.doneDay || st.stoppedOn.get(p.liftId) === day || !(st.forced || stalls(day, hash01(day, 1, SEED)))) return;
  const fault = st.forced ? p.liftS : stallAt(path.total, hash01(day, 2, SEED));
  if (!crossed(p.liftS, fault)) return;
  if (!st.forced && someoneIsPast(st, path, fault)) return void st.stoppedOn.set(p.liftId, day);
  if (!st.stops.begin(p.liftId, HOLD_S)) return;
  st.forced = false;
  st.stoppedOn.set(p.liftId, day);
  st.sayIn = 0;
}

function tellOthers(st: StallSt, riding: string | null, dt: number): void {
  if (st.sayDone && !st.stops.known(st.sayDone)) st.sayDone = null;
  if (!st.net.client.isOnline) return;
  if (st.sayDone && st.net.sendQuest("done", LIFTSTOP_QID, [st.sayDone])) st.sayDone = null;
  st.sayIn -= dt;
  const left = st.stops.left(riding);
  if (!riding || left <= 0 || st.sayIn > 0) return;
  if (st.net.sendQuest("open", LIFTSTOP_QID, [riding, Math.max(1, Math.round(left * 10))])) st.sayIn = SAY_AGAIN_S;
}

function hang(st: StallSt, s: SimState, lift: string): void {
  const p = s.player;
  st.hanging = lift;
  st.doneDay = dayOf(s.time);
  jolt(p);
  const path = st.ctx.simWorld.liftPath(lift);
  if (!path || p.liftS < STATION_M || p.liftS > path.total - STATION_M) return st.ctx.toast(LINES.hang, "info");
  st.active = true;
  st.talked = false;
  st.fallT = 0;
  st.panic = START_PANIC;
  st.lastTalk = st.clock - MIN_GAP_S;
  st.moan = 6;
  sitDown(st, lift);
  st.ctx.toast(LINES.stop, "info");
}

function installSharing(st: StallSt): void {
  const { net } = st;
  st.ctx.onDispose(
    net.listenQuest(LIFTSTOP_QID, (id, _nick, op, data) => {
      if (id === net.selfId || !validLiftStop(op, data)) return;
      const lift = data[0] as string;
      const path = st.ctx.simWorld.liftPath(lift);
      const from = net.remotes.map.get(id)?.samples.at(-1);
      if (path?.type !== "chair_lift" || (from && onLine(path.points, path.cum, from.x, from.z).off > BESIDE_M)) return;
      st.stops.tick(sinceSeen(st));
      if (op === "done") return st.stops.end(lift);
      if (lift === st.ctx.state().player.liftId) st.sayIn = SAY_AGAIN_S * (1 + Math.random() / 2);
      if (!st.stops.known(lift) && st.toldStop.ok(lift) && st.stops.begin(lift, (data[1] as number) / 10)) st.stoppedOn.set(lift, dayOf(st.ctx.state().time));
    }),
  );
  let room = "";
  const before = net.onWelcome;
  net.onWelcome = (name, resumed) => {
    before?.(name, resumed);
    if (room && name !== room) {
      st.stops.clear();
      st.toldStop = toldStops();
      st.talked = false;
    }
    room = name;
  };
  st.ctx.onDispose(() => {
    net.onWelcome = before;
  });
}

function installFrame(st: StallSt): void {
  st.ctx.onFrame("afterNpcs", (f) => {
    const s = f.state;
    if (s !== st.lastState) {
      st.lastState = s;
      st.active = false;
      st.hanging = null;
      st.stoppedOn.clear();
      st.sayDone = null;
      st.stops.clear();
      st.toldStop = toldStops();
      rideOn(st);
      st.rider.at.visible = false;
    }
    const p = s.player;
    const riding = p.mode === "lift" ? p.liftId : null;
    const real = sinceSeen(st);
    const passed = st.net.client.isOnline ? real : f.paused || !f.playing ? 0 : f.dt;
    st.stops.tick(passed);
    if (f.playing && !f.paused && !st.active) maybeStop(st, s);
    const stopped = st.stops.left(riding) > 0;
    if (!!s.liftStall !== stopped) s.liftStall = stopped;
    tellOthers(st, riding, passed);
    if (st.active && !stopped) rideOn(st);
    if (f.paused || !f.playing) return;
    st.clock += f.dt;
    if (st.fallT > 0 && !st.active) {
      st.fallT -= f.dt;
      const ground = st.ctx.world.heightAt(st.rider.at.position.x, st.rider.at.position.z) + 0.25;
      if (st.fallY > ground) {
        st.fallV += 9.8 * f.dt;
        st.fallY = Math.max(ground, st.fallY - st.fallV * f.dt);
        st.rider.at.rotation.x = Math.min(1.4, st.rider.at.rotation.x + f.dt * 2);
        if (st.fallY <= ground) audio.playOutdoors("land", st.rider.at.position.x, ground, st.rider.at.position.z);
      }
      st.rider.at.position.y = st.fallY;
      if (st.fallT <= 0) st.rider.at.visible = false;
    }
    if (st.hanging && riding !== st.hanging) st.hanging = null;
    if (riding && stopped && !st.hanging) hang(st, s, riding);
    if (!st.active) {
      if (st.hanging && !stopped) {
        st.hanging = null;
        jolt(p);
      }
      return;
    }
    if (p.mode !== "lift") {
      riderSound(st, "hail", 0.8, 1.2);
      st.ctx.npcs.bubbles.say(LINES.left, st.at.set(p.x, p.y + 2, p.z), { who: "Rider" });
      endEncounter(st);
      return;
    }
    st.panic = Math.min(100, st.panic + PANIC_PER_S * f.dt);
    if (st.seat) {
      if (st.sway.tick(f.dt)) riderSound(st, "creak", 0.7, 1.2);
      if ((st.moan -= f.dt) <= 0) {
        riderSound(st, "groan", 0.5, 1.4);
        st.moan = 9 + Math.random() * 5;
        st.ctx.npcs.bubbles.say(LINES.moan[Math.floor(Math.random() * LINES.moan.length)], st.at.set(st.seat.x, st.seat.y + 1.2, st.seat.z), { who: "Rider" });
      }
    }
    if (st.panic >= 100) {
      st.ctx.toast(LINES.bail, "info");
      riderSound(st, "hail", 1, 1.35);
      endEncounter(st, true);
      if (riding) st.stops.end(riding);
      st.sayDone = riding;
      return;
    }
    if (!stopped) {
      const earned = st.talked;
      st.hanging = null;
      jolt(p);
      endEncounter(st);
      if (!earned) return;
      const eur = tip(st.panic);
      st.ctx.push({ type: "crime", cmd: { a: "gain", amount: eur, text: LINES.tip(eur), kind: "good" } });
    }
  });
}

function installTalk(st: StallSt): void {
  st.ctx.onDispose(
    registerAction({
      id: "liftStall.talk",
      key: "Q",
      priority: PRIORITY.seat + 10,
      label: (s) => (st.active && s.player.mode === "lift" ? `Talk the rider down (panic ${Math.round(st.panic)}%)` : null),
      run: (s) => {
        if (!st.active || s.player.mode !== "lift") return false;
        const since = st.clock - st.lastTalk;
        st.lastTalk = st.clock;
        st.talked = true;
        const before = st.panic;
        st.panic = talk(st.panic, since);
        if (st.panic > before) riderSound(st, "groan", 0.7, 1.6);
        const line = st.panic > before ? LINES.rush : LINES.talk[Math.floor(Math.random() * LINES.talk.length)];
        st.ctx.npcs.bubbles.say(line, st.at.set(s.player.x, s.player.y + 1.6, s.player.z), { who: "You" });
        if (st.panic < 20 && before >= 20) st.ctx.toast(LINES.calmed, "info");
      },
    }),
  );
}

export default defineFeature("liftStall", {
  after: ["net"],
  mount(ctx) {
    const st = createState(ctx);
    installFrame(st);
    installTalk(st);
    installSharing(st);
    ctx.onDispose(() => {
      const s = ctx.state();
      s.liftStall = false;
      st.stops.clear();
    });
    const handle = {
      get panic() {
        return st.panic;
      },
      get active() {
        return st.active;
      },
      force() {
        st.doneDay = 0;
        st.stops.clear();
        st.stoppedOn.clear();
        st.forced = true;
      },
    };
    ctx.debug("liftStall", handle);
    return handle;
  },
});
