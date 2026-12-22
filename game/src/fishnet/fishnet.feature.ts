import type * as THREE from "three";
import type { IceFishing } from "../../../places/levi/content/minigames/iceFishing";
import { audio } from "../audio";
import { hasAnyKey } from "../cabins/catalogue";
import { cabinOfRoom, inOwnRoom } from "../cabins/guests";
import { SHELF_AT } from "../cabins/layout";
import { dayOf, fmtLeft, msToReset } from "../daily/clock";
import { type EvMarker, eventMarkers } from "../events/markers";
import { type AppContext, defineFeature } from "../features/context";
import { addTodayLine } from "../menu/todayLines";
import { FISHNET_QID } from "../net/protocol";
import { idlePose } from "../npc/anim";
import { PRIORITY, registerAction } from "../player/actions";
import { emoteToBits } from "../player/emotes";
import { fishName } from "../sim/minigames";
import type { SimState } from "../sim/types";
import { findDef, FINDS, NETTED, PHONE_CALLS, type FindId } from "./finds";
import { findModel, freeModel, type NetSite, netSite } from "./models";
import { NET_LENGTH_M, type NetPlace, netPlace } from "./place";
import { NET_EMOTE, netPose, PULL_RATE } from "./pose";
import { cleanFishnet, findsOf, holdsCatch, netLine, netPhase, type NetPhase } from "./rules";
import { heardLift, liftMessage } from "./wire";

const REACH_M = 2.1;
const HOLE_REACH_M = 0.4;
const DAY_CHECK_S = 1;
const PULL_S = 1.3;
const SET_S = 2.4;
const LINE_S = 5;
const LINE_LEAVE_M = 2.5;
const LOOK_S = 6;
/** While the net is coming up the line gives way to "Keep pulling" again. */
const MORE_FISH_S = 1.8;
const MORE_FIND_S = 3.5;
const SHOW_M = 160;
const FIND_SHOWN_S = 9;
const FIND_SIDE_M = 0.95;
const FIND_BACK_M = 0.45;
const FRIEND_FIND_BACK_M = 1.05;
const BUBBLE_UP_M = 0.15;
const SET_RATE = 3.4;
const CLEAR_M = 1.5;

interface ShownFind {
  model: THREE.Group;
  t: number;
}

interface FishnetFeature {
  ctx: AppContext;
  ice: IceFishing;
  place: NetPlace;
  site: NetSite;
  today: number;
  dayT: number;
  busyT: number;
  setting: boolean;
  line: string;
  lineT: number;
  saidAt: { x: number; z: number; room: string };
  pulls: number;
  set: number | null;
  hasRing: boolean;
  state: SimState | null;
  found: ShownFind | null;
  friendFound: ShownFind | null;
  shelfAt: number;
}

const now = (ctx: AppContext): number => ctx.maybe("daily")?.now() ?? Date.now();
const phaseOf = (st: FishnetFeature, s: SimState): NetPhase => netPhase(s.fishnet, st.today);

function say(st: FishnetFeature, text: string, seconds = LINE_S): void {
  st.line = text;
  st.lineT = seconds;
  const s = st.ctx.state();
  const me = s.interior ?? s.player;
  st.saidAt = { x: me.x, z: me.z, room: s.interior?.id ?? "" };
}

function leftTheSpot(st: FishnetFeature, s: SimState): boolean {
  const { x, z, room } = st.saidAt;
  const me = s.interior ?? s.player;
  return (s.interior?.id ?? "") !== room || Math.hypot(me.x - x, me.z - z) > LINE_LEAVE_M;
}

const LABEL: Record<NetPhase, string> = {
  none: "Set a net under the ice",
  waiting: "Check the net",
  ready: "Pull up the net",
  lifting: "Keep pulling",
};

function atNet(st: FishnetFeature, s: SimState): boolean {
  const p = s.player;
  return p.mode === "walk" && p.grounded && !s.ice?.swim && Math.hypot(p.x - st.place.near.x, p.z - st.place.near.z) < REACH_M;
}

