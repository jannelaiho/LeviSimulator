/**
 * A discreet line under the clock plate that names the encounter happening right now (a stranded moose, a runaway
 * husky team, the giant pike) with the time left when it is known, until it ends. Click or tap it to put the map
 * waypoint on it. With several live it names the nearest and counts the rest.
 */
import { defineFeature } from "../features/context";
import { lineText, pickNearest } from "./pick";

export default defineFeature("encounterline", {
  after: ["events", "guide"],
  mount(ctx) {
    const events = ctx.get("events");
    const guide = ctx.get("guide");
    const tl = ctx.hud.root.querySelector(".hud-tl");
    if (!tl) return;
    const btn = document.createElement("button");
    btn.className = "enc-line";
    btn.style.display = "none";
    const label = document.createElement("span");
    const more = document.createElement("span");
    btn.append(label, more);
    tl.append(btn);
    let key = "";
    let lastMin = -1;
    let lastN = 0;
    let cur = -1;
    btn.onclick = () => {
      const e = events.encounters[cur];
      if (!e || Number.isNaN(e.x)) return;
      const id = `enc:${e.key}`;
      if (guide.isMarked(id)) guide.clearWaypoint();
      else guide.setWaypoint({ id, name: e.title, icon: e.icon }, e);
    };
    ctx.onFrame("late", (f) => {
      const n = events.encounterN;
      const p = f.state.player;
      cur = n && f.playing ? pickNearest(events.encounters, n, p.x, p.z) : -1;
      if (cur < 0) {
        if (key) {
          btn.style.display = "none";
          key = "";
        }
        return;
      }
      const e = events.encounters[cur];
      // strings are rebuilt only when what they show changes: the minutes tick once a game minute
      const mins = Number.isNaN(e.left) ? -1 : Math.ceil(e.left);
      if (e.key === key && mins === lastMin && n === lastN) return;
      key = e.key;
      lastMin = mins;
      lastN = n;
      label.textContent = `${e.icon} ${lineText(e.title, e.left, 0)}`;
      more.textContent = n > 1 ? ` +${n - 1}` : "";
      btn.style.display = "";
      btn.disabled = Number.isNaN(e.x);
    });
    ctx.onDispose(() => btn.remove());
  },
});
