import * as THREE from "three";
import { ease } from "../comfort/timing";
import { audio } from "../audio";
import { Repeat } from "../audio/repeat";
import { type AppContext, defineFeature } from "../features/context";
import { JobBoards } from "../jobs/board";
import { TOOL } from "../npc/loads";
import { featureAnchor } from "../place/anchors";
import { aimAt, PRIORITY, registerAction } from "../player/actions";
import { onFoot } from "../player/onFoot";
import { emoteToBits } from "../player/emotes";
import { rightTaken } from "../player/loadPose";
import { BOARD_REACH } from "../player/reach";
import { standFree, takenByFriend } from "../player/workSpot";
import { deed } from "../sim/deeds";
import { hourOfDay } from "../sim/state";
import type { SimState } from "../sim/types";
import type { PisteData } from "../types";
import { CANNON_QID } from "../net/protocol";
import type { Plumes } from "../world/plumes";
import { humAt, plume, StandingHeap } from "./heap";
import {
  type CannonPose,
  CLOSES_H,
  type HeapRecord,
  hiring,
  keepOwnDay,
  KNOCKS,
  newHeap,
  onShift,
  OPENS_H,
  PAY,
  readHeap,
  realMs,
  ThawJob,
  tipFor,
} from "./rules";
import { type HeapTimes, SharedHeaps } from "./share";
import { type CannonRow, cannonRow, type Ground, heapPlace, pickSick } from "./sites";
import { KNOCK_EMOTE, KNOCK_STANDS, knockPose, SWING_S } from "./pose";
import { CannonIce } from "./view";

declare module "../sim/deeds" {
  interface Deeds {
    cannon: true;
  }
}

const ROWS = ["piste.front", "piste.slope8"] as const;
const HEAP_KEY = "levisim.cannonheap.v1";
const EAR_REACH_M = 3.2;
const HUMS = 2;
const KNOCK_REF_M = 14;
const SAVE_EVERY_S = 10;
const AT_SPOT_M = 0.3;
const NOZZLE_Y = 2;
const LISTEN = "Listen to the snow cannon";
const EVEN = "It hums evenly.";
const THAW = Array.from({ length: KNOCKS }, (_, i) => `Knock the ice off when it coughs (${i}/${KNOCKS})`);
const SLIPPED = "Wait for the cough";
const KNOCK_OPTS = { gain: 1, ref: KNOCK_REF_M };

interface Board {
  piste: PisteData;
  x: number;
  z: number;
  row: CannonRow | null;
}

type CannonSt = ReturnType<typeof createState>;

function shareHeaps(ctx: AppContext, adopt: (times: HeapTimes) => void): SharedHeaps {
  const { world } = ctx;
  return new SharedHeaps({
    cannons: world.fanCannons,
    placeOf: (c) => world.heaps.without(() => heapPlace(c, ground(ctx))),
    build: (h) => new StandingHeap(ctx, h),
    adopt,
    send: (data) => ctx.get("net").sendCatchUp("mark", CANNON_QID, data),
  });
}

function createState(ctx: AppContext, shared: SharedHeaps) {
  return {
    ctx,
    events: ctx.get("events"),
    profiles: ctx.get("profiles"),
    boards: new JobBoards(ctx.scene),
    places: [] as Board[],
    board: null as Board | null,
    job: null as ThawJob | null,
    jobState: null as SimState | null,
    lastSick: -1,
    row: null as Plumes | null,
    friendsHeaps: 0,
    sick: null as Plumes | null,
    ice: null as CannonIce | null,
    coughed: 0,
    clock: 0,
    pressedAt: -1,
    slipUntil: 0,
    swingT: 0,
    hums: Array.from({ length: HUMS }, () => new Repeat(1.9, 2.1)),
    near: new Array<number>(HUMS).fill(-1),
    heap: null as HeapRecord | null,
    standing: null as StandingHeap | null,
    shared,
    heapSave: new Repeat(SAVE_EVERY_S),
    lastTime: Number.NaN,
    lastNow: 0,
    lastShared: false,
    lastState: null as SimState | null,
    target: { x: 0, z: 0, label: "", icon: "❄️" },
  };
}

