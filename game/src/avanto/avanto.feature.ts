import type { QuestOp } from "../net/protocol";
import { ease } from "../comfort/timing";
import { audio } from "../audio";
import { type AppContext, defineFeature } from "../features/context";
import { senderInRoom } from "../net/heard";
import { screenExtra } from "../player/effects";
import { reportScore } from "../scores/report";
import { TOUCH } from "../ui/device";
import { swayOn } from "../comfort/motion";
import { typesIntoField } from "../ui/typing";
import {
  AVANTO_BOARD,
  climbLine,
  FRESH_S,
  holeLabel,
  leader,
  LINE_S,
  ownStay,
  STEAM_S,
  steamy,
  WOBBLE_PACE,
  WOBBLE_S,
  wobbleRoll,
  type Records,
} from "./record";
import type { BoardReply } from "../scores/proto";
import { breathe, cueStep, darePrompt, rivalsIn, shiver, STRAY, startDare, stepDare, WINDOW, wins, type Dare } from "./dare";
import {
  AVANTO_QID,
  friendsIn,
  gone,
  hear,
  JOIN_S,
  joinable,
  matches,
  newParty,
  OPEN_EVERY,
  outlasted,
  type Party,
  SETTLE_S,
  tenths,
  wireSeed,
} from "./together";

const SHIVER_ROT = 0.022;
const SHIVER_RATE = 31;
const BLUR_MAX = 2.4;
const BLUR_FROM = 0.55;
const BLUR_STEPS = 6;
const JOLT = 0.45;

type PhoneMoments = AvantoState["phone"]["camera"]["momentsInFrame"];
type AvantoState = ReturnType<typeof createState>;

const now = (): number => performance.now() / 1000;

export default defineFeature("avanto", {
  after: ["interiors", "net", "quests", "scores", "phone", "photogoals", "conga"],
  mount(ctx) {
    const st = createState(ctx);
    const onKeyDown = (e: KeyboardEvent): void => onKey(st, e);
    window.addEventListener("keydown", onKeyDown);
    installHook(st);
    installPrompt(st);
    installFrame(st);
    installLate(st);
    const momentsBefore = installMoments(st);
    installNet(st);
    ctx.debug("avanto", {
      get dare() {
        return st.dare;
      },
      get party() {
        return st.party;
      },
    });
    ctx.onDispose(() => {
      window.removeEventListener("keydown", onKeyDown);
      st.phone.camera.momentsInFrame = momentsBefore;
      setBlur(st, 0);
      st.interiors.dareHook = null;
      st.interiors.plungeHold = false;
    });
  },
});

function createState(ctx: AppContext) {
  return {
    ctx,
    interiors: ctx.get("interiors"),
    net: ctx.get("net"),
    scores: ctx.get("scores"),
    phone: ctx.get("phone"),
    dare: null as Dare | null,
    party: null as Party | null,
    heard: null as Party | null,
    settle: null as { t: number; d: Dare; until: number } | null,
    run: Math.floor(Math.random() * 1e6),
    shownFriends: -1,
    joinLabel: "",
    openT: 0,
    retry: [] as { op: QuestOp; data: number[]; until: number }[],
    text: "",
    shownSec: -1,
    shownLeft: -1,
    shownCue: -1,
    shownBlur: 0,
    jolt: 0,
    misses: 0,
    beat: 0,
    records: null as Records | null,
    recordsAt: -1e9,
    recordsBusy: false,
    wobble: 0,
    outAt: 0,
    lateBy: 0,
    afterLine: null as { text: string; until: number } | null,
    goneAt: 0,
  };
}

function fetchRecords(st: AvantoState): void {
  if (st.recordsBusy || now() - st.recordsAt < FRESH_S || !st.net.client.isOnline) return;
  st.recordsBusy = true;
  st.recordsAt = now();
  const ch = st.scores.link.char();
  const get = (p: string) => st.scores.link.call<BoardReply>("GET", "/board", undefined, { b: AVANTO_BOARD, p, c: ch?.id ?? "" });
  Promise.all([get("d"), get("a")])
    .then(([d, a]) => {
      st.records = { today: leader(d?.rows), all: leader(a?.rows) };
    })
    .catch(() => {})
    .finally(() => {
      st.recordsBusy = false;
    });
}

function setBlur(st: AvantoState, step: number): void {
  if (step === st.shownBlur) return;
  st.shownBlur = step;
  screenExtra.blur = (step / BLUR_STEPS) * BLUR_MAX;
  screenExtra.drain = step * 0.06;
}

