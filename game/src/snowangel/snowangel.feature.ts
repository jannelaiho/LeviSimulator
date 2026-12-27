import { audio } from "../audio";
import { type AppContext, defineFeature } from "../features/context";
import { HeardLimit, senderNear } from "../net/heard";
import { emoteFromBits, emoteToBits, remoteEmoteFor } from "../player/emotes";
import { ladderClimbing } from "../sim/climb";
import type { SimState } from "../sim/types";
import { AngelMarks } from "./marks";
import { ANGEL_EMOTE, ANGEL_S, angelPose, DOWN_S, pressedAt, SWEEP_S, SWEEPS } from "./pose";
import { ANGEL_QID, DEEP_M, deepSnow, doneData, readDone, SHALLOW_M, whyNot } from "./rules";

const STILL_MS = 1;
const LEFT_M = 0.35;
const SAME_M = 1;
const SENDER_M = 8;
const PUFF = 0.55;

interface Lying {
  x: number;
  z: number;
  yaw: number;
  t: number;
  mark: number;
}

interface AngelSt {
  ctx: AppContext;
  marks: AngelMarks;
  state: SimState | null;
  own: Lying | null;
  seen: Map<number, number>;
  watched: Map<number, number>;
  heard: HeardLimit;
}

const depthAt = (at: number): number => SHALLOW_M + (DEEP_M - SHALLOW_M) * Math.min(1, Math.max(0, (at - DOWN_S) / (SWEEP_S * SWEEPS)));

function busy(st: AngelSt, s: SimState): boolean {
  const { ctx } = st;
  return (
    !!ctx.get("ride").riding || !!ctx.get("tours").riding || ctx.get("conga").active || !!s.shotski?.run || !!ctx.get("minigames").current || ladderClimbing(s)
  );
}

const reason = (st: AngelSt, s: SimState): string | null => (busy(st, s) ? "not right now" : whyNot(s, st.ctx.world));

function land(st: AngelSt, x: number, z: number, yaw: number, size: number): number {
  const hx = Math.sin(yaw);
  const hz = Math.cos(yaw);
  st.ctx.get("banks").puffs.spawn(x + hx * 1.1, z + hz * 1.1, PUFF);
  audio.play("crunch", { x, y: st.ctx.world.heightAt(x, z), z }, { gain: 0.35, pitch: 0.7 });
  return st.marks.add(x, z, yaw, size);
}

function start(st: AngelSt, s: SimState): void {
  const p = s.player;
  st.ctx.get("wheels").stop();
  st.own = { x: p.x, z: p.z, yaw: p.yaw, t: 0, mark: -1 };
}

function getUp(st: AngelSt): void {
  const own = st.own;
  if (!own) return;
  st.own = null;
  if (own.mark < 0) return;
  const { x, z, yaw } = own;
  st.ctx.get("net").sendQuest("done", ANGEL_QID, doneData({ x, z, yaw, pressed: st.marks.pressedOf(own.mark), depth: depthAt(own.t) }));
}

function lie(st: AngelSt, own: Lying, dt: number, s: SimState): void {
  const p = s.player;
  const up = s.interior || p.mode !== "walk" || s.blackout || (s.brawl?.downT ?? 0) > 0 || p.pee || p.butt || p.bench || busy(st, s);
  if (up || Math.hypot(p.x - own.x, p.z - own.z) > LEFT_M) return getUp(st);
  own.t += dt;
  if (own.t >= ANGEL_S) return getUp(st);
  if (own.t < DOWN_S) return;
  if (own.mark < 0) own.mark = land(st, own.x, own.z, own.yaw, st.ctx.avatar.look.scale ?? 1);
  st.marks.press(own.mark, pressedAt(own.t), depthAt(own.t));
}

