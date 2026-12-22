import * as THREE from "three";
import { audio } from "../audio";
import { type AppContext, defineFeature } from "../features/context";
import { runIdle } from "../idle";
import { idlePose } from "../npc/anim";
import type { Pose } from "../npc/rig";
import { PRIORITY, registerAction } from "../player/actions";
import { emoteFromBits, emoteToBits } from "../player/emotes";
import type { BoardReply } from "../scores/proto";
import { reportScore } from "../scores/report";
import type { SimState } from "../sim/types";
import { type Equipped, inHand } from "../sim/equipped";
import { TOUCH } from "../ui/device";
import { eventOfDay } from "../weather/events";
import { wx } from "../weather/state";
import { setThinSolids } from "../world/thinSolids";
import { ColdField } from "./field";
import { COLD_EMOTE, thermometerPose } from "./pose";
import { ColdPost, postSolid, smallThermometer, type Week } from "./post";
import { BOARD, cleanCold, comparedTo, degrees, follow, nightOf, SETTLED_C, STILL_ENOUGH, tenth, WARMEST_C, whereFrom } from "./rules";

declare module "../features/context" {
  interface Handles {
    coldspot: { post: () => { x: number; z: number } | null; night: () => boolean };
  }
}

const REACH_M = 1.9;
const SEE_M = 140;
const FETCH_M = 60;
const FETCH_MS = 60_000;
const AFTER_WRITE_MS = 5000;
const STILL_MS = 0.7;
const LEAVE_M = 1;
const LINE_S = 7;
const ABOVE_HAND_M = 0.25;
const FRIENDS_MAX = 16;
const HAND: Equipped = { kind: "empty", id: null };

interface ColdSt {
  ctx: AppContext;
  field: ColdField | null;
  post: ColdPost | null;
  at: { x: number; z: number; r: number };
  inHand: THREE.Group;
  friends: THREE.Group[];
  state: SimState | null;
  savedNight: number | null;
  week: Week;
  askAt: number;
  asking: boolean;
  shownC: number;
  look: { x: number; z: number } | null;
  lastStop: number | null;
  settled: boolean;
  text: string;
  textC: number;
  line: string;
  lineT: number;
}

const hasIt = (s: SimState): boolean => s.cold?.out === true;
const coldNight = (): boolean => wx.still >= STILL_ENOUGH;
const doneTonight = (s: SimState): boolean => s.cold?.night === nightOf(wx.now);

function say(st: ColdSt, text: string): void {
  st.line = text;
  st.lineT = LINE_S;
}

function weekLine(week: Week): string {
  if (week === undefined) return "";
  return week ? `Coldest this week: ${degrees(week.c)}, ${week.nick}. ` : "Nobody has written anything down this week. ";
}

/** Cold snaps are the nights everybody can count on, so the post tells when the next one starts. */
function outlook(): string {
  if (coldNight()) return "Tonight is still and clear.";
  const day = Math.floor(wx.now / 1440) + 1;
  for (let d = day; d <= day + 2; d++) {
    const ev = eventOfDay(d, wx.season.id);
    if (ev?.kind !== "cold" || ev.end <= wx.now) continue;
    if (ev.start <= wx.now) return "The cold snap is on. Come back when it gets dark.";
    const h = String(Math.floor((ev.start % 1440) / 60)).padStart(2, "0");
    return `Not tonight's air. A cold snap comes ${d === day ? "today" : d === day + 1 ? "tomorrow" : "the day after tomorrow"} at ${h}:00.`;
  }
  return "Wind or cloud keeps the air mixed. It takes a still, clear night.";
}

function atPost(st: ColdSt, s: SimState): boolean {
  const p = s.player;
  return !!st.post && (p.mode === "walk" || p.mode === "ski") && Math.hypot(p.x - st.at.x, p.z - st.at.z) < REACH_M;
}

function postLabel(st: ColdSt, s: SimState): string | null {
  if (!atPost(st, s)) return null;
  if (hasIt(s)) return "Hang the thermometer back";
  return coldNight() && !doneTonight(s) ? "Take the thermometer" : "Read the big thermometer";
}