function shared(st: AvantoState): boolean {
  return st.net.client.isOnline && st.net.selfId > 0;
}
function send(st: AvantoState, op: QuestOp, data: number[]): boolean {
  return shared(st) && st.net.sendQuest(op, AVANTO_QID, data);
}
function sendSure(st: AvantoState, op: QuestOp, data: number[]): void {
  // behind anything still held back, so a climb-out never arrives before its join
  if ((st.retry.length > 0 || !send(st, op, data)) && shared(st)) st.retry.push({ op, data, until: now() + 5 });
}
function inRoom(st: AvantoState, id: number, room: string): boolean {
  return senderInRoom(st.net.remotes.map, id, room);
}
// a friend who left the room or the game while in the water counts as out (after anyone still in the water)
function dropGone(st: AvantoState, t: number, id: number): void {
  if (st.party && t < 0 && !inRoom(st, id, st.party.room)) gone(st.party, id, st.goneAt);
}

// losing is silent: the prompt line just goes away; only a win speaks (the sim's line)
function settleNow(st: AvantoState): void {
  if (!st.settle) return;
  const lead = outlasted(st.party, st.settle.t);
  if (lead === null && now() < st.settle.until) return;
  const { t, d } = st.settle;
  st.settle = null;
  st.party = null;
  if (lead && wins(d, t)) st.ctx.push({ type: "act", action: "avantoWin" });
}

function climbOut(st: AvantoState, d: Dare): void {
  const t = ownStay(d.t, st.lateBy);
  const relaxed = d.window > WINDOW;
  reportScore(AVANTO_BOARD, t, wins(d, d.t) ? "beat all three" : "", relaxed);
  st.afterLine = { text: climbLine(t, relaxed ? null : st.records, Math.floor(Math.random() * 4)), until: now() + LINE_S };
  // the score is uploaded a moment later, so the refetch waits for it
  st.recordsAt = now() - FRESH_S + 5;
  st.wobble = WOBBLE_S;
  st.outAt = now();
  st.interiors.puffSteam(STEAM_S);
}

function end(st: AvantoState, quiet: boolean): void {
  if (!st.dare) return;
  const d = st.dare;
  st.dare = null;
  st.interiors.plungeHold = false;
  setBlur(st, 0);
  if (st.party) sendSure(st, "done", [st.party.host, st.party.run, tenths(d.t)]);
  if (quiet) {
    st.party = null;
    return;
  }
  climbOut(st, d);
  st.settle = { t: d.t, d, until: now() + SETTLE_S };
  settleNow(st);
}

function onKey(st: AvantoState, e: KeyboardEvent): void {
  if (!st.dare || e.code !== "Space" || e.repeat || typesIntoField(e) || st.ctx.ui.overlayOpen()) return;
  const r = breathe(st.dare);
  if (r === "good") audio.play("breath", null, { variant: 1, gain: 0.9 });
  else {
    st.jolt = JOLT;
    audio.play("breath", null, { variant: 0, gain: 1, pitch: 1.35 });
  }
}

function holeLabelNow(st: AvantoState): string {
  if (st.ctx.state().interior) fetchRecords(st);
  return holeLabel(st.records);
}

function installHook(st: AvantoState): void {
  st.interiors.dareHook = {
    label: (p) =>
      p.kind !== "avanto"
        ? null
        : st.dare
          ? "Climb out of the ice hole"
          : joinable(st.heard, st.ctx.state().interior?.id, now())
            ? st.joinLabel
            : holeLabelNow(st),
    use: (p) => {
      if (p.kind !== "avanto" || !st.dare) return false;
      end(st, false);
      return true;
    },
    begin: (s) => {
      const room = s.interior?.id;
      const x = s.interior?.x ?? 0;
      const z = s.interior?.z ?? 0;
      st.settle = null;
      st.party = null;
      if (joinable(st.heard, room, now())) {
        st.party = st.heard;
        st.heard = null;
        st.lateBy = now() - st.party.at;
        st.dare = startDare(st.party.seed, x, z, st.lateBy, ease());
        sendSure(st, "join", [st.party.host, st.party.run]);
      } else {
        st.lateBy = 0;
        const seed = wireSeed(s.rng);
        st.dare = startDare(seed, x, z, 0, ease());
        if (room && shared(st)) {
          st.run = (st.run + 1) % 1e7;
          st.party = newParty(st.net.selfId, st.run, seed, room, now());
          st.openT = now();
          send(st, "open", [st.net.selfId, st.run, seed, 0]);
        }
      }
      st.interiors.plungeHold = true;
      st.shownSec = st.shownCue = -1;
      st.misses = 0;
      st.beat = st.dare.beat;
      st.jolt = 0;
    },
  };
}

function installPrompt(st: AvantoState): void {
  st.ctx.onPromptNote((s) => {
    if (st.dare || !st.afterLine || !s.interior) return null;
    if (now() < st.afterLine.until) return st.afterLine.text;
    st.afterLine = null;
    return null;
  });
  st.ctx.onPromptOverride((s) => {
    if (!st.dare || !s.interior) return null;
    const sec = Math.floor(st.dare.t);
    const n = rivalsIn(st.dare);
    const cue = cueStep(st.dare);
    const pals = friendsIn(st.party);
    if (sec !== st.shownSec || n !== st.shownLeft || cue !== st.shownCue || pals !== st.shownFriends) {
      st.shownSec = sec;
      st.shownLeft = n;
      st.shownCue = cue;
      st.shownFriends = pals;
      st.text = darePrompt(st.dare, cue, TOUCH, pals);
    }
    return st.text;
  });
}

