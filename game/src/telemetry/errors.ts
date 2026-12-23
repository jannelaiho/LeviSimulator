export const ERR_KINDS = ["error", "reject", "gl", "loop", "start", "shader", "room", "died", "caught"] as const;
export type ErrKind = (typeof ERR_KINDS)[number];
export const ERR_DEVICES = ["desktop", "tablet", "phone", "unknown"] as const;

export const ERR_MSG_MAX = 160;
export const ERR_PER_REQUEST = 3;
export const ERR_PER_LOAD = 5;
export const CAUGHT_PER_LOAD = 3;
const AT_FRAMES = 3;
const AT_RE = /^[\w.-]+:\d+:\d+(<[\w.-]+:\d+:\d+){0,2}$/;
const AT_MAX = 200;

export interface ErrReport {
  k: ErrKind;
  h: string;
  m: string;
  b: string;
  d: string;
  /** where it broke in the built files, innermost first: "app-Ab12Cd34.js:3:1200<sim-..." (tools/where.mjs finds the line) */
  p?: string;
}

export function hash32(s: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

// drops personal and place data, keeps what broke
export function cleanMsg(m: unknown): string {
  const s = typeof m === "string" ? m : m instanceof Error ? m.message : "";
  return (
    s
      .replace(/https?:\/\/[^\s/]+\/assets\/([\w.-]+?)-[\w-]{8}\.(js|css|bin|glb)\b/gi, "$1.$2")
      // a quoted text can hold quotes itself and be cut short, so all from the first to the last quote goes, and with an odd one all the rest
      .replace(/".*$/s, (t) => (t.split('"').length % 2 ? `<q>${t.slice(t.lastIndexOf('"') + 1)}` : "<q>"))
      .replace(/`.*`|(?<!\w)'.*'(?!\w)/gs, "<q>")
      .replace(/https?:\/\/\S+/gi, "<url>")
      .replace(/[?&]\w+=\S*/g, "")
      .replace(/\b[0-9a-f]{8,}\b/gi, "<id>")
      .replace(/\d{3,}/g, "<n>")
      .split("")
      .map((c) => (c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127 ? " " : c))
      .join("")
      .replace(/ +/g, " ")
      .trim()
      .slice(0, ERR_MSG_MAX)
  );
}

export function topFile(stack: unknown): string {
  if (typeof stack !== "string") return "";
  const m = /([\w.-]+)\.(js|ts|mjs)(?:\?[^:\s)]*)?:\d+:\d+/.exec(stack);
  return m ? `${m[1].replace(/-[\w-]{8}$/, "")}.${m[2]}` : "";
}

export function placesIn(stack: unknown): string {
  if (typeof stack !== "string") return "";
  return [...stack.matchAll(/\/assets\/([\w.-]+\.js:\d+:\d+)/g)]
    .slice(0, AT_FRAMES)
    .map((m) => m[1])
    .join("<");
}

const cleanPlaces = (p: unknown): string => (typeof p === "string" && p.length <= AT_MAX && AT_RE.test(p) ? p : "");

export function isOwnFile(filename: string, origin: string): boolean {
  return !filename || filename.startsWith(`${origin}/`);
}

export function makeReport(kind: ErrKind, msg: unknown, stack: unknown, build: string, dev: string): ErrReport {
  const m = cleanMsg(msg);
  const p = cleanPlaces(placesIn(stack));
  return {
    k: kind,
    h: hash32(`${kind}|${m}|${topFile(stack)}`),
    m,
    b: /^[\w.-]{1,16}$/.test(build) ? build : "unknown",
    d: (ERR_DEVICES as readonly string[]).includes(dev) ? dev : "unknown",
    ...(p && { p }),
  };
}

export function parseErrors(body: unknown): ErrReport[] {
  const x = (body as { x?: unknown } | null)?.x;
  if (!Array.isArray(x)) return [];
  const out: ErrReport[] = [];
  for (const r of x.slice(0, ERR_PER_REQUEST)) {
    if (!r || typeof r !== "object") continue;
    const { k, m, b, d, p } = r as Record<string, unknown>;
    const at = cleanPlaces(p);
    // the page's inline script, which sends "start", has no hash of its own
    const h = (r as { h?: unknown }).h ?? (k === "start" ? hash32(`start|${cleanMsg(m)}`) : null);
    if (!(ERR_KINDS as readonly string[]).includes(k as string) || typeof h !== "string" || !/^[0-9a-f]{8}$/.test(h)) continue;
    out.push({
      k: k as ErrKind,
      h,
      m: cleanMsg(m),
      b: typeof b === "string" && /^[\w.-]{1,16}$/.test(b) ? b : "unknown",
      d: (ERR_DEVICES as readonly string[]).includes(d as string) ? (d as string) : "unknown",
      ...(at && { p: at }),
    });
  }
  return out;
}

export const LOOP_COUNT = 3;
export const LOOP_MS = 60_000;

export function loadLoop(times: number[], now: number): { times: number[]; loop: boolean } {
  const t = [...times.filter((x) => typeof x === "number" && now - x >= 0 && now - x < LOOP_MS), now];
  return t.length >= LOOP_COUNT ? { times: [], loop: true } : { times: t, loop: false };
}

export function countLoad(times: number[], now: number, prevFinished: boolean): { times: number[]; loop: boolean } {
  return prevFinished ? { times: [], loop: false } : loadLoop(times, now);
}