function usePost(st: ColdSt, s: SimState): void {
  if (hasIt(s)) {
    st.ctx.push({ type: "cold", cmd: { a: "back" } });
    st.look = null;
    return say(st, "Back on its nail.");
  }
  if (doneTonight(s)) return say(st, `${weekLine(st.week)}You have had your one reading tonight.`);
  if (!coldNight()) return say(st, weekLine(st.week) + outlook());
  st.ctx.push({ type: "cold", cmd: { a: "take" } });
  st.shownC = wx.hereC;
  st.lastStop = null;
  audio.play("clack", { x: st.at.x, y: s.player.y + 1.4, z: st.at.z }, { gain: 0.3 });
  say(st, `One reading a night. Cold air runs downhill and lies in the low, open places. Stop there and look${TOUCH ? "" : " (<b>Q</b>)"}.`);
}

function mayLook(s: SimState): boolean {
  const p = s.player;
  if (!hasIt(s) || s.interior || (p.mode !== "walk" && p.mode !== "ski") || !p.grounded || p.bench || p.pee || p.butt) return false;
  return inHand(s, null, HAND).kind === "empty" && Math.hypot(p.vx, p.vz) < STILL_MS;
}

const goodReading = (st: ColdSt): boolean => coldNight() && st.shownC <= WARMEST_C;

function lookLabel(st: ColdSt, s: SimState): string | null {
  if (!mayLook(s)) return null;
  if (!st.look) return "Look at the thermometer";
  if (!st.settled) return "Wait for it to settle";
  return goodReading(st) ? `Write down ${degrees(st.shownC)}` : "Put the thermometer away";
}

function useLook(st: ColdSt, s: SimState): void {
  if (!mayLook(s)) return;
  const { x, z } = s.player;
  if (!st.look) {
    st.look = { x, z };
    st.settled = false;
    st.text = "";
    st.lineT = 0;
    return;
  }
  if (!st.settled) return;
  if (!goodReading(st)) return stopLooking(st);
  const { link } = st.ctx.get("scores");
  if (link.uploads && !link.online()) return say(st, "No connection to the village. Keep the thermometer and write it down in a moment.");
  const c = tenth(st.shownC);
  const night = nightOf(wx.now);
  st.look = null;
  if (doneTonight(s)) return say(st, "You have had your one reading tonight.");
  st.ctx.push({ type: "cold", cmd: { a: "write", night, tempC: c } });
  const where = whereFrom(x, z, st.ctx.world.stats.square);
  reportScore(BOARD, c, where);
  audio.play("cheer", null, { bus: "ui", gain: 0.2 });
  const milder = tenth(wx.tempC - c);
  say(st, `Written down: ${degrees(c)}, ${where}.${milder >= 1 ? ` In the village it is ${milder.toFixed(1)} milder, and they complain there too.` : ""}`);
  st.askAt = Date.now() + AFTER_WRITE_MS;
}

function stopLooking(st: ColdSt): void {
  if (!st.look) return;
  st.look = null;
  if (st.settled) st.lastStop = st.shownC;
}

function lookText(st: ColdSt): string {
  const c = tenth(st.shownC);
  if (st.text && c === st.textC) return st.text;
  st.textC = c;
  if (!st.settled) return (st.text = `${degrees(c)}, still moving`);
  const than = comparedTo(st.lastStop, c);
  const write = goodReading(st) ? "Write it down, or walk on" : coldNight() ? "Too mild to write down" : "The air is mixing. Wait for a still, clear sky";
  return (st.text = `${degrees(c)}${than ? `, ${than}` : ""} · ${write}`);
}

function lookPose(t: Pose, mode: string, time: number): number {
  if (mode === "walk") idlePose(t, time, 5, 0);
  return thermometerPose(t);
}