function installFrame(st: AvantoState): void {
  const dropEach = (t: number, id: number): void => dropGone(st, t, id);
  st.ctx.onFrame("player", (f) => {
    // offline the friends list empties, which says nothing about who is in the water
    if (st.party && shared(st)) {
      st.goneAt = st.dare ? st.dare.t : (st.settle?.t ?? 0) + 0.1;
      st.party.friends.forEach(dropEach);
    }
    if (st.retry.length > 0 && (send(st, st.retry[0].op, st.retry[0].data) || now() > st.retry[0].until)) st.retry.shift();
    // the host repeats the open while it can be joined, for a friend who walked in after it or missed it
    if (st.dare && st.party && st.party.host === st.net.selfId && now() - st.party.at <= JOIN_S - 1 && now() - st.openT >= OPEN_EVERY) {
      st.openT = now();
      send(st, "open", [st.party.host, st.party.run, st.party.seed, tenths(now() - st.party.at)]);
    }
    if (st.settle) settleNow(st);
    if (st.wobble > 0) st.wobble = f.paused ? st.wobble : st.wobble - f.dt;
    if (!st.dare) return;
    const s = f.state;
    if (!s.interior || s.player.mode !== "inside") return end(st, true);
    if (f.paused) return;
    const out = stepDare(st.dare, f.dt);
    if (st.dare.misses !== st.misses) {
      st.misses = st.dare.misses;
      st.jolt = JOLT;
    }
    if (st.dare.beat !== st.beat) {
      st.beat = st.dare.beat;
      audio.play("breath", null, { variant: 0, gain: 0.55 });
    }
    if (out || Math.hypot(s.interior.x - st.dare.x, s.interior.z - st.dare.z) > STRAY) end(st, false);
  });
}

function installLate(st: AvantoState): void {
  // after the camera is placed for the frame, so the rig overwrites the shiver again next frame
  st.ctx.onFrame("late", (f) => {
    if (!st.dare) {
      if (st.wobble > 0 && swayOn()) st.ctx.camera.rotation.z += wobbleRoll(st.wobble, f.clock);
      return;
    }
    if (st.jolt > 0) st.jolt -= f.dt;
    const k = Math.min(1, shiver(st.dare) + (st.jolt > 0 ? (st.jolt / JOLT) * 0.5 : 0));
    setBlur(st, Math.round(Math.max(0, (k - BLUR_FROM) / (1 - BLUR_FROM)) * BLUR_STEPS));
    if (!swayOn() || k <= 0) return;
    const t = f.clock * SHIVER_RATE;
    const a = k * SHIVER_ROT;
    st.ctx.camera.rotation.z += Math.sin(t) * a;
    st.ctx.camera.rotation.x += Math.sin(t * 1.37 + 1.1) * a * 0.6;
  });
  // wet legs: slower on the way out, unless a conga already sets the pace
  st.ctx.onTick(
    "steer",
    (t) => {
      if (st.wobble > 0 && t.state.interior && t.input.speedMul === undefined) t.input.speedMul = WOBBLE_PACE;
    },
    { after: ["conga"] },
  );
}

function installMoments(st: AvantoState): PhoneMoments {
  // a snap just after climbing out catches the steam cloud
  const momentsBefore = st.phone.camera.momentsInFrame;
  st.phone.camera.momentsInFrame = () => {
    const m = momentsBefore?.() ?? [];
    return steamy(st.outAt, now()) && st.ctx.state().interior ? [...m, "steam"] : m;
  };
  return momentsBefore;
}

function installNet(st: AvantoState): void {
  st.net.listenQuest(AVANTO_QID, (id, nick, op, data) => {
    if (id === st.net.selfId) return;
    if (matches(st.party, data)) {
      if (inRoom(st, id, st.party.room)) hear(st.party, st.net.selfId, id, op, data, now());
      if (st.settle) settleNow(st);
      return;
    }
    const room = st.ctx.state().interior?.id;
    if (!room || !inRoom(st, id, room)) return;
    if (op === "open" && data[0] === id && typeof data[2] === "number") {
      if (matches(st.heard, data)) return;
      const age = typeof data[3] === "number" ? Math.max(0, Math.min(JOIN_S, data[3] / 10)) : 0;
      st.heard = newParty(id, data[1] as number, data[2], room, now() - age);
      st.heard.friends.set(id, -1);
      const who = nick || st.net.remotes.map.get(id)?.nick || "A friend";
      st.joinLabel = `Join ${who} in the ice hole: last one in wins`;
      st.interiors.chatBubble(id, who, "Into the ice hole! Who's in?", false);
    } else if (matches(st.heard, data)) hear(st.heard, st.net.selfId, id, op, data, now());
  });
}
