import { lakeAt } from "../sim/iceField";
import { senderElsewhere } from "../net/heard";
import { Witness } from "../net/witness";
import { defineFeature } from "../features/context";
import type { SimState } from "../sim/types";
import { audio } from "../audio";
import { Repeat } from "../audio/repeat";
import { noteOn } from "../events/done";
import { notify } from "../ui/notif";
import { ALERT_MIN, Claims, GIANT_ODDS, giantKg, REMIND_S, ROOM_WON_KEY, SAVE_AGAIN_S, SETTLE_S, windowAt, WON_KEY, type Window } from "./rules";

declare module "../features/context" {
  interface Handles {
    pikefrenzy: PikeFrenzy;
  }
}

export const PIKE_QID = "pike";
/** second field of a "done": the prize is paid. A third field of 1 says to somebody else than the sender, who may have left */
const PAID = 1;
/** the pike is won but the prize is not in the save yet: it beats claims on hold, and nobody vouches for it later */
const UNPAID = 2;
/** a clock that jumps this long (game minutes) in one frame has skipped time that the room lives through */
const SKIP_MIN = 30;
/** witnesses answer after a random wait up to this, so the first one spares the rest; well inside HOLD_S */
const VOUCH_WAIT_S = 0.5;
/** how far off the ice another player may be seen while they fish on it */
const SHORE_M = 12;
/** game minutes into the frenzy up to which I count as having seen it begin */
const SAW_START_MIN = 2;
const CAPTIONS = ["Giant pike. Do not ask for the weight, it will only get bigger.", "I was there when the pike came up. Ask the pike."];

const CROWD = ["scrape", "laugh", "splash", "scrape", "kippis"] as const;

const storedWin = (): string => {
  try {
    return localStorage.getItem(WON_KEY) ?? "";
  } catch {
    return "";
  }
};
const storeWin = (win: string): void => {
  try {
    localStorage.setItem(WON_KEY, win);
  } catch {}
};

class PikeFrenzy {
  forced: Window | null = null;
  readonly claims = new Claims();
  win: Window | null = null;
  force(time: number): void {
    this.forced = { day: Math.floor(time / 1440) + 1, start: time, end: time + 45 };
  }
}

