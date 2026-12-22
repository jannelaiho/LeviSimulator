import { defineFeature } from "../features/context";
import { audio } from "../audio";
import { Repeat } from "../audio/repeat";
import { notify } from "../ui/notif";
import { ALERT_MIN, Claims, GIANT_ODDS, giantKg, REMIND_S, windowAt, type Window } from "./rules";

declare module "../features/context" {
  interface Handles {
    pikefrenzy: PikeFrenzy;
  }
}

export const PIKE_QID = "pike";
const WON_KEY = "levi.pike.won";
const CAPTIONS = [
  "Giant pike. First on the ice. Do not ask for the weight, it will only get bigger.",
  "I was there when the pike came up. Ask anyone. Ask the pike.",
];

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
    const self = (): number => (net.client.isOnline ? net.selfId : 0);
    const winKey = (day: number): string => `${net.client.room}:${day}`;
    const bustle = new Repeat(5, 11);
    const atCamp = (name: string, gain: number, delay = 0): void => {
      const c = ice?.camp;
      if (c) audio.playOutdoors(name, c.x, ctx.world.heightAt(c.x, c.z) + 1, c.z, { gain, delay, ref: 10 });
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
        atCamp("splash", 1);
        atCamp("cheer", 1, 0.4);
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
      if (op !== "done" || !Number.isInteger(day) || day !== pf.win?.day) return;
      const had = landed === day;
      const settled = data[1] === 1;
      if (id !== self() && !settled && pf.claims.won(day)) remindAt = 0;
      if (pf.claims.heard(day, id, self(), settled)) {
        if (had) {
          landed = 0;
          unsent = false;
        }
        atCamp("cheer", 0.8);
        ctx.toast(`${nick || "Somebody"} landed the giant pike first!`, had ? "bad" : "info");
      }
    };

    ctx.onFrame("player", (f) => {
      if (!f.playing) return;
      // the room's day, not the trip's: two players on different trip days still see the same frenzy
      if (net.client.isOnline) dayShift = worldClock.dayShift;
      const t = f.state.time + dayShift * 1440;
      nowT = t;
      const cur = pf.win;
      if (!cur || t < cur.start || t >= cur.end) pf.win = pf.forced && t >= pf.forced.start && t < pf.forced.end ? pf.forced : windowAt(t);
      const w = pf.win;
      if (net.client.isOnline && net.client.room !== room) {
        room = net.client.room;
        pf.claims.changeRoom();
      }
      if (w && w !== restored && net.client.isOnline) {
        restored = w;
        if (wonKey.endsWith(`:${w.day}`)) pf.claims.restore(w.day);
      }
      if (w && nowSec() >= remindAt && pf.claims.won(w.day)) {
        const here = net.remotes.map.size > 0 && wonKey === winKey(w.day);
        if (!here || net.sendQuest("done", PIKE_QID, [w.day, 1])) remindAt = nowSec() + REMIND_S;
      }
      if (unsent && landed && (!net.client.isOnline || net.sendQuest("done", PIKE_QID, [landed]))) {
        unsent = false;
        claimKey = room ? `${room}:${landed}` : "";
        pf.claims.rehold(landed, nowSec());
      }
      // settled against the day it was landed on: the window may have closed during the hold
      if (landed && !unsent && pf.claims.settle(landed, nowSec())) {
        wonKey = claimKey;
        if (claimKey) storeWin(claimKey);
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
        if (!f.paused && bustle.tick(f.dt)) atCamp(CROWD[Math.floor(Math.random() * CROWD.length)], 0.5);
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
