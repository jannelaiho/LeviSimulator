import { sharedClock, until } from "../lib.mjs";

/** Moves every online page to `into` game minutes after the next scheduled happening of `kind` starts, and waits until it is on. */
export async function toScheduled(pages, kind, { into = 3 } = {}) {
  for (const p of pages) await sharedClock(p);
  const offset = await pages[0].evaluate(
    ([kind, into]) => {
      const { state, events } = window.__levi;
      const today = Math.floor(state.time / 1440) + 1;
      for (let day = today; day < today + 120; day++)
        for (const h of events.rules.plan(day))
          if (h.kind === kind && h.start > state.time)
            return window.__leviClock.debugOffsetMs + ((h.start + into - state.time) / window.__leviClock.timeScale) * 1000;
      return null;
    },
    [kind, into],
  );
  if (offset === null) throw new Error(`toScheduled: no ${kind} in the next 120 days`);
  for (const p of pages) await p.evaluate((ms) => (window.__leviClock.debugOffsetMs = ms), offset);
  for (const p of pages)
    if (!(await until(p, (k) => !!window.__levi.events.rules.active(window.__levi.state.time, k), kind, 30000)))
      throw new Error(`toScheduled: ${kind} did not start on every page`);
}
