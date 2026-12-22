import { readFileSync, writeFileSync } from "node:fs";

const KEY = "e2e_clock_ms";

const shiftDate = ([key, start]) => {
  const Real = Date;
  const real = Real.now.bind(Real);
  window.__e2eClockMs = Number(localStorage.getItem(key) ?? start);
  window.Date = class extends Real {
    constructor(...args) {
      super(...(args.length ? args : [real() + window.__e2eClockMs]));
    }
    static now() {
      return real() + window.__e2eClockMs;
    }
  };
};

/** The pages' half of tools/run-e2e.sh --clock: `file` holds the seconds the local Worker adds to the wall clock. */
export function shiftedClock(file) {
  const offsetMs = () => Number(readFileSync(file, "utf8")) * 1000;
  return {
    install: (context) => context.addInitScript(shiftDate, [KEY, offsetMs()]),
    /** Moves the server and every page to `iso`. Forward only while players are online: a page follows a forward jump at once. */
    async set(iso, pages) {
      const seconds = Math.round((Date.parse(iso) - Date.now()) / 1000);
      if (!Number.isFinite(seconds)) throw new Error(`clock: not a time: ${iso}`);
      if (seconds * 1000 < offsetMs()) throw new Error(`clock: ${iso} is behind the clock now; start a new run with --clock for an earlier time`);
      writeFileSync(file, `${seconds}\n`);
      for (const page of pages)
        await page.evaluate(
          ([key, ms]) => {
            localStorage.setItem(key, String(ms));
            window.__e2eClockMs = ms;
          },
          [KEY, seconds * 1000],
        );
      // an online page learns the server's time from its next message
      for (const page of pages)
        await page.waitForFunction((t) => window.__leviNet?.client.status !== "online" || window.__leviNet.remotes.serverNow() >= t, Date.parse(iso), {
          timeout: 120_000,
          polling: 250,
        });
    },
  };
}
