import { defineFeature } from "../features/context";
import { notify } from "../ui/notif";
import { ALERT_MIN, Claims, GIANT_ODDS, giantKg, REMIND_S, windowAt, type Window } from "./rules";

declare module "../features/context" {
  interface Handles {
    pikefrenzy: PikeFrenzy;
  }
}

export const PIKE_QID = "pike";
const WON_KEY = "levi.pike.won";
/** second field of a "done": the prize is paid. A third field of 1 says to somebody else than the sender, who may have left */
const PAID = 1;
/** a clock that jumps this long (game minutes) into another day in one frame has slept there */
const SLEEP_MIN = 30;
/** witnesses answer after a random wait up to this, so the first one spares the rest; well inside HOLD_S */
const VOUCH_WAIT_MS = 500;
const CAPTIONS = [
  "Giant pike. First on the ice. Do not ask for the weight, it will only get bigger.",
  "I was there when the pike came up. Ask anyone. Ask the pike.",
];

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
  after: ["events", "minigames", "net", "phone", "quests", "worldClock"],
  mount(ctx) {
    const net = ctx.get("net");
    const events = ctx.get("events");
    const phone = ctx.get("phone");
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
    let dayShift = 0;
    let lastTime = -1;
    let sleptOffline = false;
    let paidDay = 0;
    let vouchTimer = 0;
    const self = (): number => (net.client.isOnline ? net.selfId : 0);
    const winKey = (day: number): string => `${net.client.room}:${day}`;
    const dropVouch = (): void => {
      clearTimeout(vouchTimer);
      vouchTimer = 0;
    };
    // a timer and not the frame: a witness in a background tab still answers before the newcomer is paid
    const vouch = (): void => {
      vouchTimer = window.setTimeout(() => {
        vouchTimer = 0;
        if (paidDay && net.client.isOnline && net.client.room === room && !net.sendQuest("done", PIKE_QID, [paidDay, PAID, 1])) vouch();
      }, Math.random() * VOUCH_WAIT_MS);
    };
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
          ctx.toast("Somebody beat you to the giant pike. It is still a very big fish.", "info");
          return;
        }
        landed = w.day;
        landedKg = kg;
        unsent = true;
      };
    });

    const prevQ = net.onQuest;
    net.onQuest = (id, nick, op, qid, data) => {
      if (qid !== PIKE_QID) return prevQ?.(id, nick, op, qid, data);
      const day = Number(data[0]);
      // only the day running now can be won: a made-up day from another client must not switch off later frenzies
      if (op !== "done" || !Number.isInteger(day) || (day !== pf.win?.day && day !== landed)) return;
      const had = landed === day;
      const settled = data[1] === PAID;
      const wonHere = pf.claims.won(day) && wonKey === winKey(day);
      if (id !== self() && !wonHere) {
        if (settled) {
          paidDay = day;
          dropVouch();
        } else if (paidDay === day) {
          if (!vouchTimer) vouch();
          return;
        }
      }
      if (id !== self() && !settled && pf.claims.won(day)) remindAt = 0;
      if (pf.claims.heard(day, id, self(), settled)) {
        if (had) {
          landed = 0;
          unsent = false;
        }
        ctx.toast(`${(data[2] !== 1 && nick) || "Somebody"} landed the giant pike first!`, had ? "bad" : "info");
      }
    };

    ctx.onFrame("player", (f) => {
      if (!f.playing) return;
      // the room's day, not the trip's: two players on different trip days still see the same frenzy
      if (net.client.isOnline) {
        dayShift = worldClock.dayShift;
        sleptOffline = false;
      } else if (lastTime >= 0 && f.state.time - lastTime > SLEEP_MIN && Math.floor(f.state.time / 1440) > Math.floor(lastTime / 1440)) sleptOffline = true;
      lastTime = f.state.time;
      const t = f.state.time + dayShift * 1440;
      nowT = t;
      const cur = pf.win;
      if (!cur || t < cur.start || t >= cur.end) pf.win = pf.forced && t >= pf.forced.start && t < pf.forced.end ? pf.forced : windowAt(t);
      const w = pf.win;
      if (net.client.isOnline && net.client.room !== room) {
        room = net.client.room;
        pf.claims.changeRoom();
        paidDay = 0;
        dropVouch();
      }
      if (w && w !== restored && net.client.isOnline) {
        restored = w;
        if (wonKey.endsWith(`:${w.day}`)) pf.claims.restore(w.day);
      }
      if (w && nowSec() >= remindAt && pf.claims.won(w.day)) {
        const here = net.remotes.map.size > 0 && wonKey === winKey(w.day);
        if (!here || net.sendQuest("done", PIKE_QID, [w.day, PAID])) remindAt = nowSec() + REMIND_S;
      }
      if (unsent && landed && (!net.client.isOnline || net.sendQuest("done", PIKE_QID, [landed]))) {
        unsent = false;
        // the trip's day has left the room's behind: a win for this player only
        claimKey = room && !sleptOffline ? `${room}:${landed}` : "";
        pf.claims.rehold(landed, nowSec());
      }
      // settled against the day it was landed on: the window may have closed during the hold
      if (landed && !unsent && pf.claims.settle(landed, nowSec())) {
        if (claimKey) {
          wonKey = claimKey;
          storeWin(claimKey);
        }
        landed = 0;
        ctx.push({ type: "pike", kg: landedKg });
        ctx.toast("You landed the giant pike first! The whole lake saw it.", "good");
        phone.sceneShot(CAPTIONS[Math.floor(Math.random() * CAPTIONS.length)]);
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
        events.pikeTarget = target;
        if (alerted !== w.day && t - w.start < ALERT_MIN) {
          alerted = w.day;
          notify({
            app: "maps",
            key: "pikefrenzy",
            text: "Rumour says a giant pike is in the lake. First to land it wins.",
            alert: { title: "Giant pike on the ice", x: camp.x, z: camp.z },
          });
        }
      } else events.pikeTarget = null;
    });
    const nowSec = (): number => performance.now() / 1000;
    ctx.debug("pikefrenzy", { pf, camp: () => ice?.camp ?? null, force: () => pf.force(nowT) });
    ctx.onDispose(() => {
      gone = true;
      dropVouch();
      events.pikeTarget = null;
      net.onQuest = prevQ;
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
