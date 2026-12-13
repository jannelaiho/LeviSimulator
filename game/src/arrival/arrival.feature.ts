/**
 * Arrival day: a new character's first five steps (skis and a pass, a lift, a run, a Frostagram snap, a drink) as a
 * small panel under the quest tracker. Each step pays a little, the last points at the Today card. It only exists for
 * a character with nothing yet, can be skipped, and never uses the bottom prompt line.
 */
import { defineFeature } from "../features/context";
import { ENTRIES } from "../guide/catalogue";
import { onFeedStat } from "../player/frostafeed";
import type { SimState } from "../sim";
import { checkInPending, type WithStay } from "../hotelstay/model";
import { inAirport } from "../airport/model";
import { begin, complete, FINISH_PAY, isOn, reached, renderPanel, STEP_PAY, STEPS, type ArrivalState, type Probe, type Step, type StepId } from "./model";

type WithArrival = SimState & { arrival?: ArrivalState };

const CHECK_S = 0.5;
const JUST_S = 4;

declare module "../features/context" {
  interface Handles {
    /** the step the map's Open quests tab lists, with its place when it has one */
    arrival: { now(): { done: number; total: number; step: Step; id: string; place: { x: number; z: number } | null } | null };
  }
}

export default defineFeature("arrival", {
  after: ["guide", "today", "quests"],
  mount(ctx) {
    const guide = ctx.get("guide");
    const today = ctx.maybe("today");

    const el = document.createElement("div");
    el.className = "qt show arr";
    el.style.display = "none";
    const tl = ctx.hud.root.querySelector(".hud-tl");
    (tl ?? ctx.hud.root).append(el);

    const probe: Probe = { hasSkis: false, hasPass: false, mode: "walk", distance: 0, drinks: 0 };
    let seenState: WithArrival | null = null;
    let sinceCheck = 0;
    let justT = 0;
    let just: Step | null = null;
    let finishedT = 0;
    let html = "";

    const read = (s: SimState): Probe => {
      probe.hasSkis = s.stats.hasSkis;
      probe.hasPass = s.stats.hasLiftPass;
      probe.mode = s.player.mode;
      probe.distance = s.record.distanceSkied;
      probe.drinks = s.record.drinks;
      return probe;
    };

    const spotOf = (key: Step["spot"]): { x: number; z: number } | null => {
      const s = ctx.state();
      if (key === "lift") {
        let best: { x: number; z: number } | null = null;
        let bd = Infinity;
        for (const l of ctx.world.features.lifts) {
          const [x, z] = l.points[0];
          const d = Math.hypot(x - s.player.x, z - s.player.z);
          if (d < bd) (bd = d), (best = { x, z });
        }
        return best;
      }
      const id = key === "rental" ? "ski" : key === "bar" ? "bar" : null;
      return id ? (ENTRIES.find((e) => e.id === id)?.at?.(guide.ctx()) ?? null) : null;
    };

    const markId = (step: Step) => `arrival.${step.id}`;
    const stepNow = (a: ArrivalState): Step | null => STEPS.find((x) => !a.done.includes(x.id)) ?? null;

    function draw(a: ArrivalState | undefined): void {
      let next = "";
      if (a && (isOn(a) || finishedT > 0)) {
        const c = stepNow(a);
        next = renderPanel(a, {
          just,
          finished: finishedT > 0,
          marked: !!c && guide.isMarked(markId(c)),
          checkin: checkInPending((ctx.state() as WithStay).stay),
          checkinFirst: (ctx.state() as WithStay).stay?.step === "desk",
        });
      }
      if (next === html) return;
      html = next;
      el.innerHTML = next;
      el.style.display = next ? "" : "none";
    }

    function finishStep(s: WithArrival, id: StepId): void {
      const a = s.arrival;
      if (!a || !isOn(a) || !complete(a, id)) return;
      const step = STEPS.find((x) => x.id === id)!;
      if (guide.isMarked(markId(step))) guide.clearWaypoint();
      if (a.done.length >= STEPS.length) {
        s.stats.money += STEP_PAY + FINISH_PAY;
        a.fin = true;
        just = null;
        finishedT = JUST_S + 2;
        today?.show(false);
      } else {
        s.stats.money += STEP_PAY;
        just = step;
        justT = JUST_S;
      }
    }

    el.addEventListener("click", (e) => {
      e.stopPropagation();
      const t = (e.target as HTMLElement).closest<HTMLElement>("[data-a]");
      const s = ctx.state() as WithArrival;
      const a = s.arrival;
      if (!t || !a) return;
      if (t.dataset.a === "skip") {
        a.off = true;
        const c = stepNow(a);
        if (c && guide.isMarked(markId(c))) guide.clearWaypoint();
        draw(a);
      } else if (t.dataset.a === "mark") {
        const c = stepNow(a);
        if (!c) return;
        if (guide.isMarked(markId(c))) guide.clearWaypoint();
        else {
          const p = spotOf(c.spot);
          if (p) guide.setWaypoint({ id: markId(c), name: c.name, icon: "★" }, p);
        }
        draw(a);
      }
    });

    onFeedStat((e) => {
      if (e.k === "post") finishStep(ctx.state() as WithArrival, "snap");
    });

    ctx.onFrame("afterNpcs", (f) => {
      const s = ctx.state() as WithArrival;
      if (s !== seenState) {
        seenState = s;
        just = null;
        justT = 0;
        finishedT = 0;
        sinceCheck = CHECK_S;
      }
      if (!f.active) return;
      if (justT > 0 && (justT -= f.dt) <= 0) just = null;
      if (finishedT > 0) finishedT -= f.dt;
      sinceCheck += f.dt;
      if (sinceCheck < CHECK_S) return;
      sinceCheck = 0;
      if (!s.arrival) s.arrival = begin(read(s));
      const a = s.arrival;
      if (isOn(a)) {
        const p = read(s);
        // a helicopter drops them on the hill: the lift is behind them, and the check-in guide takes over
        if (((s as WithStay).stay?.by ?? "helicopter") === "helicopter" && checkInPending((s as WithStay).stay)) complete(a, "lift");
        for (const id of reached(a, p)) finishStep(s, id);
      }
      // the first steps are all in Levi: the panel waits until the player has left the airport
      draw(inAirport(s) ? undefined : a);
    });

    ctx.debug("arrival", { get: () => (ctx.state() as WithArrival).arrival, finish: (id: StepId) => finishStep(ctx.state() as WithArrival, id) });
    ctx.onDispose(() => el.remove());
    return {
      now() {
        const a = (ctx.state() as WithArrival).arrival;
        const c = a && isOn(a) ? stepNow(a) : null;
        return a && c ? { done: a.done.length, total: STEPS.length, step: c, id: markId(c), place: spotOf(c.spot) } : null;
      },
    };
  },
});
