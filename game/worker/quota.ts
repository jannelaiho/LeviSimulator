import { netOf } from "./limits";

type Exec = (sql: string, ...args: (string | number)[]) => Record<string, unknown>[];

export const DAY_MS = 24 * 3_600_000;
const PRUNE_MS = 3_600_000;

/**
 * Counts per network that survive the object going to sleep. No address is stored: a network is kept as 16 bits of a
 * salted hash, which tens of thousands of addresses share, and only until its count runs out.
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
  async tag(req: Request, about: string): Promise<string> {
    const net = netOf(req.headers.get("cf-connecting-ip"));
    const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${this.salt}|${about}|${net}`)));
    return Array.from(d.slice(0, 2), (x) => x.toString(16).padStart(2, "0")).join("");
  }

  /** Counts one more, unless `max` were already counted within `windowMs` of the first. */
  spend(kind: string, tag: string, max: number, now: number, windowMs = DAY_MS): boolean {
    if (max === Number.POSITIVE_INFINITY) return true;
    if (now - this.pruned > PRUNE_MS) {
      this.pruned = now;
      this.exec(`DELETE FROM quota WHERE until <= ?`, now);
    }
    const row = this.exec(`SELECT until, n FROM quota WHERE kind = ? AND tag = ? AND until > ?`, kind, tag, now)[0];
    if (row && Number(row.n) >= max) return false;
    if (row) this.exec(`UPDATE quota SET n = n + 1 WHERE kind = ? AND tag = ?`, kind, tag);
    else this.exec(`INSERT OR REPLACE INTO quota(kind, tag, until, n) VALUES(?, ?, ?, 1)`, kind, tag, now + windowMs);
    return true;
  }
}