function useNet(st: FishnetFeature, s: SimState): void {
  if (st.busyT > 0) return;
  const { near } = st.place;
  st.today = dayOf(now(st.ctx));
  switch (phaseOf(st, s)) {
    case "waiting":
      return say(st, `Nets fish at night, and nobody hurries them. Ready in ${fmtLeft(msToReset(now(st.ctx)))}.`);
    case "none":
      st.ctx.push({ type: "fishnet", cmd: { a: "set", today: st.today } });
      st.setting = true;
      st.busyT = SET_S;
      audio.play("splash", { x: near.x, y: st.place.y, z: near.z }, { gain: 0.35 });
      return say(st, "The net slides in under the ice. Come back tomorrow: it waits for you, however long you take.", LINE_S + SET_S);
    default:
      st.ctx.push({ type: "fishnet", cmd: { a: "pull", today: st.today } });
      st.setting = false;
      st.busyT = PULL_S;
      audio.play("scrape", { x: near.x, y: st.place.y, z: near.z }, { gain: 0.4 });
  }
}

function showFind(st: FishnetFeature, id: FindId, back: number, before: ShownFind | null): ShownFind {
  if (before) freeModel(before.model);
  const model = findModel(id);
  const { near, yaw, y } = st.place;
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  model.position.set(near.x + fz * FIND_SIDE_M - fx * back, y + 0.05, near.z - fx * FIND_SIDE_M - fz * back);
  model.rotation.y = yaw;
  st.ctx.scene.add(model);
  return { model, t: FIND_SHOWN_S };
}

function agedFind(found: ShownFind | null, dt: number): ShownFind | null {
  if (!found) return null;
  found.t -= dt;
  if (found.t > 0) return found;
  freeModel(found.model);
  return null;
}

function whereItGoes(s: SimState): string {
  return hasAnyKey(s) ? "It goes on the shelf in your cabin." : "It will be on the shelf once you have a cabin.";
}

function pulled(st: FishnetFeature, s: SimState): void {
  const n = s.fishnet;
  if (!n?.last) return;
  const { near, y, yaw } = st.place;
  const end = n.left ? "" : " That was the last of it.";
  const { op, qid, data } = liftMessage(n.last, near);
  st.ctx.get("net").sendQuest(op, qid, data);
  audio.play("splash", { x: near.x, y, z: near.z }, { gain: 0.25 });
  if ("fish" in n.last) {
    st.ice.flop(n.last.fish.sp, n.last.fish.kg, { x: near.x, y, z: near.z }, yaw + (n.pulls % 3) * 0.7);
    say(st, `${fishName(n.last.fish)}.${end}`, n.left ? MORE_FISH_S : LINE_S);
    return;
  }
  st.found = showFind(st, n.last.find, FIND_BACK_M, st.found);
  audio.play("cheer", null, { bus: "ui", gain: 0.25 });
  say(st, `That is not a fish. It is ${findDef(n.last.find).name}. ${whereItGoes(s)}${end}`, n.left ? MORE_FIND_S : LOOK_S);
}

function friendPulled(st: FishnetFeature, id: number, op: string, data: readonly unknown[]): void {
  const { near, y, yaw } = st.place;
  const net = st.ctx.get("net");
  const s = st.ctx.state();
  const friend = net.remotes.map.get(id);
  if (id === net.selfId || s.interior || !friend?.cur || friend.cur.interior) return;
  const item = heardLift(op, data, near, s.player);
  if (!item) return;
  audio.play("splash", { x: near.x, y, z: near.z }, { gain: 0.25 });
  if ("fish" in item) st.ice.flop(item.fish.sp, item.fish.kg, { x: near.x, y, z: near.z }, yaw + (id % 3) * 0.7);
  else st.friendFound = showFind(st, item.find, FRIEND_FIND_BACK_M, st.friendFound);
  const words = "fish" in item ? `${fishName(item.fish)}.` : `That is not a fish. It is ${findDef(item.find).name}.`;
  if (!friend.visible) return;
  const pos = friend.head.clone();
  const follow = () => (friend.visible ? pos.copy(friend.head).setY(friend.head.y + BUBBLE_UP_M) : null);
  st.ctx.npcs.bubbles.say(words, pos.setY(pos.y + BUBBLE_UP_M), { who: friend.nick, seconds: MORE_FIND_S, speaker: id, follow });
}