function watchFriends(st: AngelSt): void {
  const { remotes } = st.ctx.get("net");
  for (const r of remotes.list) {
    const c = r.cur;
    const lying = r.visible && !!c && !c.interior && c.mode === "walk" && emoteFromBits(c.flags) === ANGEL_EMOTE;
    const at = lying ? remoteEmoteFor(r.id, ANGEL_EMOTE) : -1;
    if (at < DOWN_S || at > ANGEL_S) {
      if (!lying && st.seen.size) st.seen.delete(r.id);
      continue;
    }
    const h = r.held;
    let mark = st.seen.get(r.id) ?? -1;
    if (mark < 0) {
      if (!deepSnow(h.x, h.z, h.yaw)) continue;
      mark = land(st, h.x, h.z, h.yaw, r.look.scale ?? 1);
      st.seen.set(r.id, mark);
      st.watched.set(r.id, mark);
    }
    st.marks.press(mark, pressedAt(at), depthAt(at));
  }
}

function hear(st: AngelSt, id: number, op: string, data: unknown[]): void {
  const net = st.ctx.get("net");
  if (op !== "done" || id === net.selfId) return;
  const a = readDone(data);
  if (!a || !senderNear(net.remotes.map, id, a.x, a.z, SENDER_M) || !st.heard.ok(id)) return;
  const marks = st.marks;
  const watched = st.watched.get(id) ?? -1;
  st.watched.delete(id);
  let mark = watched >= 0 && marks.feetAt(watched, a.x, a.z, SAME_M) ? watched : marks.near(a.x, a.z, a.yaw, SAME_M);
  if (mark < 0) mark = marks.add(a.x, a.z, a.yaw, net.remotes.map.get(id)?.look.scale ?? 1);
  marks.press(mark, a.pressed, a.depth);
}

function update(st: AngelSt, dt: number, s: SimState): void {
  if (s !== st.state) {
    st.state = s;
    st.own = null;
    st.seen.clear();
    st.watched.clear();
    st.marks.clear();
  }
  if (st.own) lie(st, st.own, dt, s);
  if (!s.interior) watchFriends(st);
  st.marks.update(dt);
}

function choose(st: AngelSt): void {
  if (st.own) return getUp(st);
  const s = st.ctx.state();
  const p = s.player;
  const why = reason(st, s) ?? (Math.hypot(p.vx, p.vz) > STILL_MS ? "stand still first" : null);
  if (why) return st.ctx.toast(`${why[0].toUpperCase()}${why.slice(1)}.`, "info");
  start(st, s);
}

export default defineFeature("snowangel", {
  after: ["net", "wheels", "banks", "pee", "conga", "ride", "tours", "minigames"],
  mount(ctx) {
    const { scene, world } = ctx;
    const marks = new AngelMarks(scene, world.ground, (x, z) => world.heightAt(x, z) - world.ground.hf.heightAt(x, z));
    const st: AngelSt = { ctx, marks, state: null, own: null, seen: new Map(), watched: new Map(), heard: new HeardLimit(2, 10) };
    const net = ctx.get("net");
    const { avatar } = ctx;
    const pose = avatar.emote;
    avatar.emote = (t, mode, time) => (st.own && mode === "walk" ? angelPose(t, st.own.t) : (pose?.(t, mode, time) ?? null));
    const bits = net.emoteBits;
    net.emoteBits = () => (st.own ? emoteToBits(ANGEL_EMOTE) : (bits?.() ?? 0));
    ctx.get("wheels").emoteExtras.push({
      slot: (s) => (st.own ? { icon: "angel", label: "Get up" } : { icon: "angel", label: "Snow angel", sub: reason(st, s) ?? "lie back and sweep" }),
      run: () => choose(st),
    });
    ctx.onDispose(net.listenQuest(ANGEL_QID, (id, _nick, op, data) => hear(st, id, op, data)));
    ctx.onFrame("afterRemotes", (f) => {
      if (f.playing) update(st, f.paused ? 0 : f.dt, f.state);
    });
    ctx.debug("snowangel", { st, choose: () => choose(st), whyNot: () => reason(st, ctx.state()) });
    ctx.onDispose(() => st.marks.dispose());
  },
});
