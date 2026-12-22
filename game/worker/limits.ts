export const localTest = (env: unknown): boolean => (env as { FEED_DEBUG?: unknown }).FEED_DEBUG === "1";

const hex4 = (g: string): string => g.padStart(4, "0").toLowerCase();

/** The network an address belongs to: IPv4 as it is, IPv6 by its first 56 bits, since one home or phone has a whole range. */
export function netOf(ip: string | null): string {
  if (!ip) return "local";
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(ip);
  if (mapped) return mapped[1];
  if (!ip.includes(":")) return ip;
  const [head, tail] = ip.split("::");
  const a = head ? head.split(":") : [];
  const b = tail ? tail.split(":") : [];
  const groups = ip.includes("::") ? [...a, ...new Array<string>(Math.max(0, 8 - a.length - b.length)).fill("0"), ...b] : a;
  return `${groups.slice(0, 4).map(hex4).join("").slice(0, 14)}/56`;
}

export const netOfReq = (req: Request): string => netOf(req.headers.get("cf-connecting-ip"));

/** Token buckets by name. When too many are kept, only the one unused for longest is forgotten. */
export class Buckets {
  private readonly map = new Map<string, { tok: number; t: number }>();

  constructor(private readonly max = 5000) {}

  get size(): number {
    return this.map.size;
  }

  /** `cost` 0 asks whether there is anything left without using it. */
  take(id: string, burst: number, refillMs: number, now: number, cost: 0 | 1 = 1): boolean {
    const b = this.map.get(id);
    const tok = b ? Math.min(burst, b.tok + Math.max(0, now - b.t) / refillMs) : burst;
    const ok = tok >= 1;
    this.map.delete(id);
    this.map.set(id, { tok: ok ? tok - cost : tok, t: now });
    if (this.map.size > this.max) for (const oldest of this.map.keys()) return (this.map.delete(oldest), ok);
    return ok;
  }
}

/** The body as text, or null as soon as it is larger than `max` bytes; the rest is never held in memory. */
export async function readCapped(req: Request, max: number): Promise<string | null> {
  if (Number(req.headers.get("content-length") ?? 0) > max) return null;
  if (!req.body) return "";
  const rd = req.body.getReader();
  const dec = new TextDecoder();
  let out = "";
  let n = 0;
  for (;;) {
    const { done, value } = await rd.read();
    if (done) return out + dec.decode();
    n += value.byteLength;
    if (n > max) {
      void rd.cancel().catch(() => {});
      return null;
    }
    out += dec.decode(value, { stream: true });
  }
}

export type Body = { status: 200; body: Record<string, unknown> } | { status: 400 | 413 };

export async function readObject(req: Request, max: number): Promise<Body> {
  try {
    const text = await readCapped(req, max);
    if (text === null) return { status: 413 };
    const body: unknown = JSON.parse(text);
    return body && typeof body === "object" ? { status: 200, body: body as Record<string, unknown> } : { status: 400 };
  } catch {
    return { status: 400 };
  }
}
