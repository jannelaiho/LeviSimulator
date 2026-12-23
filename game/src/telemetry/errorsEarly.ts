import { PHONE, TOUCH } from "../ui/device";
import { statsOptOut } from "./optout";
import { BUILD } from "./build";
import { CAUGHT_PER_LOAD, ERR_PER_LOAD, countLoad, isOwnFile, makeReport, type ErrKind } from "./errors";
import { reportTo } from "./report";

const LOOP_KEY = "levisim.loads.v2";
const OK_KEY = "levisim.loadok";

export function markWorldLoaded(): void {
  try {
    sessionStorage.setItem(OK_KEY, "1");
  } catch {}
}

const FOREIGN = /-extension:\/\//;

const named = (e: Error): string => (e.name && e.name !== "Error" ? `${e.name}: ${e.message}` : e.message);

declare global {
  interface Window {
    faultsWatched?: boolean;
  }
}

function start(): void {
  window.faultsWatched = true;
  const debugOn = import.meta.env.DEV || location.search.includes("debug");
  if (statsOptOut() || debugOn || /^(localhost|127\.|\[::1\])/.test(location.hostname)) return;
  const dev = PHONE ? "phone" : TOUCH ? "tablet" : "desktop";
  const seen = new Set<string>();
  const counts = { hard: 0, caught: 0 };
  const send = (kind: ErrKind, msg: unknown, stack?: unknown): void => {
    const sort = kind === "caught" ? "caught" : "hard";
    if (counts[sort] >= (kind === "caught" ? CAUGHT_PER_LOAD : ERR_PER_LOAD)) return;
    try {
      const r = makeReport(kind, msg, stack, BUILD, dev);
      if (seen.has(r.h)) return;
      seen.add(r.h);
      counts[sort]++;
      navigator.sendBeacon("/api/ev", new Blob([JSON.stringify({ x: [r] })], { type: "text/plain" }));
    } catch {}
  };
  reportTo(send);
  const told = new WeakSet<Error>();
  // what the game catches and carries on from goes to the console with its error, so that is where to hear of it
  for (const level of ["error", "warn"] as const) {
    const write = console[level];
    console[level] = (...said: unknown[]): void => {
      write.apply(console, said);
      const err = said.find((x) => x instanceof Error);
      if (!err || told.has(err) || FOREIGN.test(err.stack ?? "")) return;
      told.add(err);
      send("caught", `${typeof said[0] === "string" ? said[0] : ""} ${named(err)}`, err.stack);
    };
  }
  window.addEventListener("error", (e) => {
    if (!e.message || e.message === "Script error." || !isOwnFile(e.filename, location.origin)) return;
    send("error", e.message, e.error?.stack ?? `${e.filename}:${e.lineno}:${e.colno}`);
  });
  window.addEventListener("unhandledrejection", (e) => {
    const why = e.reason as { message?: unknown; stack?: unknown } | string | undefined;
    const stack = typeof why === "object" ? why?.stack : "";
    if (typeof stack === "string" && FOREIGN.test(stack)) return;
    send("reject", why instanceof Error ? named(why) : typeof why === "string" ? why : (why?.message ?? "rejected"), stack);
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