export default defineFeature("pikefrenzy", {
  after: ["events", "minigames", "net", "phone", "profiles", "quests", "worldClock"],
  mount(ctx) {
    const net = ctx.get("net");
    const events = ctx.get("events");
    const phone = ctx.get("phone");
    const profiles = ctx.get("profiles");
    const worldClock = ctx.get("worldClock");
    const pf = new PikeFrenzy();
    const target = { x: 0, z: 0, label: "Giant pike frenzy", icon: "🐟" };
    let ice: import("../../../places/levi/content/minigames/iceFishing").IceFishing | null = null;
    let alerted = 0;
    let gone = false;
    let nowT = 0;
    let landed = 0;
    let landedKg = 0;
    let unsent = false;
    let remindAt = 0;
    let restored: Window | null = null;
    let room = "";
    let claimKey = "";
    let wonKey = storedWin();
    // won, but the prize is not in the save yet: until it is, closing the page must leave the pike to be won again,
    // so neither this browser nor the room is told that it is paid
    let owed = "";
    let owedDay = 0;
    let saveAt = 0;
    let refusedIn: SimState | null = null;
    // the frenzy whose claims are still answered: the running one, and for SETTLE_S the one that has just ended
    let settling: Window | null = null;
    let settleEnd = 0;
    let dayShift = 0;
    let lastTime = -1;
    let skipped = 0;
    let paidDay = 0;
    let vouchAt = Infinity;
    let sawAll = false;
    const witness = new Witness(1);
    // the giant bites at any hole on any lake
    const byIce = (x: number, z: number): boolean => {
      const { features } = ctx.world;
      if (lakeAt(features, x, z)) return true;
      for (let i = 0; i < 8; i++) if (lakeAt(features, x + Math.cos((i * Math.PI) / 4) * SHORE_M, z + Math.sin((i * Math.PI) / 4) * SHORE_M)) return true;
      return false;
    };
    const watchIce = (now: number): void => {
      if (!witness.due(now)) return;
      for (const [id, { cur }] of net.remotes.map)
        if (cur) witness.sample(id, now, cur.x, cur.z, cur.interior || byIce(cur.x, cur.z) ? cur.x : Infinity, cur.z);
    };
    const missedSome = (): void => {
      sawAll = false;
      witness.missedSome();
    };
    const welcomeBefore = net.onWelcome;
    net.onWelcome = (name, resumed) => {
      welcomeBefore?.(name, resumed);
      missedSome();
    };
    const self = (): number => (net.client.isOnline ? net.selfId : 0);
    const winKey = (day: number): string => `${net.client.room}:${day}`;
    const bustle = new Repeat(5, 11);
    const atCamp = (name: string, gain: number, delay = 0): void => {
      const c = ice?.camp;
      if (c) audio.playOutdoors(name, c.x, ctx.world.heightAt(c.x, c.z) + 1, c.z, { gain, delay, ref: 10 });
    };
    const tellWon = (day: number): boolean => net.sendQuest("done", PIKE_QID, [day, owed ? UNPAID : PAID]);
    const savedSince = (): boolean => !!profiles.playing && profiles.store.isKept(profiles.playing.id);
    const live = (): boolean => !!pf.win && !pf.claims.decided(pf.win.day);

    ctx.get("minigames").whenLoaded((_m, i) => {
      if (gone) return;
      ice = i;
      i.giantKg = () => giantKg(Math.random());
      i.onGiant = (kg) => {
        const w = pf.win;
        // reeled in after the frenzy ended: nobody can win it now, it is just a very big fish
        if (!w) return;
        if (!pf.claims.land(w.day, self(), nowSec())) {
          ctx.toast("Somebody beat you to the giant pike.", "info");
          return;
        }
        atCamp("splash", 1);
        atCamp("cheer", 1, 0.4);
        landed = w.day;
        landedKg = kg;
        unsent = true;
      };
    });

    const stopListening = net.listenQuest(PIKE_QID, (id, nick, op, data) => {
      const day = Number(data[0]);
      // only the day being settled can be won: a made-up day from another client must not switch off later frenzies
      if (op !== "done" || !Number.isInteger(day) || (day !== settling?.day && day !== landed)) return;
      const had = landed === day;
      const settled = data[1] === PAID;
      const final = settled || data[1] === UNPAID;
      if (id !== self()) {
        const vouched = data[2] === 1;
        if (!final && senderElsewhere(net.remotes.map, id, byIce)) return;
        // whoever was here all along heard the claim itself, and needs nobody to vouch for it
        if (final && pf.claims.winnerOf(day) <= 0 && (vouched ? sawAll : witness.neverNear(id, nowSec()))) return;
      }
      const wonHere = pf.claims.won(day) && wonKey === winKey(day);
      if (id !== self() && !wonHere) {
        if (settled) {
          paidDay = day;
          vouchAt = Infinity;
        } else if (!final && paidDay === day) {
          vouchAt = Math.min(vouchAt, nowSec() + Math.random() * VOUCH_WAIT_S);
          return;
        }
      }
      // answered here and not in the next frame, because a hidden tab draws none
      if (id !== self() && !final && pf.claims.won(day)) remindAt = wonHere && tellWon(day) ? nowSec() + REMIND_S : 0;
      if (pf.claims.heard(day, id, self(), final)) {
        if (had) {
          landed = 0;
          unsent = false;
        }
        if (!final) atCamp("cheer", 0.8);
        ctx.toast(`${(data[2] !== 1 && nick) || "Somebody"} landed the giant pike first!`, had ? "bad" : "info");
      }
    });

    ctx.onFrame("player", (f) => {
      if (!f.playing) return;
      // the room's day, not the trip's: two players on different trip days still see the same frenzy
      if (net.client.isOnline) {
        dayShift = worldClock.dayShift;
        skipped = 0;
      } else if (lastTime >= 0 && f.state.time - lastTime > SKIP_MIN) skipped += f.state.time - lastTime;
      lastTime = f.state.time;
      const t = f.state.time + dayShift * 1440;
      nowT = t;
      const cur = pf.win;
      if (!cur || t < cur.start || t >= cur.end) pf.win = pf.forced && t >= pf.forced.start && t < pf.forced.end ? pf.forced : windowAt(t);
      const w = pf.win;
      if (w && w !== settling) {
        sawAll = net.client.isOnline && t - w.start < SAW_START_MIN;
        witness.start(nowSec(), sawAll);
      }
      if (w) {
        settling = w;
        settleEnd = nowSec() + SETTLE_S;
      } else if (nowSec() >= settleEnd) settling = null;
      if (!net.client.isOnline) missedSome();
      if (settling) watchIce(nowSec());
      if (net.client.isOnline && net.client.room !== room) {
        missedSome();
        room = net.client.room;
        pf.claims.changeRoom();
        paidDay = 0;
        vouchAt = Infinity;
      }
      if (w && w !== restored && net.client.isOnline) {
        restored = w;
        const paid = f.state.claims?.[ROOM_WON_KEY];
        if (paid && paid !== wonKey && paid.endsWith(`:${w.day}`)) {
          wonKey = paid;
          storeWin(paid);
        }
        if (wonKey.endsWith(`:${w.day}`)) pf.claims.restore(w.day);
      }
      if (w && w !== restored && !net.client.isOnline && !dayShift) {
        restored = w;
        if (noteOn(WON_KEY, `${w.day}`) === `${w.day}`) pf.claims.restore(w.day);
      }
      // the trip that held the prize was left without a save and loaded again from before the win
      if (owed && refusedIn && refusedIn !== f.state && f.state.claims?.[ROOM_WON_KEY] !== owed) {
        owed = "";
        refusedIn = null;
        wonKey = storedWin();
        pf.claims.forget(owedDay);
      }
      if (owed && (nowSec() >= saveAt || savedSince()) && f.state.claims?.[ROOM_WON_KEY] === owed) {
        if (profiles.save(f.state)) {
          storeWin(owed);
          owed = "";
          refusedIn = null;
          remindAt = 0;
        } else {
          refusedIn = f.state;
          saveAt = nowSec() + SAVE_AGAIN_S;
        }
      }
      if (settling && nowSec() >= remindAt && pf.claims.won(settling.day)) {
        const here = net.remotes.map.size > 0 && wonKey === winKey(settling.day);
        if (!here || tellWon(settling.day)) remindAt = nowSec() + REMIND_S;
      }
      if (nowSec() >= vouchAt && (paidDay !== settling?.day || net.sendQuest("done", PIKE_QID, [paidDay, PAID, 1]))) vouchAt = Infinity;
      if (unsent && landed && (!net.client.isOnline || net.sendQuest("done", PIKE_QID, [landed]))) {
        unsent = false;
        // skipped into a day the room has not reached: a win for this player only
        const ahead = Math.floor(f.state.time / 1440) !== Math.floor((f.state.time - skipped) / 1440);
        claimKey = room && !ahead ? `${room}:${landed}` : "";
        pf.claims.rehold(landed, nowSec());
      }
      // settled against the day it was landed on: the window may have closed during the hold
      if (landed && !unsent && pf.claims.settle(landed, nowSec())) {
        if (claimKey) {
          wonKey = claimKey;
          owed = claimKey;
          owedDay = landed;
          saveAt = 0;
          refusedIn = null;
        }
        landed = 0;
        ctx.push({ type: "pike", kg: landedKg, room: claimKey || undefined });
        ctx.toast("You landed the giant pike first!", "good");
        phone.camera.sceneShot(CAPTIONS[Math.floor(Math.random() * CAPTIONS.length)]);
      }
      const on = !!w && live() && !!ice?.camp;
      if (ice) {
        ice.giantOdds = on ? GIANT_ODDS : 0;
        ice.setCrowd(on);
      }
      const camp = ice?.camp;
      if (on && w && camp) {
        target.x = camp.x;
        target.z = camp.z;
        if (!f.paused && bustle.tick(f.dt)) atCamp(CROWD[Math.floor(Math.random() * CROWD.length)], 0.5);
        events.pikeTarget = target;
        if (alerted !== w.day && t - w.start < ALERT_MIN) {
          alerted = w.day;
          notify({
            app: "maps",
            key: "pikefrenzy",
            text: "First to land the giant pike wins.",
            alert: { title: "Giant pike on the ice", x: camp.x, z: camp.z, still: () => !!events.pikeTarget },
          });
        }
      } else events.pikeTarget = null;
    });
    const nowSec = (): number => performance.now() / 1000;
    ctx.debug("pikefrenzy", { pf, camp: () => ice?.camp ?? null, force: () => pf.force(nowT) });
    ctx.onDispose(() => {
      gone = true;
      events.pikeTarget = null;
      stopListening();
      net.onWelcome = welcomeBefore;
      if (ice) {
        ice.giantOdds = 0;
        ice.onGiant = null;
        ice.giantKg = () => 15;
        ice.setCrowd(false);
      }
    });
    return pf;
  },
});
