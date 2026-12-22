import { type AppContext, defineFeature } from "../features/context";
import { findTagged } from "../place/venues";
import { ARC_STEPS, ARCS } from "../legend/arcs";
import { legendOf, openStepFor, stepOf } from "../legend/state";
import { GIVERS, QUEST_BY_ID, type GiverId } from "../quests/defs";
import { questsOf, TALK_R } from "../quests";
import { inAirport } from "../airport/model";
import { active as stayActive, type WithStay } from "../hotelstay/model";
import { givers, group, type Giver, type Input, type Place, type Row } from "./model";

const REFRESH_S = 0.5;
const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const nameOf = (g: keyof typeof GIVERS): string => GIVERS[g].label.replace(/\s*\(.*\)$/, "");
const roleOf = (g: GiverId): string => /\(([^)]*)\)/.exec(GIVERS[g].label)?.[1] ?? "";
const HOTEL_WP = "stay.hotel";

type Sim = ReturnType<AppContext["state"]>;
type QSt = ReturnType<typeof createState>;

function createState(ctx: AppContext) {
  const hotel = findTagged(ctx.world.features.venues, "playerHotel");
  return {
    ctx,
    big: ctx.get("maps").big,
    quests: ctx.get("quests"),
    events: ctx.get("events"),
    guide: ctx.get("guide"),
    arrival: ctx.maybe("arrival"),
    door: hotel ? ({ x: hotel.door[0], z: hotel.door[1], name: hotel.name.replace(/\s*\(your hotel\)/i, ""), icon: "★" } as Place) : (null as Place | null),
    markOf: new Map<string, string>(),
    placeOf: new Map<string, Place>(),
    shown: "",
    since: REFRESH_S,
    shownAvail: "",
  };
}

function metOf(s: Sim): string[] {
  const seen = legendOf(s).seen ?? [];
  const met = new Set<string>();
  for (const id of [...Object.keys(questsOf(s).done), ...questsOf(s).active.map((r) => r.id)]) {
    const d = QUEST_BY_ID.get(id);
    if (d) met.add(d.giver);
  }
  for (const g of Object.keys(GIVERS)) if (seen.includes(`${g}_meet`)) met.add(g);
  return [...met];
}

function gather(qs: QSt): Input {
  const s = qs.ctx.state();
  const log = qs.quests.log(s);
  qs.markOf.clear();
  const inp: Input = {
    quests: log.active.map((a) => {
      const arc = openStepFor(s, a.id)?.arc;
      qs.markOf.set(`q:${a.id}`, `quest:${a.id}`);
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
        place: { x: o.x, z: o.z, reach: TALK_R, name: nameOf(o.giverId), icon: "❗" },
        begins: arc ? `${nameOf(arc.giver)}'s story` : null,
      };
    }),
    met: metOf(s),
    arrival: null,
    stay: null,
    live: [],
  };
  const ar = qs.arrival?.now();
  if (ar && !inAirport(s)) {
    qs.markOf.set("arrival", ar.id);
    inp.arrival = {
      done: ar.done,
      total: ar.total,
      name: ar.step.name,
      text: ar.step.text,
      place: ar.place ? { ...ar.place, name: ar.step.name, icon: "★" } : null,
    };
  }
  const stay = (s as typeof s & WithStay).stay;
  if (stayActive(stay)) {
    qs.markOf.set("stay", HOTEL_WP);
    inp.stay = {
      text:
        stay.step === "room"
          ? "Take the lift up to your room."
          : stay.step === "desk"
            ? "Check in at reception."
            : "Ski down to the village and check in at reception.",
      place: stay.step === "room" ? null : qs.door,
    };
  }
  for (let i = 0; i < qs.events.encounterN; i++) {
    const e = qs.events.encounters[i];
    qs.markOf.set(`enc:${e.key}`, `enc:${e.key}`);
    inp.live.push({
      key: e.key,
      title: e.title,
      icon: e.icon,
      left: e.left,
      place: Number.isFinite(e.x) ? { x: e.x, z: e.z, name: e.title, icon: e.icon } : null,
    });
  }
  return inp;
}

