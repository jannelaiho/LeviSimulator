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
    after: ["events", "minigames", "net", "phone", "quests"],
    mount(ctx) {
      const net = ctx.get("net");
      const events = ctx.get("events");
      const phone = ctx.get("phone");
      const pf = new PikeFrenzy();
      const target = { x: 0, z: 0, label: "Giant pike frenzy", icon: "🐟" };
      let ice: import("../minigames/iceFishing").IceFishing | null = null;
      let alerted = 0;
      let nowT = 0;
      let landed = 0;
      const self = (): number => (net.client.isOnline ? net.selfId : 0);
      const live = (): boolean => !!pf.win && !pf.claims.decided(pf.win.day);

      ctx.get("minigames").whenLoaded((_m, i) => {
        ice = i;
        i.giantKg = () => giantKg(Math.random());
        i.onGiant = () => {
          const w = pf.win;
          // a pike landed after the frenzy is over is just a very big fish
          if (!w || !pf.claims.land(w.day, self(), nowSec())) {
            ctx.toast("The giant pike! Somebody beat you to it. It is still a very big fish.", "info");
            return;
          }
          landed = w.day;
          net.sendQuest("done", PIKE_QID, [w.day]);
        };
      });

      const prevQ = net.onQuest;
      net.onQuest = (id, nick, op, qid, data) => {
        if (qid !== PIKE_QID) return prevQ?.(id, nick, op, qid, data);
        if (op !== "done" || typeof data[0] !== "number") return;
        const day = data[0];
        const had = landed === day;
        if (pf.claims.heard(day, id, self()) && pf.win?.day === day) {
          ctx.toast(`${nick || "Somebody"} landed the giant pike first!`, had ? "bad" : "info");
        }
      };

      ctx.onFrame("player", (f) => {
        if (!f.playing) return;
        const t = f.state.time;
        nowT = t;
        pf.win = pf.forced && t >= pf.forced.start && t < pf.forced.end ? pf.forced : windowAt(t);
        const w = pf.win;
        if (w && pf.claims.settle(w.day, nowSec())) {
          ctx.push({ type: "pike", kg: 0 });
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
        events.pikeTarget = null;
        net.onQuest = prevQ;
        if (ice) {
          ice.giantOdds = 0;
          ice.onGiant = null;
          ice.setCrowd(false);
        }
      });
      return pf;
    },
  },
);