function installPose(st: ColdSt): void {
  const { avatar } = st.ctx;
  const prev = avatar.emote;
  avatar.emote = (t, mode, time) => (st.look ? lookPose(t, mode, time) : prev ? prev(t, mode, time) : null);
}

function showInHand(st: ColdSt): void {
  const g = st.inHand;
  g.visible = !!st.look;
  if (!st.look) return;
  const { avatar } = st.ctx;
  st.ctx.get("crime").view.handPos(g.position, avatar.renderedYaw);
  g.position.y += ABOVE_HAND_M;
  g.rotation.y = avatar.renderedYaw;
}

function showFriends(st: ColdSt): void {
  let n = 0;
  for (const r of st.ctx.get("net").remotes.list) {
    if (n >= FRIENDS_MAX) break;
    const h = r.held;
    if (!r.visible || !r.cur || r.cur.interior || h.far || emoteFromBits(r.cur.flags) !== COLD_EMOTE) continue;
    if (n === st.friends.length) {
      st.friends.push(smallThermometer());
      st.ctx.scene.add(st.friends[n]);
    }
    const g = st.friends[n++];
    st.ctx.get("crime").view.handOf(g.position, h.x, h.y, h.z, h.yaw, r.drawnPose, r.look);
    g.position.y += ABOVE_HAND_M;
    g.rotation.y = h.yaw;
    g.visible = true;
  }
  for (; n < st.friends.length; n++) st.friends[n].visible = false;
}

function tellFriends(st: ColdSt): void {
  const net = st.ctx.get("net");
  const prev = net.emoteBits;
  net.emoteBits = () => (st.look ? emoteToBits(COLD_EMOTE) : (prev?.() ?? 0));
}

async function askWeek(st: ColdSt): Promise<void> {
  const { link } = st.ctx.get("scores");
  st.asking = true;
  st.askAt = Date.now() + FETCH_MS;
  try {
    const r = await link.call<BoardReply>("GET", "/board", undefined, { b: BOARD, p: "w" });
    if (r?.status !== 200 || !Array.isArray(r.rows)) return;
    const top = r.rows[0];
    st.week = top ? { nick: String(top[1]), c: Number(top[2]) } : null;
  } finally {
    st.asking = false;
  }
}

function updatePost(st: ColdSt, s: SimState): void {
  const { post, at, ctx } = st;
  if (!post) return;
  const eye = ctx.camera.position;
  const d = Math.hypot(at.x - eye.x, at.z - eye.z);
  post.group.visible = !s.interior && d < SEE_M;
  if (!post.group.visible) return;
  post.small.visible = !hasIt(s);
  post.show(wx.tempC, st.week);
  if (d < FETCH_M && !st.asking && Date.now() >= st.askAt && ctx.get("scores").link.online()) void askWeek(st);
}

function update(st: ColdSt, dt: number, s: SimState): void {
  if (s !== st.state) {
    st.state = s;
    cleanCold(s);
    st.savedNight = s.cold?.night ?? null;
    st.look = null;
    st.lastStop = null;
    st.lineT = 0;
    st.shownC = wx.hereC;
  }
  const p = s.player;
  wx.hereOffset = st.field && !s.interior ? st.field.offset(p.x, p.y, p.z, nightOf(wx.now), wx.still) : 0;
  if (st.lineT > 0) st.lineT -= dt;
  if (hasIt(s)) st.shownC = follow(st.shownC, s.interior ? 20 : wx.hereC, dt, !!st.look);
  if (st.look) {
    if (!mayLook(s) || Math.hypot(p.x - st.look.x, p.z - st.look.z) > LEAVE_M) stopLooking(st);
    else if (!st.settled && Math.abs(st.shownC - wx.hereC) < SETTLED_C) {
      st.settled = true;
      st.text = "";
    }
  }
  const night = s.cold?.night ?? null;
  if (night !== st.savedNight) {
    st.savedNight = night;
    st.ctx.get("profiles").save(s);
  }
  updatePost(st, s);
  showInHand(st);
  showFriends(st);
}

