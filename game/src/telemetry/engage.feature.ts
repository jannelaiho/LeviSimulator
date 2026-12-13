/** Anonymous first-step and return counters (src/telemetry/engage.ts). */
import { defineFeature } from "../features/context";
import { statsOptOut } from "./optout";
import { cleanData, cohortOf, newSteps, visitEvent, type EngageData, type Progress } from "./engage";

const KEY = "levisim.eng.v1";
const CHECK_S = 2;

const ymd = (): string => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

function send(events: string[], uid?: string): void {
  try {
    if (events.length) navigator.sendBeacon("/api/ev", new Blob([JSON.stringify(uid ? { e: events, u: uid } : { e: events })], { type: "text/plain" }));
  } catch {
    /* counters never matter to play */
  }
}

export default defineFeature("engage", {
  mount(ctx) {
    // test and debug sessions and local builds must not pollute the numbers
    if (statsOptOut() || ctx.debugOn || /^(localhost|127\.|\[::1\])/.test(location.hostname)) return;
    const today = ymd();
    let raw: unknown = null;
    let stored = false;
    try {
      const s = localStorage.getItem(KEY);
      stored = !!s;
      raw = s ? JSON.parse(s) : null;
    } catch {
      /* private mode: every load counts as a new browser and re-sends its steps, which only over-counts */
    }
    const data: EngageData = cleanData(raw, today);
    if (!data.uid) {
      try {
        data.uid = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
      } catch {
        /* no id: the visit is still counted, just not as a unique player */
      }
    }
    const save = (): void => {
      try {
        localStorage.setItem(KEY, JSON.stringify(data));
      } catch {}
    };
    const cohort = cohortOf(stored ? data.first : null, today);
    const visit = visitEvent(data, stored, today);
    if (visit) send([visit], data.uid);
    save();
    // first steps are the first day's story; a later day reaching one for the first time says nothing about onboarding
    const early = cohort === "new" || cohort === "d0";
    let base: { skied: number; drinks: number } | null = null;
    let prev = "";

    const p: Progress = { skied: 0, lift: false, inside: false, drinks: 0, drive: false, crashed: false, played: 0 };
    let t = 0;
    ctx.onFrame("afterVehicles", (f) => {
      if (!early || !f.playing || f.paused) return;
      p.played += f.dt;
      t += f.dt;
      if (t < CHECK_S) return;
      t = 0;
      const s = f.state;
      const mode = s.player.mode;
      // a save from before this feature starts with progress already in it: count only what happens now
      base ??= { skied: s.record.distanceSkied, drinks: s.record.drinks };
      p.skied = Math.max(0, s.record.distanceSkied - base.skied);
      p.drinks = Math.max(0, s.record.drinks - base.drinks);
      // a save that resumes inside, on a lift or in a car must not count as doing it: only a change of mode does
      if (prev && prev !== mode) {
        p.lift ||= mode === "lift";
        p.inside ||= mode === "inside";
        p.drive ||= mode === "drive";
        p.crashed ||= mode === "crashed";
      }
      prev = mode;
      const got = newSteps(data, p);
      if (got.length) {
        send(got.map((g) => `s:${g}`));
        save();
      }
    });
  },
});
