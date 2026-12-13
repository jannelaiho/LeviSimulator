/**
 * The avanto dare at the public sauna (rules in dare.ts): E at the ice hole starts it, the breath cue and the cold
 * clock show on the prompt line, Space breathes out, E climbs out. The cold shows as a shiver of the camera and, near
 * the end, a blur added through the screen effects so it stacks with a drunk blur. Outlasting the three sauna-goers
 * sends the "avantoWin" act. Needs the interiors, which hold the plunge pose in the water while the dare runs.
 *
 * Players in the same sauna take one dare together (messages in together.ts): going in within a few seconds of a
 * friend joins their dare, on their clock and against the same sauna-goers, and the last one in wins. Wraps
 * net.onQuest, so it comes after the quests.
 *
 * The stay is a Kunniataulu board (record.ts): the ice hole's prompt shows today's and the all-time record, and
 * climbing out steams up the sauna, wobbles the legs and counts as a steam-cloud moment for a Frostagram snap.
 */
import { audio } from "../audio";
import { defineFeature } from "../features/context";
import { MINIGAME_SHARE_ENABLED } from "../flags";
import { screenExtra } from "../player/effects";
import { reportScore } from "../scores/report";
import { TOUCH } from "../ui/device";
import { prefs } from "../ui/prefs";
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
import { breathe, cueStep, darePrompt, rivalsIn, shiver, STRAY, startDare, stepDare, wins, type Dare } from "./dare";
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

/** camera shiver at full cold (radians of roll / pitch) and its speed (Hz-ish) */
const SHIVER_ROT = 0.022;
const SHIVER_RATE = 31;
/** blur at full cold (CSS px); the screen stays sharp until the shiver is past BLUR_FROM */
const BLUR_MAX = 2.4;
const BLUR_FROM = 0.55;
const BLUR_STEPS = 6;
/** a panicked gasp or a missed breath jolts the shiver for this long (seconds) */
const JOLT = 0.45;

