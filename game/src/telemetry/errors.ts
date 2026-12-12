/**
 * Anonymous client error reports: what broke, how often, on which build and device class. A report is a fixed shape
 * (kind, 8-hex hash, short cleaned message, build id, device class); URLs, long ids and numbers are removed from the
 * message so nothing a player typed or a room name in an address can travel with it. Plain TS with no DOM, so the
 * Node test loads it; the worker validates with the same parseErrors.
 */

export const ERR_KINDS = ["error", "reject", "gl", "loop"] as const;
export type ErrKind = (typeof ERR_KINDS)[number];
export const ERR_DEVICES = ["desktop", "tablet", "phone", "unknown"] as const;

export const ERR_MSG_MAX = 100;
export const ERR_PER_REQUEST = 3;
/** most distinct reports one page load sends */
export const ERR_PER_LOAD = 5;

export interface ErrReport {
  k: ErrKind;
  h: string;
  m: string;
  b: string;
  d: string;
}

/** FNV-1a, 8 hex digits */
export function hash32(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

/** drop what could identify a person or a place, keep what says what broke */
export function cleanMsg(m: unknown): string {
  const s = typeof m === "string" ? m : m instanceof Error ? m.message : "";
  return s
    .replace(/"[^"]*"|'[^']*'|`[^`]*`/g, "<q>")
    .replace(/https?:\/\/\S+/gi, "<url>")
    .replace(/[?&]\w+=\S*/g, "")
    .replace(/\b[0-9a-f]{8,}\b/gi, "<id>")
    .replace(/\d{3,}/g, "<n>")
    .split("")
    .map((c) => (c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127 ? " " : c))
    .join("")
    .replace(/ +/g, " ")
    .trim()
    .slice(0, ERR_MSG_MAX);
}

/** "file.js:line:col" of the first stack frame, or "" */
export function topFrame(stack: unknown): string {
  if (typeof stack !== "string") return "";
  const m = /([\w.-]+\.(?:js|ts|mjs))(?:\?[^:\s)]*)?:(\d+):(\d+)/.exec(stack);
  return m ? `${m[1]}:${m[2]}:${m[3]}` : "";
}

export function makeReport(kind: ErrKind, msg: unknown, stack: unknown, build: string, dev: string): ErrReport {
  const m = cleanMsg(msg);
  return {
    k: kind,
    h: hash32(`${kind}|${m}|${topFrame(stack)}`),
    m,
    b: /^[\w.-]{1,16}$/.test(build) ? build : "unknown",
    d: (ERR_DEVICES as readonly string[]).includes(dev) ? dev : "unknown",
  };
}

/** worker side: keep only well-formed reports, at most ERR_PER_REQUEST, with everything re-cleaned */
export function parseErrors(body: unknown): ErrReport[] {
  const x = (body as { x?: unknown } | null)?.x;
  if (!Array.isArray(x)) return [];
  const out: ErrReport[] = [];
  for (const r of x.slice(0, ERR_PER_REQUEST)) {
    if (!r || typeof r !== "object") continue;
    const { k, h, m, b, d } = r as Record<string, unknown>;
    if (!(ERR_KINDS as readonly string[]).includes(k as string) || typeof h !== "string" || !/^[0-9a-f]{8}$/.test(h)) continue;
    out.push({
      k: k as ErrKind,
      h,
      m: cleanMsg(m),
      b: typeof b === "string" && /^[\w.-]{1,16}$/.test(b) ? b : "unknown",
      d: (ERR_DEVICES as readonly string[]).includes(d as string) ? (d as string) : "unknown",
    });
  }
  return out;
}

/** page loads within LOOP_MS of each other that count as a reload loop */
export const LOOP_COUNT = 3;
export const LOOP_MS = 60_000;

/** records this load and returns true when it is the LOOP_COUNT-th within LOOP_MS (the list is cleared then) */
export function loadLoop(times: number[], now: number): { times: number[]; loop: boolean } {
  const t = [...times.filter((x) => typeof x === "number" && now - x >= 0 && now - x < LOOP_MS), now];
  return t.length >= LOOP_COUNT ? { times: [], loop: true } : { times: t, loop: false };
}