function rowHtml(qs: QSt, r: Row): string {
  const mk = qs.markOf.get(r.id);
  if (r.place) qs.placeOf.set(r.id, r.place);
  const on = !!mk && qs.guide.isMarked(mk);
  const btn = r.place && mk ? `<button data-go="${esc(r.id)}"${on ? ' class="on"' : ""}>${on ? "Marked" : "Show on map"}</button>` : "";
  const lines = [r.sub, r.detail]
    .filter(Boolean)
    .map((l) => `<small>${esc(l)}</small>`)
    .join("");
  return `<div class="q"><div class="h"><b>${esc(r.title)}</b>${r.prog ? `<span class="p">${esc(r.prog)}</span>` : ""}</div>${lines}${btn}</div>`;
}

function section(qs: QSt, head: string, rows: Row[]) {
  return rows.length ? `<h4>${head}</h4>${rows.map((r) => rowHtml(qs, r)).join("")}` : "";
}

function giverHtml(qs: QSt, g: Giver): string {
  qs.placeOf.set(g.id, g.place);
  qs.markOf.set(g.id, g.id);
  const on = qs.guide.isMarked(g.id);
  const btn = `<button data-go="${esc(g.id)}"${on ? ' class="on"' : ""}>${on ? "Marked" : "Show on map"}</button>`;
  const head = `<div class="g"><span><b>${esc(g.name)}</b> <small>${esc(g.role)}</small></span>${g.fresh ? '<span class="new">Not met yet</span>' : ""}</div>`;
  const jobs = g.jobs
    .map((j) => {
      const lines = [j.begins ? `Part of ${j.begins}` : "", j.hook].filter(Boolean).map((l) => `<small>${esc(l)}</small>`);
      return `<div class="q o"><div class="h"><b>${esc(j.title)}</b>${j.money ? `<span class="p">€${j.money}</span>` : ""}</div>${lines.join("")}</div>`;
    })
    .join("");
  return `${head}${jobs}<div class="q o">${btn}</div>`;
}

function drawAvail(qs: QSt, list: Giver[]): void {
  const html = list.map((g) => giverHtml(qs, g)).join("") || `<div class="none">Nothing new to start right now. Check back tomorrow.</div>`;
  if (html !== qs.shownAvail) {
    qs.shownAvail = html;
    qs.big.avail.innerHTML = html;
  }
}

function draw(qs: QSt): void {
  qs.placeOf.clear();
  const inp = gather(qs);
  const g = group(inp);
  drawAvail(qs, givers(inp));
  const html =
    section(qs, "Main", g.main) + section(qs, "Side and errands", g.side) + section(qs, "Happening now", g.live) ||
    `<div class="none">Nothing open. Anyone with a "!" over their head has a job.</div>`;
  // the signature includes the marker state, which the rows read, so a toggle redraws and nothing else does
  if (html !== qs.shown) {
    qs.shown = html;
    qs.big.todo.innerHTML = html;
  }
}

function handleClick(qs: QSt, e: Event): void {
  e.stopPropagation();
  const b = (e.target as HTMLElement).closest<HTMLElement>("[data-go]");
  const id = b?.dataset.go;
  const p = id ? qs.placeOf.get(id) : undefined;
  const mk = id ? qs.markOf.get(id) : undefined;
  if (!p || !mk) return;
  if (qs.guide.isMarked(mk)) qs.guide.clearWaypoint();
  else qs.guide.setWaypoint({ id: mk, name: p.name, icon: p.icon }, p);
  draw(qs);
}

export default defineFeature("openQuests", {
  after: ["maps", "quests", "events", "guide", "arrival", "legend", "hotelstay"],
  mount(ctx) {
    const qs = createState(ctx);
    const onClick = (e: Event): void => handleClick(qs, e);
    qs.big.todo.addEventListener("click", onClick);
    qs.big.avail.addEventListener("click", onClick);

    ctx.onFrame("afterNpcs", (f) => {
      if (!qs.big.isOpen) return void (qs.since = REFRESH_S);
      qs.since += f.dt;
      if (qs.since < REFRESH_S) return;
      qs.since = 0;
      draw(qs);
    });
    ctx.debug("openQuests", { rows: () => group(gather(qs)) });
  },
});