function ground(ctx: AppContext): Ground {
  const { world } = ctx;
  return {
    features: world.features,
    hf: world.ground.hf,
    heightAt: (x, z) => world.heightAt(x, z),
    obstacleNear: (x, z, r) => world.placement?.obstacleNear(x, z, r) ?? false,
  };
}

function placeBoards(st: CannonSt): void {
  const { world } = st.ctx;
  const probe = new THREE.Vector3();
  for (const anchor of ROWS) {
    const piste = world.features.pistes.find((p) => p.id === featureAnchor(anchor));
    if (!piste) continue;
    const { bottom, uphill } = cannonRow(piste, [], ground(st.ctx));
    const [ux, uz] = uphill;
    search: for (const up of [10, 18, 26, 2])
      for (const side of [11, -11, 15, -15, 20, -20]) {
        probe.set(bottom[0] + ux * up - uz * side, 0, bottom[1] + uz * up + ux * side);
        if (world.collide(probe, 1.2) || world.isOnRoad(probe.x, probe.z) || world.liftNear(probe.x, probe.z, 16)) continue;
        st.places.push({ piste, x: probe.x, z: probe.z, row: null });
        const small = `nights ${OPENS_H}–0${CLOSES_H} · good ears needed`;
        st.boards.add("SNOW CANNON HAND WANTED", small, probe.x, world.heightAt(probe.x, probe.z), probe.z, Math.atan2(-ux, -uz));
        break search;
      }
  }
}

function boardAt(st: CannonSt, s: SimState): Board | null {
  if (!onFoot(s)) return null;
  for (const b of st.places) if (Math.hypot(b.x - s.player.x, b.z - s.player.z) < BOARD_REACH) return b;
  return null;
}

function clearJob(st: CannonSt): void {
  st.job = null;
  st.shared.work(null);
  st.jobState = null;
  st.board = null;
  st.row?.dispose();
  st.sick?.dispose();
  st.ice?.dispose();
  st.row = st.sick = st.ice = null;
  if (st.events.jobTarget === st.target) st.events.jobTarget = null;
}

function rowOf(st: CannonSt, b: Board): CannonRow {
  const { world } = st.ctx;
  b.row ??= world.heaps.without(() => cannonRow(b.piste, world.fanCannons, ground(st.ctx)));
  return b.row;
}

function sprayRow(st: CannonSt, row: CannonRow, sick: number): void {
  st.row?.dispose();
  st.friendsHeaps = st.shared.count;
  st.row = plume(
    st.ctx,
    row.cannons.filter((c, n) => n !== sick && !c.sprays && !st.shared.growing(c, Date.now())),
  );
}

function take(st: CannonSt, s: SimState, b: Board, rand = Math.random()): void {
  const { ctx } = st;
  if (st.events.jobTarget) return ctx.toast("Finish the job you have first.", "info");
  if (!hiring(hourOfDay(s))) return ctx.toast(`Come back between ${OPENS_H}:00 and 0${CLOSES_H}:00.`, "info");
  if (st.heap) return ctx.toast("Come back tomorrow night.", "info");
  const row = rowOf(st, b);
  const { cannons } = row;
  const i = pickSick(row, rand, st.lastSick, (c) => st.shared.has(c));
  const sick = cannons[i];
  if (!sick?.heap) return ctx.toast("Nothing to fix tonight.", "info");
  st.lastSick = i;
  st.shared.work(sick);
  st.board = b;
  st.job = new ThawJob(
    i,
    cannons.map(() => false),
  );
  st.jobState = s;
  st.coughed = 0;
  sprayRow(st, row, i);
  st.sick = plume(ctx, [sick], true);
  st.ice = new CannonIce(sick.x, ctx.world.heightAt(sick.x, sick.z), sick.z, sick.yaw);
  ctx.scene.add(st.ice.group);
  st.target.x = cannons.reduce((sum, c) => sum + c.x, 0) / cannons.length;
  st.target.z = cannons.reduce((sum, c) => sum + c.z, 0) / cannons.length;
  st.target.label = `${cannons.length} cannons, one is freezing`;
  st.events.jobTarget = st.target;
  ctx.toast(`One of the ${cannons.length} cannons above has ice in its fan. Find the one that knocks. €${PAY}, more if you hit it right.`, "info");
}

