const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
export const CLOUD_KEY_LEN = 20;
export const CLOUD_KEY_RE = /^[0-9A-HJKMNP-TV-Z]{20}$/;
export const CLOUD_PREFIX = "LEVI-";

export const CLOUD_MAX_DATA = 300_000;
export const CLOUD_WRITE_REFILL_MS = 20_000;
export const CLOUD_WRITE_BURST = 3;
export const CLOUD_IP_WRITE_BURST = 30;
export const CLOUD_IP_WRITE_REFILL_MS = 10_000;
export const CLOUD_IP_READ_BURST = 60;
export const CLOUD_IP_READ_REFILL_MS = 2_000;
export const CLOUD_IP_NEW_PER_HOUR = 10;
export const CLOUD_KEEP_MS = 400 * 24 * 3_600_000;
/** new backups stop here: the free plan ends an object at 1 GB, and those already kept must still be able to grow and be written */
export const CLOUD_MAX_DB_BYTES = 800_000_000;

export function newCloudKey(random: Uint8Array): string {
  let s = "";
  for (let i = 0; i < CLOUD_KEY_LEN; i++) s += ALPHABET[random[i] & 31];
  return s;
}

export function cleanCloudKey(input: unknown): string | null {
  if (typeof input !== "string" || input.length > 80) return null;
  let s = input.toUpperCase().replace(/[\s-]+/g, "");
  if (s.startsWith("LEVI")) s = s.slice(4);
  s = s.replace(/O/g, "0").replace(/[IL]/g, "1");
  return CLOUD_KEY_RE.test(s) ? s : null;
}

export function showCloudKey(key: string): string {
  return CLOUD_PREFIX + (key.match(/.{1,5}/g) ?? []).join("-");
}

export interface CloudHead {
  rev: number;
  at: number;
  sum?: string;
}

export type PutDecision = { ok: true; rev: number } | { ok: false; head: CloudHead };

export function decidePut(row: CloudHead | null, base: number): PutDecision {
  if (!row) return { ok: true, rev: Math.max(0, base) + 1 };
  if (row.rev !== base) return { ok: false, head: row };
  return { ok: true, rev: row.rev + 1 };
}

export interface PutBody {
  base: number;
  data: string;
  sum: string;
}

export const SENT_KEEP = 16;
export const OLD_CODES_KEEP = 3;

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