const RINGS_M = [16, 20, 24, 29, 34, 40, 47];
const TURNS = 24;

export function postPlace(world: AppContext["world"]): { x: number; z: number; yaw: number } | null {
  const [sx, sz] = world.stats.square;
  const probe = new THREE.Vector3();
  const free = (x: number, z: number, r: number): boolean => {
    probe.set(x, 0, z);
    return !world.collide(probe, r) && !world.isOnRoad(x, z) && !world.keepClear.hit(x, z, r) && !world.placement?.occHit(x, z, r);
  };
  for (const r of RINGS_M)
    for (let i = 0; i < TURNS; i++) {
      const a = (i / TURNS) * Math.PI * 2;
      const x = sx + Math.sin(a) * r,
        z = sz + Math.cos(a) * r;
      const fx = -Math.sin(a),
        fz = -Math.cos(a);
      if (world.isOnPath?.(x, z) || !free(x, z, 1.1) || !free(x + fx * 1.8, z + fz * 1.8, 0.8) || !free(x + fx * 3.4, z + fz * 3.4, 0.6)) continue;
      return { x, z, yaw: Math.atan2(fx, fz) };
    }
  return null;
}

function buildPost(st: ColdSt): void {
  const { world, scene } = st.ctx;
  const at = postPlace(world);
  if (!at) return;
  st.at.x = at.x;
  st.at.z = at.z;
  st.post = new ColdPost(at.x, world.heightAt(at.x, at.z), at.z, at.yaw);
  scene.add(st.post.group);
  setThinSolids("coldpost", postSolid(at));
  world.clearGround(at.x, at.z, 1.5);
}

function buildingSpots(ctx: AppContext): { x: number; z: number }[] {
  return ctx.world.features.buildings.map(({ points }) => {
    let x = 0,
      z = 0;
    for (const p of points) (x += p[0]), (z += p[1]);
    return { x: x / points.length, z: z / points.length };
  });
}

export default defineFeature("coldspot", {
  after: ["scores", "profiles", "season", "interiors", "crime", "net"],
  mount(ctx) {
    const st: ColdSt = {
      ctx,
      field: null,
      post: null,
      at: { x: 0, z: 0, r: 0.4 },
      inHand: smallThermometer(),
      friends: [],
      state: null,
      savedNight: null,
      week: undefined,
      askAt: 0,
      asking: false,
      shownC: wx.tempC,
      look: null,
      lastStop: null,
      settled: false,
      text: "",
      textC: 0,
      line: "",
      lineT: 0,
    };
    st.inHand.visible = false;
    ctx.scene.add(st.inHand);
    const { hf } = ctx.world.ground;
    runIdle(() => {
      st.field = new ColdField({ size: ctx.world.meta.size, heightAt: (x, z) => hf.heightAt(x, z), buildings: buildingSpots(ctx) });
    });
    buildPost(st);
    installPose(st);
    tellFriends(st);
    ctx.onDispose(
      registerAction({
        id: "cold:post",
        priority: PRIORITY.talk + 3,
        focus: "static",
        label: (s) => postLabel(st, s),
        at: () => st.at,
        run: (s) => usePost(st, s),
      }),
    );
    ctx.onDispose(registerAction({ id: "cold:look", key: "Q", priority: PRIORITY.skis - 50, label: (s) => lookLabel(st, s), run: (s) => useLook(st, s) }));
    ctx.onPromptOverride((s) => (st.lineT > 0 ? st.line : st.look && !atPost(st, s) ? lookText(st) : null));
    ctx.onFrame("afterNpcs", (f) => {
      if (f.playing) update(st, f.paused ? 0 : f.dt, f.state);
    });
    ctx.debug("coldspot", { st, wx });
    ctx.onDispose(() => {
      st.post?.dispose();
      st.inHand.removeFromParent();
      for (const g of st.friends) g.removeFromParent();
      setThinSolids("coldpost", []);
      wx.hereOffset = 0;
    });
    return { post: () => (st.post ? st.at : null), night: coldNight };
  },
});
