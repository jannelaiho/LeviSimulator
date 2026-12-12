/**
 * The character backup's rules, shared by the client (src/cloudsave) and the server (worker/saves.ts): the short
 * recovery code's format, the size and rate limits, and the server's decision for a write. Pure: no DOM, no storage.
 *
 * A recovery code is "LEVI-" and 20 Crockford base32 characters (100 random bits) in groups of five. The server sees
 * the 20 characters in a header and stores only a hash of them, so its table holds nothing that restores a character.
 */

/** Crockford's base32: no I, L, O or U, so a code read aloud or typed on a phone has nothing to mix up. */
const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
export const CLOUD_KEY_LEN = 20;
export const CLOUD_KEY_RE = /^[0-9A-HJKMNP-TV-Z]{20}$/;
export const CLOUD_PREFIX = "LEVI-";

/** Largest stored payload, in characters of base64url (a long trip's save compresses to a few tens of kB). */
export const CLOUD_MAX_DATA = 300_000;
/** One code may write at most this often on average (ms), with a small burst for a hidden page right after a save. */
export const CLOUD_WRITE_REFILL_MS = 20_000;
export const CLOUD_WRITE_BURST = 3;
/** Per network address: writes and reads, and how many new codes it may start in an hour. */
export const CLOUD_IP_WRITE_BURST = 30;
export const CLOUD_IP_WRITE_REFILL_MS = 10_000;
export const CLOUD_IP_READ_BURST = 60;
export const CLOUD_IP_READ_REFILL_MS = 2_000;
export const CLOUD_IP_NEW_PER_HOUR = 10;
/** A backup nobody has written or read for this long is deleted (ms). */
export const CLOUD_KEEP_MS = 400 * 24 * 3_600_000;
/** New codes are refused once the table is this large (bytes), well inside the free plan's storage. */
export const CLOUD_MAX_DB_BYTES = 1_000_000_000;

/** A fresh code from 20 random bytes (crypto.getRandomValues), five bits of each used. */
export function newCloudKey(random: Uint8Array): string {
  let s = "";
  for (let i = 0; i < CLOUD_KEY_LEN; i++) s += ALPHABET[random[i] & 31];
  return s;
}

/**
 * What the player typed or pasted, as the 20 code characters, or null. Case, spaces, dashes and the "LEVI" prefix are
 * forgiven, and so are the letters Crockford's alphabet leaves out for their look-alikes (O for 0, I and L for 1).
 */
export function cleanCloudKey(input: unknown): string | null {
  if (typeof input !== "string" || input.length > 80) return null;
  let s = input.toUpperCase().replace(/[\s-]+/g, "");
  if (s.startsWith("LEVI")) s = s.slice(4);
  s = s.replace(/O/g, "0").replace(/[IL]/g, "1");
  return CLOUD_KEY_RE.test(s) ? s : null;
}

/** The code as shown to the player: LEVI-XXXXX-XXXXX-XXXXX-XXXXX */
export function showCloudKey(key: string): string {
  return CLOUD_PREFIX + (key.match(/.{1,5}/g) ?? []).join("-");
}

/** The row the server keeps for one code, as far as a write's decision needs it. */
export interface CloudHead {
  rev: number;
  /** when it was last written (ms) */
  at: number;
  /**
   * the writer's checksum of what it wrote (see PutBody.sum): a device whose reply to a write got lost (the page closed
   * after a keepalive backup, a timeout) recognises its own write by it instead of taking it for another device's
   */
  sum?: string;
}

export type PutDecision = { ok: true; rev: number } | { ok: false; head: CloudHead };

/**
 * Whether a write based on revision `base` may replace the stored backup. Only a writer that has seen the stored
 * revision may replace it, so progress made on another device is never overwritten unseen. A code with no row (never
 * written, or deleted after a long rest) takes any write.
 */
export function decidePut(row: CloudHead | null, base: number): PutDecision {
  if (!row) return { ok: true, rev: Math.max(0, base) + 1 };
  if (row.rev !== base) return { ok: false, head: row };
  return { ok: true, rev: row.rev + 1 };
}

/** A write's body. */
export interface PutBody {
  base: number;
  data: string;
  /** the writer's checksum of the save, name and look in data (src/cloudsave/sync.ts), 32 hex characters */
  sum: string;
}

/** unanswered writes a device remembers: more than a phone fails in a row between two answered ones */
export const SENT_KEEP = 16;

/**
 * The unanswered writes to remember after sending `sum`. They all name the same base revision, so only the first to
 * reach the server can land: a long outage keeps the oldest and replaces only the newest when the list is full.
 */
export function keepSent(sent: readonly string[], sum: string): string[] {
  if (sent.includes(sum)) return [...sent];
  return sent.length < SENT_KEEP ? [...sent, sum] : [...sent.slice(0, SENT_KEEP - 1), sum];
}

export function cleanPutBody(x: unknown): PutBody | null {
  if (!x || typeof x !== "object") return null;
  const o = x as Record<string, unknown>;
  const base = o.base;
  const data = o.data;
  const sum = o.sum;
  if (typeof base !== "number" || !Number.isInteger(base) || base < 0 || base > 1e9) return null;
  if (typeof data !== "string" || !data.length || data.length > CLOUD_MAX_DATA || !/^[A-Za-z0-9_-]+$/.test(data)) return null;
  if (typeof sum !== "string" || !/^[0-9a-f]{32}$/.test(sum)) return null;
  return { base, data, sum };
}

/**
 * The replies, both 200 for every expected outcome (a browser logs any other status as an error): GET answers the
 * stored head and, unless ?head=1, the data, or rev 0 when nothing is stored; PUT answers the new head, or the stored
 * one with stale set when the write was refused for being based on an old revision.
 */
export interface GetReply extends CloudHead {
  data?: string;
}
export interface PutReply extends CloudHead {
  stale?: true;
}

export async function cloudId(key: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`levi-save:${key}`)));
  return Array.from(d.slice(0, 16), (x) => x.toString(16).padStart(2, "0")).join("");
}
