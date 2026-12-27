import { netOf } from "./limits";

type Exec = (sql: string, ...args: (string | number)[]) => Record<string, unknown>[];

export const DAY_MS = 24 * 3_600_000;
const PRUNE_MS = 3_600_000;

/**
 * Counts per network that survive the object going to sleep. No address is stored: a network is kept as 16 bits of a
 * salted hash, which tens of thousands of addresses share.
 */
export class Quota {
  private readonly salt: string;
  private pruned = 0;

  constructor(private readonly exec: Exec) {
    exec(
      `CREATE TABLE IF NOT EXISTS quota(kind TEXT NOT NULL, tag TEXT NOT NULL, until INTEGER NOT NULL, n INTEGER NOT NULL, PRIMARY KEY(kind, tag)) WITHOUT ROWID`,
    );
    exec(`CREATE TABLE IF NOT EXISTS quotasalt(id INTEGER PRIMARY KEY, v TEXT NOT NULL)`);
    exec(`INSERT OR IGNORE INTO quotasalt(id, v) VALUES(1, ?)`, crypto.randomUUID());
    this.salt = String(exec(`SELECT v FROM quotasalt WHERE id = 1`)[0].v);
  }

  /** Another `about` gives the same network another tag, so tags cannot be matched with each other. */
  tag(req: Request, about: string): Promise<string> {
    return this.tagOf(netOf(req.headers.get("cf-connecting-ip")), about);
  }

  async tagOf(net: string, about: string): Promise<string> {
    const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${this.salt}|${about}|${net}`)));
    return Array.from(d.slice(0, 2), (x) => x.toString(16).padStart(2, "0")).join("");
  }

  /** Whether one more fits, without counting it. */
  fits(kind: string, tag: string, max: number, now: number): boolean {
    return max === Number.POSITIVE_INFINITY || this.used(kind, tag, now) < max;
  }

  used(kind: string, tag: string, now: number): number {
    return Number(this.exec(`SELECT n FROM quota WHERE kind = ? AND tag = ? AND until > ?`, kind, tag, now)[0]?.n ?? 0);
  }

  count(kind: string, tag: string, now: number): void {
    if (now - this.pruned > PRUNE_MS) {
      this.pruned = now;
      this.exec(`DELETE FROM quota WHERE until <= ?`, now);
    }
    this.exec(
      `INSERT INTO quota(kind, tag, until, n) VALUES(?1, ?2, ?3, 1) ON CONFLICT(kind, tag) DO UPDATE SET
         n = CASE WHEN until > ?4 THEN n + 1 ELSE 1 END, until = CASE WHEN until > ?4 THEN until ELSE excluded.until END`,
      kind,
      tag,
      now + DAY_MS,
      now,
    );
  }

  /** Counts one more, unless `max` were already counted within a day of the first. */
  spend(kind: string, tag: string, max: number, now: number): boolean {
    if (max === Number.POSITIVE_INFINITY) return true;
    if (!this.fits(kind, tag, max, now)) return false;
    this.count(kind, tag, now);
    return true;
  }
}
