/**
 * The giant pike frenzy: on some days a rumour sends the village to the frozen lake. While it runs (rules.ts, the same
 * minutes for everyone on the world clock) a strike on the ice may be a giant pike, extra NPC fishers crowd the camp, a
 * headline alert and a map ping point there, and the first player in the room to land the pike wins money and a
 * trophy and may post the photo to Frostagram. A win is announced on the quest relay (qid "pike", op "done", [day]);
 * clients that do not know it simply never hear of it.
 * Debug: window.__levi.pikefrenzy (force() opens a frenzy now, whatever the day).
 */
import { defineFeature } from "../features/context";
import { PIKE_FRENZY_ENABLED } from "../flags";
import { notify } from "../ui/notif";
import { ALERT_MIN, Claims, GIANT_ODDS, giantKg, windowAt, type Window } from "./rules";

declare module "../features/context" {
  interface Handles {
    pikefrenzy: PikeFrenzy;
  }
}

export const PIKE_QID = "pike";
const CAPTIONS = [
  "Giant pike. First on the ice. Do not ask for the weight, it will only get bigger.",
  "I was there when the pike came up. Ask anyone. Ask the pike.",
];

class PikeFrenzy {
  /** world minute a debug frenzy runs from; windowAt knows nothing of it */
  forced: Window | null = null;
  readonly claims = new Claims();
  win: Window | null = null;
  force(time: number): void {
    this.forced = { day: Math.floor(time / 1440) + 1, start: time, end: time + 45 };
  }
}

export default defineFeature(
  "pikefrenzy",
  PIKE_FRENZY_ENABLED && {
    after: ["events", "minigames", "net", "phone", "quests", "worldClock"],
    mount(ctx) {
      const net = ctx.get("net");
      const events = ctx.get("events");
      const phone = ctx.get("phone");
      const worldClock = ctx.get("worldClock");
      const pf = new PikeFrenzy();
      const target = { x: 0, z: 0, label: "Giant pike frenzy", icon: "🐟" };
      let ice: import("../minigames/iceFishing").IceFishing | null = null;
      let alerted = 0;
      let gone = false;
      let nowT = 0;
      /** the day whose claim I have made but not yet been paid for, and its weight */
      let landed = 0;
      let landedKg = 0;
      /** the claim is not yet on the relay (the shared send budget was spent): retried each frame */
      let unsent = false;
      const self = (): number => (net.client.isOnline ? net.selfId : 0);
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
        if (op !== "done" || !Number.isInteger(day) || day !== pf.win?.day) return;
        const had = landed === day;
        if (pf.claims.heard(day, id, self())) {
          if (had) {
            landed = 0;
            unsent = false;
          }
          ctx.toast(`${nick || "Somebody"} landed the giant pike first!`, had ? "bad" : "info");
        }
      };

      ctx.onFrame("player", (f) => {
        if (!f.playing) return;
        // the room's day, not the trip's: two players on different trip days still see the same frenzy
        const t = f.state.time + (net.client.isOnline ? worldClock.dayShift * 1440 : 0);
        nowT = t;
        const cur = pf.win;
        if (!cur || t < cur.start || t >= cur.end) pf.win = pf.forced && t >= pf.forced.start && t < pf.forced.end ? pf.forced : windowAt(t);
        const w = pf.win;
        if (unsent && landed && (!net.client.isOnline || net.sendQuest("done", PIKE_QID, [landed]))) {
          unsent = false;
          pf.claims.rehold(landed, nowSec());
        }
        // settled against the day it was landed on: the window may have closed during the hold
        if (landed && !unsent && pf.claims.settle(landed, nowSec())) {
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
  },
);
