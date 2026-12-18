import { PHONE, TOUCH } from "../ui/device";
import { statsOptOut } from "./optout";
import { ERR_PER_LOAD, countLoad, isOwnFile, makeReport, type ErrKind } from "./errors";

const LOOP_KEY = "levisim.loads.v2";
const OK_KEY = "levisim.loadok";

export function markWorldLoaded(): void {
  try {
    sessionStorage.setItem(OK_KEY, "1");
  } catch {}
}

function start(): void {
  const debugOn = import.meta.env.DEV || location.search.includes("debug");
  if (statsOptOut() || debugOn || /^(localhost|127\.|\[::1\])/.test(location.hostname)) return;
  const build = /\/assets\/[a-z]+-([\w-]{6,16})\.js$/i.exec(new URL(import.meta.url).pathname)?.[1] ?? "dev";
  const dev = PHONE ? "phone" : TOUCH ? "tablet" : "desktop";
  const seen = new Set<string>();
  const send = (kind: ErrKind, msg: unknown, stack?: unknown): void => {
    if (seen.size >= ERR_PER_LOAD) return;
    try {
      const r = makeReport(kind, msg, stack, build, dev);
      if (seen.has(r.h)) return;
      seen.add(r.h);
      navigator.sendBeacon("/api/ev", new Blob([JSON.stringify({ x: [r] })], { type: "text/plain" }));
    } catch {}
  };
  window.addEventListener("error", (e) => {
    if (!e.message || e.message === "Script error." || !isOwnFile(e.filename, location.origin)) return;
    send("error", e.message, e.error?.stack ?? `${e.filename}:${e.lineno}:${e.colno}`);
  });
  window.addEventListener("unhandledrejection", (e) => {
    const why = e.reason as { message?: unknown; stack?: unknown } | string | undefined;
    const stack = typeof why === "object" ? why?.stack : "";
    if (typeof stack === "string" && /-extension:\/\//.test(stack)) return;
    send("reject", typeof why === "string" ? why : (why?.message ?? "rejected"), stack);
  });
  window.addEventListener("webglcontextlost", () => send("gl", "webgl context lost"), true);
  try {
    const finished = sessionStorage.getItem(OK_KEY) === "1";
    sessionStorage.removeItem(OK_KEY);
    const l = countLoad(JSON.parse(sessionStorage.getItem(LOOP_KEY) ?? "[]") as number[], Date.now(), finished);
    sessionStorage.setItem(LOOP_KEY, JSON.stringify(l.times));
    if (l.loop) send("loop", "page reloaded 3 times within a minute");
  } catch {}
}

start();
