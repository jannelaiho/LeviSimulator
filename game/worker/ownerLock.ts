import { type Buckets, netOfReq } from "./limits";

const KEY_TRIES = 10;
const KEY_REFILL_MS = 30_000;

export const OWNER_HEADERS: Record<string, string> = {
  "cache-control": "no-store",
  "x-robots-tag": "noindex, nofollow, noarchive",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "x-frame-options": "DENY",
};

async function keyOk(given: string, want: string): Promise<boolean> {
  const enc = new TextEncoder();
  const [a, b] = await Promise.all([crypto.subtle.digest("SHA-256", enc.encode(given)), crypto.subtle.digest("SHA-256", enc.encode(want))]);
  return crypto.subtle.timingSafeEqual(a, b);
}

/** Null when the request carries the key, else the refusal. Only wrong keys use up tries. */
export async function ownerLock(req: Request, key: string, tries: Buckets): Promise<Response | null> {
  const net = netOfReq(req);
  const m = /^Bearer\s+(.+)$/.exec(req.headers.get("authorization") ?? "");
  const right = !!m && (await keyOk(m[1].trim(), key));
  // asked after the wait, so guesses sent all at once are counted too
  if (!tries.take(net, KEY_TRIES, KEY_REFILL_MS, Date.now(), 0)) return new Response("Too many tries", { status: 429, headers: OWNER_HEADERS });
  if (right) return null;
  tries.take(net, KEY_TRIES, KEY_REFILL_MS, Date.now());
  return new Response("Unauthorized", { status: 401, headers: { ...OWNER_HEADERS, "www-authenticate": "Bearer" } });
}