function cannonAt(st: CannonSt, s: SimState): number {
  const row = st.board?.row;
  if (!st.job || !row || !onFoot(s)) return -1;
  let best = -1,
    bestD = EAR_REACH_M;
  for (let i = 0; i < row.cannons.length; i++) {
    const d = Math.hypot(row.cannons[i].x - s.player.x, row.cannons[i].z - s.player.z);
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  return best;
}

function cannonLabel(st: CannonSt, s: SimState): string | null {
  const i = cannonAt(st, s);
  if (!st.job || i < 0) return null;
  if (!st.job.heard[i]) return LISTEN;
  if (i !== st.job.sick) return EVEN;
  return st.clock < st.slipUntil ? SLIPPED : THAW[Math.min(st.job.hits, KNOCKS - 1)];
}

function sound(st: CannonSt, name: string, c: CannonPose, gain: number, pitch = 1): void {
  audio.playOutdoors(name, c.x, st.ctx.world.heightAt(c.x, c.z) + NOZZLE_Y, c.z, { gain, pitch, ref: 8 });
}

function useCannon(st: CannonSt, s: SimState): boolean {
  const i = cannonAt(st, s);
  const { job } = st;
  const row = st.board?.row;
  if (!job || !row || i < 0) return false;
  const c = row.cannons[i];
  if (!job.heard[i]) {
    job.listen(i);
    if (job.found) {
      st.target.x = c.x;
      st.target.z = c.z;
      st.target.label = "The cannon with ice in its fan";
      standAtFan(st, s, c);
    }
    return true;
  }
  if (i !== job.sick) return true;
  const coughs = st.pressedAt >= 0 ? st.pressedAt : (st.sick?.coughs ?? 0);
  st.pressedAt = -1;
  const r = job.knock(coughs, st.clock, ease());
  if (r === "none") return true;
  st.swingT = SWING_S;
  standAtFan(st, s, c);
  if (r === "slip") {
    st.slipUntil = st.clock + 1.5;
    sound(st, "clack", c, 0.6, 0.8);
    return true;
  }
  sound(st, "treeCrack", c, 0.9, 1.5);
  st.ice?.knockOff(job.hits);
  if (job.thawed) finish(st, s, job, row);
  return true;
}

function finish(st: CannonSt, s: SimState, job: ThawJob, row: CannonRow): void {
  const { ctx } = st;
  const c = row.cannons[job.sick];
  const tip = tipFor(job.slips);
  s.stats.money += PAY + tip;
  deed(s, "cannon");
  sound(st, "engine", c, 0.8, 0.8);
  audio.play("cash", null, { gain: 0.6, delay: 0.8 });
  st.profiles.save(s);
  if (c.heap) {
    setHeap(st, newHeap(c.heap, c, hourOfDay(s), Date.now()));
    saveHeap(st);
  }
  clearJob(st);
  ctx.toast(`It hums. €${PAY}${tip ? ` and €${tip} extra` : ""}. By morning there is a heap to jump from.`, "good");
}

function saveHeap(st: CannonSt): void {
  try {
    if (st.heap) localStorage.setItem(HEAP_KEY, JSON.stringify(st.heap));
    else localStorage.removeItem(HEAP_KEY);
  } catch {
    // storage is blocked: the heap lasts until the page is closed
  }
}

function loadHeap(st: CannonSt): void {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(HEAP_KEY);
  } catch {
    // storage is blocked: there is no heap to bring back
  }
  const h = readHeap(raw, Date.now());
  if (!h || !st.ctx.world.fanCannons.some((c) => Math.hypot(c.x - h.cannon.x, c.z - h.cannon.z) < 1)) return;
  setHeap(st, h);
}

