import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { setTimeout as realSleep } from "node:timers/promises";

const KEY = "e2e_clock_ms";
// the room drops a player it has not heard for 90 s, so a long jump goes in steps, with a heartbeat (4 s) heard between them
const STEP_S = 60;
const HEARD_MS = 6000;
// a page learns the server's new time from its next message: up to 8.5 s seen after a step on software WebGL
const SETTLE_MS = 12_000;
const STEPPED_MAX_S = 600;
// a reload lands this long before the time asked for, since nobody knows how long the pages take to come back
const RELOAD_LEAD_S = 120;
const LATE_S = 2;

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

/** The pages' half of tools/run-e2e.sh --clock: `file` holds the whole seconds the local Worker adds to the wall clock. */
export function shiftedClock(file, { now = Date.now, sleep = realSleep } = {}) {
  const offsetS = () => Number(readFileSync(file, "utf8"));
  return {
    install: (context) => context.addInitScript(shiftDate, [KEY, offsetS() * 1000]),
    /**
     * Moves the server and every page to `iso` and returns, at that moment, how many seconds past it they are.
     * Forward only while players are online. `reload` reloads the pages for a long jump.
     */
    async set(iso, pages, reload) {
      const at = Date.parse(iso);
      if (!Number.isFinite(at)) throw new Error(`clock: not a time: ${iso}`);
      let seconds = offsetS();
      const leftMs = () => at - now() - seconds * 1000;
      if (leftMs() < 0) throw new Error(`clock: ${iso} is behind the clock now; start a new run with --clock for an earlier time`);
      if (!reload && leftMs() > STEPPED_MAX_S * 1000)
        throw new Error(`clock: ${Math.ceil(leftMs() / 60_000)} minutes is too far to step through: use clock(${JSON.stringify(iso)}, { reload: true })`);
      // renamed into place: the Worker reads the file at every clock call and must never find it half written
      const write = () => {
        writeFileSync(`${file}.part`, `${seconds}\n`);
        renameSync(`${file}.part`, file);
      };
      const tell = async () => {
        for (const page of pages)
          await page.evaluate(
            ([key, ms]) => {
              localStorage.setItem(key, String(ms));
              window.__e2eClockMs = ms;
            },
            [KEY, seconds * 1000],
          );
      };
      if (reload) {
        seconds += Math.max(0, Math.floor(leftMs() / 1000) - RELOAD_LEAD_S);
        await tell();
        // written while nobody is connected, so the room does not drop players who slept through the jump
        await reload(pages, write);
      }
      // the clock runs on during each wait, so the last step stops short and the clock walks into `iso` by itself
      while (leftMs() >= SETTLE_MS + 1000) {
        seconds += Math.min(STEP_S, Math.floor((leftMs() - SETTLE_MS) / 1000));
        write();
        await tell();
        await sleep(Math.max(0, Math.min(HEARD_MS, leftMs())));
      }
      await sleep(Math.max(0, leftMs()));
      for (const page of pages)
        await page.waitForFunction((t) => window.__leviNet?.client.status !== "online" || window.__leviNet.remotes.serverNow() >= t, at, {
          timeout: 120_000,
          polling: 250,
        });
      const late = Math.max(0, -leftMs() / 1000);
      if (late > LATE_S) console.log(`clock: ended ${late.toFixed(1)} s past ${iso}`);
      return late;
    },
  };
}
