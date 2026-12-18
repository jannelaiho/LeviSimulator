export const ERR_KINDS = ["error", "reject", "gl", "loop"] as const;
export type ErrKind = (typeof ERR_KINDS)[number];
export const ERR_DEVICES = ["desktop", "tablet", "phone", "unknown"] as const;

export const ERR_MSG_MAX = 100;
export const ERR_PER_REQUEST = 3;
export const ERR_PER_LOAD = 5;

export interface ErrReport {
  k: ErrKind;
  h: string;
  m: string;
  b: string;
  d: string;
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

export function topFile(stack: unknown): string {
  if (typeof stack !== "string") return "";
  const m = /([\w.-]+)\.(js|ts|mjs)(?:\?[^:\s)]*)?:\d+:\d+/.exec(stack);
  return m ? `${m[1].replace(/-[\w-]{6,16}$/, "")}.${m[2]}` : "";
}

export function isOwnFile(filename: string, origin: string): boolean {
  return !filename || filename.startsWith(`${origin}/`);
}

export function makeReport(kind: ErrKind, msg: unknown, stack: unknown, build: string, dev: string): ErrReport {
  const m = cleanMsg(msg);
  return {
    k: kind,
    h: hash32(`${kind}|${m}|${topFile(stack)}`),
    m,
    b: /^[\w.-]{1,16}$/.test(build) ? build : "unknown",
    d: (ERR_DEVICES as readonly string[]).includes(dev) ? dev : "unknown",
  };
}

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

export const LOOP_COUNT = 3;
export const LOOP_MS = 60_000;

export function loadLoop(times: number[], now: number): { times: number[]; loop: boolean } {
  const t = [...times.filter((x) => typeof x === "number" && now - x >= 0 && now - x < LOOP_MS), now];
  return t.length >= LOOP_COUNT ? { times: [], loop: true } : { times: t, loop: false };
}

export function countLoad(times: number[], now: number, navType: string): { times: number[]; loop: boolean } {
  return navType === "navigate"
    ? loadLoop(times, now)
    : { times: times.filter((x) => typeof x === "number" && now - x >= 0 && now - x < LOOP_MS), loop: false };
}