function setHeap(st: CannonSt, h: HeapRecord | null): void {
  st.standing?.dispose();
  st.heap = h;
  st.shared.setMine(h);
  st.standing = h && new StandingHeap(st.ctx, h);
}

function growHeap(st: CannonSt, dt: number, s: SimState): void {
  const shared = !!s.clockShared;
  const jump = s.time - st.lastTime;
  const now = Date.now();
  const drift = now - st.lastNow - realMs(jump);
  const lastShared = st.lastShared;
  const newState = s !== st.lastState;
  st.lastNow = now;
  st.lastTime = s.time;
  st.lastShared = shared;
  st.lastState = s;
  const h = st.heap;
  if (!h) return;
  const jumped = keepOwnDay(h, now, shared, lastShared, newState, drift);
  if (st.heapSave.tick(dt) || jumped) saveHeap(st);
  if (now >= h.until) {
    setHeap(st, null);
    saveHeap(st);
    return;
  }
}

function hum(st: CannonSt, dt: number, s: SimState, job: ThawJob, row: CannonRow): void {
  const { near } = st;
  const now = Date.now();
  near.fill(-1);
  for (let k = 0; k < HUMS; k++) {
    let bestD = Infinity;
    for (let i = 0; i < row.cannons.length; i++) {
      if (i === job.sick || i === near[0] || st.shared.growing(row.cannons[i], now)) continue;
      const d = Math.hypot(row.cannons[i].x - s.player.x, row.cannons[i].z - s.player.z);
      if (d < bestD) {
        bestD = d;
        near[k] = i;
      }
    }
    if (near[k] < 0 || !st.hums[k].tick(dt)) continue;
    const c = row.cannons[near[k]];
    humAt(st.ctx, c, 0.95 + ((near[k] * 0.37) % 1) * 0.1);
  }
}

function work(st: CannonSt, dt: number, s: SimState): void {
  const { job, sick } = st;
  const row = st.board?.row;
  if (!job || !row || !sick) return;
  if (s !== st.jobState) return clearJob(st);
  if (!onShift(hourOfDay(s))) {
    st.ctx.toast("Morning. The day crew takes over, and gets the pay.", "bad");
    return clearJob(st);
  }
  if (st.shared.count !== st.friendsHeaps) sprayRow(st, row, job.sick);
  hum(st, dt, s, job, row);
  const cough = Math.floor(sick.coughs);
  if (cough !== st.coughed) {
    st.coughed = cough;
    const c = row.cannons[job.sick];
    audio.playOutdoors("cannonKnock", c.x, st.ctx.world.heightAt(c.x, c.z) + NOZZLE_Y, c.z, KNOCK_OPTS);
  }
}

const inHand = (st: CannonSt, s: SimState): boolean => !!st.job?.found && !st.job.thawed && cannonAt(st, s) === st.job.sick;

/** Steps the player before the sick cannon's fan, unless something is in the way there. */
function standAtFan(st: CannonSt, s: SimState, c: CannonPose): void {
  const sin = Math.sin(c.yaw);
  const cos = Math.cos(c.yaw);
  const p = s.player;
  const { world } = st.ctx;
  for (const at of KNOCK_STANDS) {
    const x = c.x + at.x * cos + at.z * sin;
    const z = c.z - at.x * sin + at.z * cos;
    if (takenByFriend(st.ctx.get("net").remotes.map.values(), x, z) || !standFree((q, r) => world.collide(q, r), s, x, world.heightAt(x, z), z)) continue;
    if (Math.hypot(p.x - x, p.z - z) > AT_SPOT_M || Math.cos(p.yaw - c.yaw) < 0.9) st.ctx.push({ type: "teleport", x, z, yaw: c.yaw });
    return;
  }
}

