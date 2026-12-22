import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { setTimeout as sleep } from "node:timers/promises";

const KEY = "e2e_clock_ms";
// the room drops a player it has not heard for 90 s, so a long jump goes in steps, with a heartbeat (4 s) heard between them
const STEP_S = 60;
const HEARD_MS = 6000;
const STEPPED_MAX_S = 600;

const shiftDate = ([key, start]) => {
  const Real = Date;
  const real = Real.now.bind(Real);
  let kept = null;
  try {
    kept = localStorage.getItem(key);
  } catch {} // about:blank has no storage
  window.__e2eClockMs = Number(kept ?? start);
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
    /** Moves the server and every page to `iso`. Forward only while players are online. `reload` reloads the pages for a long jump. */
    async set(iso, pages, reload) {
      const target = Math.round((Date.parse(iso) - Date.now()) / 1000);
      if (!Number.isFinite(target)) throw new Error(`clock: not a time: ${iso}`);
      if (target * 1000 < offsetMs()) throw new Error(`clock: ${iso} is behind the clock now; start a new run with --clock for an earlier time`);
      let seconds = offsetMs() / 1000;
      if (!reload && target - seconds > STEPPED_MAX_S)
        throw new Error(
          `clock: ${Math.round((target - seconds) / 60)} minutes is too far to step through: use clock(${JSON.stringify(iso)}, { reload: true })`,
        );
      // renamed into place: the Worker reads the file at every clock call and must never find it half written
      const write = (s) => {
        writeFileSync(`${file}.part`, `${s}\n`);
        renameSync(`${file}.part`, file);
      };
      const tell = async (s) => {
        for (const page of pages)
          await page.evaluate(
            ([key, ms]) => {
              localStorage.setItem(key, String(ms));
              window.__e2eClockMs = ms;
            },
            [KEY, s * 1000],
          );
      };
      if (reload) {
        await tell(target);
        // written while nobody is connected, so the room does not drop players who slept through the jump
        await reload(pages, () => write(target));
      } else
        do {
          seconds = Math.min(target, seconds + STEP_S);
          write(seconds);
          await tell(seconds);
          if (seconds < target) await sleep(HEARD_MS);
        } while (seconds < target);
      // an online page learns the server's time from its next message
      for (const page of pages)
        await page.waitForFunction((t) => window.__leviNet?.client.status !== "online" || window.__leviNet.remotes.serverNow() >= t, Date.parse(iso), {
          timeout: 120_000,
          polling: 250,
        });
    },
  };
}