export default defineFeature("avanto", {
  after: ["interiors", "net", "quests", "scores", "phone", "photogoals", "conga"],
  mount(ctx) {
    const interiors = ctx.get("interiors");
    const net = ctx.get("net");
    const scores = ctx.get("scores");
    const phone = ctx.get("phone");
    let dare: Dare | null = null;
    /** the dare shared with friends: the one this player is in, or kept after climbing out until the others are */
    let party: Party | null = null;
    /** a friend's dare heard in this room, joinable for a few seconds */
    let heard: Party | null = null;
    /** out of the water with friends still in: the stay to compare and the dare it was in */
    let settle: { t: number; d: Dare; until: number } | null = null;
    let run = Math.floor(Math.random() * 1e6);
    let shownFriends = -1;
    let joinLabel = "";
    /** when the host last sent its open, to resend it while the dare can be joined */
    let openT = 0;
    /** joins and climb-outs the quest rate limit held back, retried for a few seconds (friends wait on them) */
    const retry: { op: string; data: number[]; until: number }[] = [];
    let text = "";
    let shownSec = -1;
    let shownLeft = -1;
    let shownCue = -1;
    let shownBlur = 0;
    let jolt = 0;
    let misses = 0;
    let beat = 0;
    /** the records at the ice hole (today, all time), fetched once the label is wanted and kept for FRESH_S */
    let records: Records | null = null;
    let recordsAt = -1e9;
    let recordsBusy = false;
    /** after a climb-out: the legs wobble for `wobble` seconds, and `outAt` is when, for the steam-cloud snap */
    let wobble = 0;
    let outAt = 0;
    /** seconds of the host's clock that passed before this player went in (a joiner), which are not their stay */
    let lateBy = 0;
    let afterLine: { text: string; until: number } | null = null;

    const fetchRecords = (): void => {
      if (recordsBusy || now() - recordsAt < FRESH_S || !net.client.isOnline) return;
      recordsBusy = true;
      recordsAt = now();
      const ch = scores.link.char();
      const get = (p: string) => scores.link.call<BoardReply>("GET", "/board", undefined, { b: AVANTO_BOARD, p, c: ch?.id ?? "" });
      Promise.all([get("d"), get("a")])
        .then(([d, a]) => {
          records = { today: leader(d?.rows), all: leader(a?.rows) };
        })
        .catch(() => {})
        .finally(() => {
          recordsBusy = false;
        });
    };

    const setBlur = (step: number): void => {
      if (step === shownBlur) return;
      shownBlur = step;
      screenExtra.blur = (step / BLUR_STEPS) * BLUR_MAX;
      screenExtra.drain = step * 0.06;
    };

    const shared = (): boolean => MINIGAME_SHARE_ENABLED && net.client.isOnline && net.selfId > 0;
    const now = (): number => performance.now() / 1000;
    const send = (op: string, data: number[]): boolean => shared() && net.sendQuest(op, AVANTO_QID, data);
    const sendSure = (op: string, data: number[]): void => {
      // behind anything still held back, so a climb-out never arrives before its join
      if ((retry.length > 0 || !send(op, data)) && shared()) retry.push({ op, data, until: now() + 5 });
    };
    const inRoom = (id: number, room: string): boolean => net.remotes.map.get(id)?.cur?.interior === room;
    // a friend who left the room or the game while in the water counts as out (after anyone still in the water)
    let goneAt = 0;
    const dropGone = (t: number, id: number): void => {
      if (party && t < 0 && !inRoom(id, party.room)) gone(party, id, goneAt);
    };

    // losing is silent: the prompt line just goes away; only a win speaks (the sim's line)
    const settleNow = (): void => {
      if (!settle) return;
      const beat = outlasted(party, settle.t);
      if (beat === null && now() < settle.until) return;
      const { t, d } = settle;
      settle = null;
      party = null;
      if (beat && wins(d, t)) ctx.push({ type: "act", action: "avantoWin" });
    };

    // out of the ice hole: the stay goes on the board, the sauna steams, the legs wobble, the prompt line says how it went
    const climbOut = (d: Dare): void => {
      const t = ownStay(d.t, lateBy);
      reportScore(AVANTO_BOARD, t, wins(d, d.t) ? "beat all three" : "");
      afterLine = { text: climbLine(t, records, Math.floor(Math.random() * 4)), until: now() + LINE_S };
      // the score is uploaded a moment later, so the refetch waits for it
      recordsAt = now() - FRESH_S + 5;
      wobble = WOBBLE_S;
      outAt = now();
      interiors.puffSteam(STEAM_S);
    };

    const end = (quiet: boolean): void => {
      if (!dare) return;
      const d = dare;
      dare = null;
      interiors.plungeHold = false;
      setBlur(0);
      if (party) sendSure("done", [party.host, party.run, tenths(d.t)]);
      if (quiet) {
        party = null;
        return;
      }
      climbOut(d);
      settle = { t: d.t, d, until: now() + SETTLE_S };
      settleNow();
    };

    const onKey = (e: KeyboardEvent): void => {
      if (!dare || e.code !== "Space" || e.repeat || typesIntoField(e) || ctx.ui.overlayOpen()) return;
      const r = breathe(dare);
      if (r === "good") audio.play("breath", null, { variant: 1, gain: 0.9 });
      else {
        jolt = JOLT;
        audio.play("breath", null, { variant: 0, gain: 1, pitch: 1.35 });
      }
    };
    window.addEventListener("keydown", onKey);

    const holeLabelNow = (): string => {
      if (ctx.state().interior) fetchRecords();
      return holeLabel(records);
    };

    interiors.dareHook = {
      label: (p) =>
        p.kind !== "avanto" ? null : dare ? "Climb out of the ice hole" : joinable(heard, ctx.state().interior?.id, now()) ? joinLabel : holeLabelNow(),
      use: (p) => {
        if (p.kind !== "avanto" || !dare) return false;
        end(false);
        return true;
      },
      begin: (s) => {
        const room = s.interior?.id;
        const x = s.interior?.x ?? 0;
        const z = s.interior?.z ?? 0;
        // a new dare forgets the last one, even one still waiting for friends to climb out
        settle = null;
        party = null;
        if (joinable(heard, room, now())) {
          party = heard;
          heard = null;
          lateBy = now() - party.at;
          dare = startDare(party.seed, x, z, lateBy);
          sendSure("join", [party.host, party.run]);
        } else {
          lateBy = 0;
          const seed = wireSeed(s.rng);
          dare = startDare(seed, x, z);
          if (room && shared()) {
            run = (run + 1) % 1e7;
            party = newParty(net.selfId, run, seed, room, now());
            openT = now();
            send("open", [net.selfId, run, seed, 0]);
          }
        }
        interiors.plungeHold = true;
        shownSec = shownCue = -1;
        misses = 0;
        beat = dare.beat;
        jolt = 0;
      },
    };
    ctx.onPromptOverride((s) => {
      if (!dare && afterLine && s.interior) {
        if (now() < afterLine.until) return afterLine.text;
        afterLine = null;
        return null;
      }
      if (!dare || !s.interior) return null;
      const sec = Math.floor(dare.t);
      const n = rivalsIn(dare);
      const cue = cueStep(dare);
      const pals = friendsIn(party);
      if (sec !== shownSec || n !== shownLeft || cue !== shownCue || pals !== shownFriends) {
        shownSec = sec;
        shownLeft = n;
        shownCue = cue;
        shownFriends = pals;
        text = darePrompt(dare, cue, TOUCH, pals);
      }
      return text;
    });
    ctx.onFrame("player", (f) => {
      // offline the friends list empties, which says nothing about who is in the water
      if (party && shared()) {
        goneAt = dare ? dare.t : (settle?.t ?? 0) + 0.1;
        party.friends.forEach(dropGone);
      }
      if (retry.length > 0 && (send(retry[0].op, retry[0].data) || now() > retry[0].until)) retry.shift();
      // the host repeats the open while it can be joined, for a friend who walked in after it or missed it
      if (dare && party && party.host === net.selfId && now() - party.at <= JOIN_S - 1 && now() - openT >= OPEN_EVERY) {
        openT = now();
        send("open", [party.host, party.run, party.seed, tenths(now() - party.at)]);
      }
      if (settle) settleNow();
      if (wobble > 0) wobble = f.paused ? wobble : wobble - f.dt;
      if (!dare) return;
      const s = f.state;
      if (!s.interior || s.player.mode !== "inside") return end(true);
      if (f.paused) return;
      const out = stepDare(dare, f.dt);
      if (dare.misses !== misses) {
        misses = dare.misses;
        jolt = JOLT;
      }
      // a new breath cycle starts: the breath in is the cue to get ready
      if (dare.beat !== beat) {
        beat = dare.beat;
        audio.play("breath", null, { variant: 0, gain: 0.55 });
      }
      if (out || Math.hypot(s.interior.x - dare.x, s.interior.z - dare.z) > STRAY) end(false);
    });
    // after the camera is placed for the frame, so the rig overwrites the shiver again next frame
    ctx.onFrame("late", (f) => {
      if (!dare) {
        if (wobble > 0 && prefs.shake) ctx.camera.rotation.z += wobbleRoll(wobble, f.clock);
        return;
      }
      if (jolt > 0) jolt -= f.dt;
      const k = Math.min(1, shiver(dare) + (jolt > 0 ? (jolt / JOLT) * 0.5 : 0));
      setBlur(Math.round(Math.max(0, (k - BLUR_FROM) / (1 - BLUR_FROM)) * BLUR_STEPS));
      if (!prefs.shake || k <= 0) return;
      const t = f.clock * SHIVER_RATE;
      const a = k * SHIVER_ROT;
      ctx.camera.rotation.z += Math.sin(t) * a;
      ctx.camera.rotation.x += Math.sin(t * 1.37 + 1.1) * a * 0.6;
    });
    // wet legs: slower on the way out, unless a conga already sets the pace
    ctx.onTick(
      "steer",
      (t) => {
        if (wobble > 0 && t.state.interior && t.input.speedMul === undefined) t.input.speedMul = WOBBLE_PACE;
      },
      { after: ["conga"] },
    );
    // a snap just after climbing out catches the steam cloud
    const momentsBefore = phone.momentsInFrame;
    phone.momentsInFrame = () => {
      const m = momentsBefore?.() ?? [];
      return steamy(outAt, now()) && ctx.state().interior ? [...m, "steam"] : m;
    };
    if (MINIGAME_SHARE_ENABLED) {
      const prev = net.onQuest;
      net.onQuest = (id, nick, op, qid, data) => {
        if (qid !== AVANTO_QID) return prev?.(id, nick, op, qid, data);
        if (id === net.selfId) return;
        if (matches(party, data)) {
          if (inRoom(id, party.room)) hear(party, net.selfId, id, op, data);
          if (settle) settleNow();
          return;
        }
        const room = ctx.state().interior?.id;
        if (!room || !inRoom(id, room)) return;
        if (op === "open" && data[0] === id && typeof data[2] === "number") {
          if (matches(heard, data)) return;
          const age = typeof data[3] === "number" ? Math.max(0, Math.min(JOIN_S, data[3] / 10)) : 0;
          heard = newParty(id, data[1] as number, data[2], room, now() - age);
          heard.friends.set(id, -1);
          const who = nick || net.remotes.map.get(id)?.nick || "A friend";
          joinLabel = `Join ${who} in the ice hole: last one in wins`;
          interiors.chatBubble(id, who, "Into the ice hole! Who's in?", false);
        } else if (matches(heard, data)) hear(heard, net.selfId, id, op, data);
      };
    }
    ctx.debug("avanto", {
      get dare() {
        return dare;
      },
      get party() {
        return party;
      },
    });
    ctx.onDispose(() => {
      window.removeEventListener("keydown", onKey);
      phone.momentsInFrame = momentsBefore;
      setBlur(0);
      interiors.dareHook = null;
      interiors.plungeHold = false;
    });
  },
});