function installPose(st: CannonSt): void {
  const { avatar } = st.ctx;
  const prev = avatar.emote;
  avatar.emote = (t, mode, time) => {
    if (st.swingT > 0 && mode === "walk") {
      avatar.hold.tool = TOOL.mallet;
      return knockPose(t, time, SWING_S - st.swingT);
    }
    const rate = prev?.(t, mode, time) ?? null;
    if (rate == null && mode === "walk" && !rightTaken(t) && inHand(st, st.ctx.state())) avatar.hold.tool = TOOL.mallet;
    return rate;
  };
  const net = st.ctx.get("net");
  const prevBits = net.emoteBits;
  net.emoteBits = () => (st.swingT > 0 && st.ctx.state().player.mode === "walk" ? emoteToBits(KNOCK_EMOTE) : (prevBits?.() ?? 0));
}

function installActions(st: CannonSt): void {
  const { ctx } = st;
  ctx.onDispose(
    registerAction({
      id: "cannon:board",
      priority: PRIORITY.door + 10,
      focus: "static",
      label: (s) => (boardAt(st, s) ? (st.job ? "Give the cannon job back" : "Take the night job on the snow cannons") : null),
      at: (s) => boardAt(st, s),
      run: (s) => {
        const b = boardAt(st, s);
        if (!b) return false;
        if (st.job) clearJob(st);
        else take(st, s, b);
      },
    }),
  );
  ctx.onDispose(
    registerAction({
      id: "cannon:use",
      priority: PRIORITY.event,
      focus: "static",
      label: (s) => cannonLabel(st, s),
      at: (s) => st.board?.row?.cannons[cannonAt(st, s)] ?? null,
      aim: (s) => {
        const c = st.job?.found ? st.board?.row?.cannons[cannonAt(st, s)] : null;
        return c ? aimAt(s.player.x, s.player.z, s.player.yaw, c.x, c.z) : 0;
      },
      pressed: () => (st.pressedAt = st.sick?.coughs ?? -1),
      run: (s) => useCannon(st, s),
    }),
  );
  installPose(st);
}

export default defineFeature("snowcannon", {
  after: ["profiles", "events", "jobs", "lesson", "fishnet", "net"],
  mount(ctx) {
    const shared = shareHeaps(ctx, (times) => {
      if (!st.heap) return;
      Object.assign(st.heap, times);
      st.standing?.regrow();
      saveHeap(st);
    });
    const st: CannonSt = createState(ctx, shared);
    placeBoards(st);
    loadHeap(st);
    installActions(st);
    const net = ctx.get("net");
    const stopListening = net.listenQuest(CANNON_QID, (id, _nick, op, data) => {
      if (id !== net.selfId) st.shared.hear(id, op, data, Date.now());
    });
    const prevWelcome = net.onWelcome;
    net.onWelcome = (room, resumed) => {
      prevWelcome?.(room, resumed);
      st.shared.joined(resumed);
    };
    ctx.onFrame("afterVehicles", (f) => {
      if (!f.playing || f.paused) return;
      const { state: s, dt } = f;
      st.clock += dt;
      st.swingT = Math.max(0, st.swingT - dt);
      const vh = ctx.renderer.domElement.height;
      st.row?.update(dt, vh);
      st.sick?.update(dt, vh);
      st.ice?.update(dt);
      growHeap(st, dt, s);
      st.standing?.update(dt, vh, s.player.x, s.player.z);
      st.shared.update(dt, vh, s.player.x, s.player.z, st.heap, !!s.clockShared, Date.now());
      work(st, dt, s);
    });
    ctx.debug("snowcannon", {
      st,
      take: (n: number, rand: number) => take(st, ctx.state(), st.places[n], rand),
      heap: (n: number, i: number, hour: number) => {
        const b = st.places[n];
        const c = rowOf(st, b).cannons[i];
        if (c.heap) setHeap(st, newHeap(c.heap, c, hour, Date.now()));
        return c;
      },
    });
    ctx.onDispose(() => {
      clearJob(st);
      setHeap(st, null);
      st.shared.clear();
      stopListening();
      net.onWelcome = prevWelcome;
      st.boards.dispose();
    });
  },
});
