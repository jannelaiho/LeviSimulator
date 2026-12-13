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
    let shown = "";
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
        if (shown) {
          btn.style.display = "none";
          shown = "";
        }
        return;
      }
      const e = events.encounters[cur];
      const text = `${e.icon} ${lineText(e.title, e.left, 0)}`;
      const extra = n > 1 ? ` +${n - 1}` : "";
      if (text + extra !== shown) {
        shown = text + extra;
        label.textContent = text;
        more.textContent = extra;
        btn.style.display = "";
        btn.disabled = Number.isNaN(e.x);
      }
    });
    ctx.onDispose(() => btn.remove());
  },
});