function lookAtShelf(st: FishnetFeature, s: SimState): void {
  const finds = FINDS.filter((f) => findsOf(s).includes(f.id));
  if (!finds.length) return;
  st.shelfAt = (st.shelfAt + 1) % finds.length;
  const f = finds[st.shelfAt];
  const it = s.interior;
  if (f.id !== "phone") return say(st, f.line, LOOK_S);
  audio.play("beep", it ? { x: it.x, y: 1.4, z: it.z } : null, { gain: 0.6 });
  say(st, `The phone rings. ${PHONE_CALLS[Math.floor(Math.random() * PHONE_CALLS.length)]}`, LOOK_S + 1);
}

function shelfLabel(s: SimState): string | null {
  const it = s.interior;
  const have = findsOf(s).length;
  if (!it || !have || !cabinOfRoom(it.id) || !inOwnRoom(s, it.id)) return null;
  if (Math.hypot(it.x - SHELF_AT.x, it.z - SHELF_AT.z) > SHELF_AT.r) return null;
  return `Look at the finds (${have} of ${NETTED.length})`;
}

function registerActions(st: FishnetFeature): void {
  const { ctx, ice, place } = st;
  const hole = { ...place.near, r: HOLE_REACH_M };
  ctx.onDispose(
    registerAction({
      id: "fishnet:hole",
      priority: PRIORITY.talk + 5,
      blocks: true,
      label: (s) => (atNet(st, s) && !ice.active ? LABEL[phaseOf(st, s)] : null),
      at: () => hole,
      run: (s) => useNet(st, s),
    }),
  );
  ctx.onDispose(
    registerAction({
      id: "fishnet:ring",
      priority: PRIORITY.talk + 4,
      focus: "static",
      blocks: true,
      label: (s) => (findsOf(s).includes("ring") && !ice.active && s.player.mode === "walk" && ice.atHut(s) ? "Give Pekka his ring back" : null),
      run: (_s, cmds) => {
        cmds.push({ type: "fishnet", cmd: { a: "returnRing" } });
        ice.pekkaSay("Fifty years I said it was at the jeweller's.");
        audio.play("cheer", null, { bus: "ui", gain: 0.3 });
        say(st, "Pekka looks at the ice for a long time. Then he gives you the wedding photo off his wall, for your shelf.", LOOK_S + 2);
      },
    }),
  );
  ctx.onDispose(
    registerAction({
      id: "fishnet:shelf",
      priority: PRIORITY.interior + 4,
      where: "indoors",
      label: shelfLabel,
      run: (s) => lookAtShelf(st, s),
    }),
  );
}

function installPose(st: FishnetFeature): void {
  const { avatar } = st.ctx;
  const prev = avatar.emote;
  avatar.emote = (t, mode, time) => {
    if (st.busyT <= 0 || mode !== "walk") return prev ? prev(t, mode, time) : null;
    idlePose(t, time, 5, 0);
    return netPose(t, time, st.setting ? SET_RATE : PULL_RATE);
  };
  const net = st.ctx.get("net");
  const prevBits = net.emoteBits;
  net.emoteBits = () => (st.busyT > 0 ? emoteToBits(NET_EMOTE) : (prevBits?.() ?? 0));
}

function noteSaved(st: FishnetFeature, s: SimState): void {
  st.pulls = s.fishnet?.pulls ?? 0;
  st.set = s.fishnet?.set ?? null;
  st.hasRing = findsOf(s).includes("ring");
}

