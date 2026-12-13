/** Anonymous client error reports (src/telemetry/errors.ts): script errors, rejected promises, WebGL loss, reload loops. */
import { defineFeature } from "../features/context";
import { PHONE, TOUCH } from "../ui/device";
import { statsOptOut } from "./optout";
import { ERR_PER_LOAD, loadLoop, makeReport, type ErrKind, type ErrReport } from "./errors";

const LOOP_KEY = "levisim.loads.v1";

export default defineFeature("errors", {
  mount(ctx) {
    if (statsOptOut() || ctx.debugOn || /^(localhost|127\.|\[::1\])/.test(location.hostname)) return;
    const build = /\/assets\/[a-z]+-([\w-]{6,16})\.js$/i.exec(new URL(import.meta.url).pathname)?.[1] ?? "dev";
    const dev = PHONE ? "phone" : TOUCH ? "tablet" : "desktop";
    const seen = new Set<string>();
    const send = (kind: ErrKind, msg: unknown, stack?: unknown): void => {
      try {
        const r: ErrReport = makeReport(kind, msg, stack, build, dev);
        if (seen.has(r.h) || seen.size >= ERR_PER_LOAD) return;
        seen.add(r.h);
        navigator.sendBeacon("/api/ev", new Blob([JSON.stringify({ x: [r] })], { type: "text/plain" }));
      } catch {
        /* reporting never matters to play */
      }
    };
    window.addEventListener("error", (e) => {
      // a failed <img>/<script> load has no message, and a cross-origin script or extension says only "Script error.": nothing to report
      if (e.message && e.message !== "Script error.") send("error", e.message, e.error?.stack ?? `${e.filename}:${e.lineno}:${e.colno}`);
    });
    window.addEventListener("unhandledrejection", (e) => {
      const why = e.reason as { message?: unknown; stack?: unknown } | string | undefined;
      send("reject", typeof why === "string" ? why : (why?.message ?? "rejected"), typeof why === "object" ? why?.stack : "");
    });
    // context loss fires on the canvas and doesn't bubble: the capture phase on window still sees it
    window.addEventListener("webglcontextlost", () => send("gl", "webgl context lost"), true);
    try {
      const l = loadLoop(JSON.parse(localStorage.getItem(LOOP_KEY) ?? "[]") as number[], Date.now());
      localStorage.setItem(LOOP_KEY, JSON.stringify(l.times));
      if (l.loop) send("loop", "page reloaded 3 times within a minute");
    } catch {
      /* private mode: no loop detection */
    }
  },
});
