/**
 * The Open quests tab of the map's side panel: what the player has on now, sorted into Main, Side and errands and
 * Happening now, each row with its progress and a Show on map toggle (the same marker the Quests phone app sets).
 * The event schedule sits on the panel's other tab. Redrawn twice a second while the map is open; reads the quest log,
 * the legend arcs, Arrival day, the hotel stay and the live encounters, and keeps no state of its own.
 */
import { defineFeature } from "../features/context";
import { ARC_STEPS, ARCS } from "../legend/arcs";
import { legendOf, openStepFor, stepOf } from "../legend/state";
import { GIVERS, QUEST_BY_ID, type GiverId } from "../quests/defs";
import { questsOf } from "../quests";
import { inAirport } from "../airport/model";
import { active as stayActive, type WithStay } from "../hotelstay/model";
import { givers, group, type Giver, type Input, type Place, type Row } from "./model";

const REFRESH_S = 0.5;
const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
/** "Jonna (bartender)" reads as "Jonna" */
const nameOf = (g: keyof typeof GIVERS): string => GIVERS[g].label.replace(/\s*\(.*\)$/, "");
const roleOf = (g: GiverId): string => /\(([^)]*)\)/.exec(GIVERS[g].label)?.[1] ?? "";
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

    /** a giver is met once the player has seen their first-meeting scene or taken or finished one of their jobs */
    const metOf = (s: ReturnType<typeof ctx.state>): string[] => {
      const seen = legendOf(s).seen ?? [];
      const met = new Set<string>();
      for (const id of [...Object.keys(questsOf(s).done), ...questsOf(s).active.map((r) => r.id)]) {
        const d = QUEST_BY_ID.get(id);
        if (d) met.add(d.giver);
      }
      for (const g of Object.keys(GIVERS)) if (seen.includes(`${g}_meet`)) met.add(g);
      return [...met];
    };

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
        offers: log.offers.map((o) => {
          const arc = openStepFor(s, o.id)?.arc;
          return {
            id: o.id,
            title: o.title,
            pitch: o.pitch,
            money: o.money,
            giver: o.giverId,
            name: nameOf(o.giverId),
            role: roleOf(o.giverId),
            place: { x: o.x, z: o.z, name: nameOf(o.giverId), icon: "❗" },
            begins: arc ? `${nameOf(arc.giver)}'s story` : null,
          };
        }),
        met: metOf(s),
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

    const giverHtml = (g: Giver): string => {
      placeOf.set(g.id, g.place);
      markOf.set(g.id, g.id);
      const on = guide.isMarked(g.id);
      const btn = `<button data-go="${esc(g.id)}"${on ? ' class="on"' : ""}>${on ? "Marked" : "Show on map"}</button>`;
      const head = `<div class="g"><span><b>${esc(g.name)}</b> <small>${esc(g.role)}</small></span>${g.fresh ? '<span class="new">Not met yet</span>' : ""}</div>`;
      const jobs = g.jobs
        .map((j) => {
          const lines = [j.begins ? `Part of ${j.begins}` : "", j.hook].filter(Boolean).map((l) => `<small>${esc(l)}</small>`);
          return `<div class="q o"><div class="h"><b>${esc(j.title)}</b>${j.money ? `<span class="p">€${j.money}</span>` : ""}</div>${lines.join("")}</div>`;
        })
        .join("");
      return `${head}${jobs}<div class="q o">${btn}</div>`;
    };

    let shownAvail = "";
    const drawAvail = (list: Giver[]): void => {
      const html = list.map(giverHtml).join("") || `<div class="none">Nothing new to start right now. Check back tomorrow.</div>`;
      if (html !== shownAvail) {
        shownAvail = html;
        big.avail.innerHTML = html;
      }
    };

    const draw = (): void => {
      placeOf.clear();
      const inp = gather();
      const g = group(inp);
      drawAvail(givers(inp));
      const html =
        section("Main", g.main) + section("Side and errands", g.side) + section("Happening now", g.live) ||
        `<div class="none">Nothing open. Anyone with a "!" over their head has a job.</div>`;
      // the signature includes the marker state, which the rows read, so a toggle redraws and nothing else does
      if (html !== shown) {
        shown = html;
        big.todo.innerHTML = html;
      }
    };

    const onClick = (e: Event): void => {
      e.stopPropagation();
      const b = (e.target as HTMLElement).closest<HTMLElement>("[data-go]");
      const id = b?.dataset.go;
      const p = id ? placeOf.get(id) : undefined;
      const mk = id ? markOf.get(id) : undefined;
      if (!p || !mk) return;
      if (guide.isMarked(mk)) guide.clearWaypoint();
      else guide.setWaypoint({ id: mk, name: p.name, icon: p.icon }, p);
      draw();
    };
    big.todo.addEventListener("click", onClick);
    big.avail.addEventListener("click", onClick);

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
