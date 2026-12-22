import { defineFeature } from "../features/context";
import { PHONE, TOUCH } from "../ui/device";
import { ENTRIES } from "../guide/catalogue";
import { onFeedStat } from "../player/frostafeed";
import type { SimState } from "../sim";
import { checkInPending, type WithStay } from "../hotelstay/model";
import { mmToClock } from "../events/schedule";
import { interactionSpots } from "../world/spots";
import {
  begin,
  complete,
  FINISH_PAY,
  isOn,
  liftSpotNear,
  reached,
  renderPanel,
  STEP_PAY,
  STEPS,
  type ArrivalState,
  type Probe,
  type Step,
  type StepId,
} from "./model";

type WithArrival = SimState & { arrival?: ArrivalState };

const CHECK_S = 0.5;
const JUST_S = 4;
/** a player who leaves the steps alone gets the surprises after this long all the same */
const QUIET_S = 25 * 60;
const SURE = "sure?";

declare module "../features/context" {
  interface Handles {
    arrival: {
      now(): {
        done: number;
        total: number;
        step: Step;
        id: string;
        place: { x: number; z: number } | null;
      } | null /** the steps are on and began in this session, not in a save from before */;
      firstDay(): boolean;
    };
  }
}

export default defineFeature("arrival", {
  after: ["guide", "today", "quests", "events", "notifier"],
  mount(ctx) {
    const guide = ctx.get("guide");
    const today = ctx.maybe("today");
    const events = ctx.get("events");

    const el = document.createElement("div");
    el.className = "qt show arr";
    el.style.display = "none";
    const tl = ctx.hud.root.querySelector(".hud-tl");
    (tl ?? ctx.hud.root).append(el);

    const probe: Probe = { hasSkis: false, hasPass: false, mode: "walk", distance: 0, drinks: 0 };
    let seenState: WithArrival | null = null;
    let begun: ArrivalState | null = null;
    let sinceCheck = 0;
    let justT = 0;
    let just: Step | null = null;
    let finishedT = 0;
    let html = "";
    let playedS = 0;
    let autoMarked: StepId | null = null;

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
        return liftSpotNear(interactionSpots.of("lift"), s.player);
      }
      const id = key === "rental" ? "ski" : key === "bar" ? "bar" : null;
      return id ? (ENTRIES.find((e) => e.id === id)?.at?.(guide.ctx()) ?? null) : null;
    };

    const markId = (step: Step) => `arrival.${step.id}`;
    const stepNow = (a: ArrivalState): Step | null => STEPS.find((x) => !a.done.includes(x.id)) ?? null;

    const noPointer = () => !TOUCH && !!document.pointerLockElement;
    const checkinShown = (step: Step): boolean => {
      const stay = (ctx.state() as WithStay).stay;
      return checkInPending(stay) && (step.id !== "gear" || stay?.step === "desk");
    };
    /** a computer player has no free pointer for "Show on map", so the step marks its own place, once */
    function markForKeys(a: ArrivalState): void {
      const c = isOn(a) && !just && noPointer() ? stepNow(a) : null;
      if (!c?.spot || autoMarked === c.id || checkinShown(c) || guide.hasMark()) return;
      const p = spotOf(c.spot);
      if (!p) return;
      autoMarked = c.id;
      guide.setWaypoint({ id: markId(c), name: c.name, icon: "★" }, p);
    }

    const firstDay = (): boolean => {
      const a = (ctx.state() as WithArrival).arrival;
      return !!a && a === begun && isOn(a);
    };
    const quiet = (): boolean => firstDay() && playedS < QUIET_S;
    events.holdSurprises = quiet;
    const notifier = ctx.maybe("notifier");
    if (notifier) notifier.holdAlerts = quiet;

    function draw(a: ArrivalState | undefined): void {
      let next = "";
      if (a && (isOn(a) || finishedT > 0)) {
        const c = stepNow(a);
        const storm = c?.id === "lift" ? events.rules.active(ctx.state().time, "storm") : null;
        next = renderPanel(a, {
          liftsBack: storm ? mmToClock(storm.end) : undefined,
          noButtons: noPointer(),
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
        today?.show(true);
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
      if (!a) return;
      const act = t?.dataset.a ?? (PHONE && el.querySelector("[data-a=mark]") ? "mark" : "");
      if (act === "skip") {
        if (PHONE && t && t.textContent !== SURE) {
          t.textContent = SURE;
          setTimeout(() => (t.textContent = "skip"), 3000);
          return;
        }
        a.off = true;
        const c = stepNow(a);
        if (c && guide.isMarked(markId(c))) guide.clearWaypoint();
        draw(a);
      } else if (act === "mark") {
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
        playedS = 0;
        autoMarked = null;
      }
      const away = !!ctx.maybe("airport")?.away(s);
      if (away) draw(undefined);
      if (!f.active) return;
      playedS += f.dt;
      if (justT > 0 && (justT -= f.dt) <= 0) just = null;
      if (finishedT > 0) finishedT -= f.dt;
      sinceCheck += f.dt;
      if (sinceCheck < CHECK_S) return;
      sinceCheck = 0;
      if (!s.arrival) s.arrival = begun = begin(read(s));
      const a = s.arrival;
      if (isOn(a)) {
        const p = read(s);
        if (((s as WithStay).stay?.by ?? "helicopter") === "helicopter" && checkInPending((s as WithStay).stay)) complete(a, "lift");
        for (const id of reached(a, p)) finishStep(s, id);
      }
      if (away) return;
      draw(a);
      markForKeys(a);
    });

    ctx.debug("arrival", { get: () => (ctx.state() as WithArrival).arrival, finish: (id: StepId) => finishStep(ctx.state() as WithArrival, id) });
    ctx.onDispose(() => el.remove());
    return {
      firstDay,
      now() {
        const a = (ctx.state() as WithArrival).arrival;
        const c = a && isOn(a) ? stepNow(a) : null;
        return a && c ? { done: a.done.length, total: STEPS.length, step: c, id: markId(c), place: spotOf(c.spot) } : null;
      },
    };
  },
});
