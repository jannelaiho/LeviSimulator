/**
 * The Open quests tab of the map's side panel: what the player has on now, sorted into Main, Side and errands and
 * Happening now, each row with its progress and a Show on map toggle (the same marker the Quests phone app sets).
 * The event schedule sits on the panel's other tab. Redrawn twice a second while the map is open; reads the quest log,
 * the legend arcs, Arrival day, the hotel stay and the live encounters, and keeps no state of its own.
 */
import { defineFeature } from "../features/context";
import { ARC_STEPS, ARCS } from "../legend/arcs";
import { openStepFor, stepOf } from "../legend/state";
import { GIVERS } from "../quests/defs";
import { inAirport } from "../airport/model";
import { active as stayActive, type WithStay } from "../hotelstay/model";
import { group, type Input, type Place, type Row } from "./model";

const REFRESH_S = 0.5;
const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
/** "Jonna (bartender)" reads as "Jonna" */
const nameOf = (g: keyof typeof GIVERS): string => GIVERS[g].label.replace(/\s*\(.*\)$/, "");
const HOTEL_WP = "stay.hotel";

export default defineFeature("openQuests", {
  after: ["maps", "quests", "events", "guide", "arrival", "legend", "hotelstay"],
  mount(ctx) {
    const big = ctx.get("maps").big;
    const quests = ctx.get("quests");
    const events = ctx.get("events");
    const guide = ctx.get("guide");
    const arrival = ctx.maybe("arrival");
    const hotel = ctx.world.features.venues.find((v) => /your hotel/i.test(v.name));
    const door: Place | null = hotel ? { x: hotel.door[0], z: hotel.door[1], name: hotel.name.replace(/\s*\(your hotel\)/i, ""), icon: "★" } : null;

    /** the waypoint id a row toggles: the Quests app's own ids, so both places show the same marker */
    const markOf = new Map<string, string>();
    const placeOf = new Map<string, Place>();
    let shown = "";
    let since = REFRESH_S;

    const gather = (): Input => {
      const s = ctx.state();
      const log = quests.log(s);
      markOf.clear();
      const inp: Input = {
        quests: log.active.map((a) => {
          const arc = openStepFor(s, a.id)?.arc;
          markOf.set(`q:${a.id}`, `quest:${a.id}`);
          return {
            id: a.id,
            title: a.title,
            text: a.handIn ? `Hand it in to ${a.giver}.` : a.text,
            prog: a.prog,
            step: a.step,
            steps: a.steps,
            place: a.target ? { x: a.target.x, z: a.target.z, name: a.target.label, icon: a.target.icon } : null,
            arc: arc ? nameOf(arc.giver) : null,
          };
        }),
        coop: log.coop ? { title: log.coop.title, step: log.coop.step, prog: log.coop.prog, who: log.coop.who } : null,
        arcs: ARCS.map((a) => ({ giver: a.giver, name: nameOf(a.giver), problem: a.problem, n: stepOf(s, a.giver) })).filter((a) => a.n > 0 && a.n < ARC_STEPS),
        arrival: null,
        stay: null,
        live: [],
      };
      const ar = arrival?.now();
      if (ar && !inAirport(s)) {
        markOf.set("arrival", ar.id);
        inp.arrival = {
          done: ar.done,
          total: ar.total,
          name: ar.step.name,
          text: ar.step.text,
          place: ar.place ? { ...ar.place, name: ar.step.name, icon: "★" } : null,
        };
      }
      const st = (s as typeof s & WithStay).stay;
      if (stayActive(st)) {
        markOf.set("stay", HOTEL_WP);
        inp.stay = {
          text:
            st.step === "room"
              ? "Take the lift up to your room."
              : st.step === "desk"
                ? "Check in at reception."
                : "Ski down to the village and check in at reception.",
          place: st.step === "room" ? null : door,
        };
      }
      for (let i = 0; i < events.encounterN; i++) {
        const e = events.encounters[i];
        markOf.set(`enc:${e.key}`, `enc:${e.key}`);
        inp.live.push({
          key: e.key,
          title: e.title,
          icon: e.icon,
          left: e.left,
          place: Number.isFinite(e.x) ? { x: e.x, z: e.z, name: e.title, icon: e.icon } : null,
        });
      }
      return inp;
    };

    const rowHtml = (r: Row): string => {
      const mk = markOf.get(r.id);
      if (r.place) placeOf.set(r.id, r.place);
      const on = !!mk && guide.isMarked(mk);
      const btn = r.place && mk ? `<button data-go="${esc(r.id)}"${on ? ' class="on"' : ""}>${on ? "Marked" : "Show on map"}</button>` : "";
      const lines = [r.sub, r.detail]
        .filter(Boolean)
        .map((l) => `<small>${esc(l)}</small>`)
        .join("");
      return `<div class="q"><div class="h"><b>${esc(r.title)}</b>${r.prog ? `<span class="p">${esc(r.prog)}</span>` : ""}</div>${lines}${btn}</div>`;
    };
    const section = (head: string, rows: Row[]) => (rows.length ? `<h4>${head}</h4>${rows.map(rowHtml).join("")}` : "");

    const draw = (): void => {
      placeOf.clear();
      const g = group(gather());
      const html =
        section("Main", g.main) + section("Side and errands", g.side) + section("Happening now", g.live) ||
        `<div class="none">Nothing open. Anyone with a "!" over their head has a job.</div>`;
      // the signature includes the marker state, which the rows read, so a toggle redraws and nothing else does
      if (html !== shown) {
        shown = html;
        big.todo.innerHTML = html;
      }
    };

    big.todo.addEventListener("click", (e) => {
      e.stopPropagation();
      const b = (e.target as HTMLElement).closest<HTMLElement>("[data-go]");
      const id = b?.dataset.go;
      const p = id ? placeOf.get(id) : undefined;
      const mk = id ? markOf.get(id) : undefined;
      if (!p || !mk) return;
      if (guide.isMarked(mk)) guide.clearWaypoint();
      else guide.setWaypoint({ id: mk, name: p.name, icon: p.icon }, p);
      draw();
    });

    ctx.onFrame("afterNpcs", (f) => {
      if (!big.isOpen) return void (since = REFRESH_S);
      since += f.dt;
      if (since < REFRESH_S) return;
      since = 0;
      draw();
    });
    ctx.debug("openQuests", { rows: () => group(gather()) });
  },
});