function work(st: FishnetFeature, dt: number, s: SimState): void {
  if (st.busyT > 0) st.busyT = atNet(st, s) ? st.busyT - dt : 0;
}

function update(st: FishnetFeature, dt: number, s: SimState, eye: THREE.Vector3): void {
  if (s !== st.state) {
    st.state = s;
    cleanFishnet(s);
    noteSaved(st, s);
    st.dayT = st.busyT = st.lineT = 0;
    st.shelfAt = -1;
  }
  st.dayT -= dt;
  if (st.dayT <= 0) {
    st.dayT = DAY_CHECK_S;
    st.today = dayOf(now(st.ctx));
  }
  if (st.lineT > 0) st.lineT = leftTheSpot(st, s) ? 0 : st.lineT - dt;
  const n = s.fishnet;
  if (n && (n.pulls !== st.pulls || n.set !== st.set || n.finds.includes("ring") !== st.hasRing)) {
    if (n.pulls !== st.pulls) pulled(st, s);
    noteSaved(st, s);
    st.ctx.get("profiles").save(s);
  }
  st.found = agedFind(st.found, dt);
  st.friendFound = agedFind(st.friendFound, dt);
  const { near } = st.place;
  st.site.group.visible = !s.interior && Math.hypot(near.x - eye.x, near.z - eye.z) < SHOW_M;
  const phase = phaseOf(st, s);
  st.site.down.visible = phase !== "none";
  st.site.crate.visible = phase === "none";
}

function mountNet(ctx: AppContext, ice: IceFishing): FishnetFeature | null {
  const place = ice.hut && netPlace(ctx.world.features, ice.hut, ice.seats);
  if (!place) return null;
  const st: FishnetFeature = {
    ctx,
    ice,
    place,
    site: netSite(place),
    today: dayOf(now(ctx)),
    dayT: 0,
    busyT: 0,
    setting: false,
    line: "",
    lineT: 0,
    saidAt: { x: 0, z: 0, room: "" },
    pulls: 0,
    set: null,
    hasRing: false,
    state: null,
    found: null,
    friendFound: null,
    shelfAt: -1,
  };
  ctx.scene.add(st.site.group);
  ice.keepClear.push(place.near, place.far);
  ctx.world.clearGround((place.near.x + place.far.x) / 2, (place.near.z + place.far.z) / 2, NET_LENGTH_M / 2 + CLEAR_M);
  registerActions(st);
  installPose(st);
  ctx.onDispose(() => {
    freeModel(st.site.group);
    if (st.found) freeModel(st.found.model);
    if (st.friendFound) freeModel(st.friendFound.model);
  });
  return st;
}

export default defineFeature("fishnet", {
  after: ["minigames", "profiles", "cabins", "interiors", "events", "net"],
  mount(ctx) {
    let st: FishnetFeature | null = null;
    ctx.get("minigames").whenLoaded((_molkky, ice) => {
      st = mountNet(ctx, ice);
      if (st) Object.assign(marker, { x: st.place.near.x, z: st.place.near.z });
    });
    const marker: EvMarker = { x: 0, z: 0, icon: "🐟", label: "Your net is ready", active: true, kind: "quest" };
    ctx.debug("fishnet", { net: () => st });
    ctx.onDispose(ctx.get("net").listenQuest(FISHNET_QID, (id, _nick, op, data) => st && friendPulled(st, id, op, data)));
    ctx.onDispose(addTodayLine({ id: "fishnet", order: 5, text: () => netLine(ctx.get("profiles").activeSave(), dayOf(now(ctx))) }));
    ctx.onPromptOverride(() => (st && st.lineT > 0 ? st.line : null));
    ctx.onFrame("afterNpcs", (f) => {
      if (!st) return;
      // friends go on seeing this player while the map is open, so the work ends in real time
      work(st, f.dt, f.state);
      update(st, f.paused ? 0 : f.dt, f.state, ctx.camera.position);
      if (holdsCatch(phaseOf(st, f.state))) eventMarkers.push(marker);
    });
  },
});
