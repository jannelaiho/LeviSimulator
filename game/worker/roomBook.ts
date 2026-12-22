import { DEFAULT_ROOM } from "../src/net/protocol";
import { Buckets } from "./limits";

type Exec = (sql: string, ...args: (string | number)[]) => Record<string, unknown>[];

const KEEP_MS = 2 * 3_600_000;
const STAMP_MS = 20 * 60_000;
const NEW_BURST = 8;
const NEW_REFILL_MS = 10 * 60_000;
export const ROOMS_TOLD = 20;

/** The rooms somebody has lately looked at the feed or the boards from: they hear the news. */
export class RoomBook {
  private readonly at = new Map<string, number>();
  private readonly fresh = new Buckets();

  constructor(
    private readonly exec: Exec,
    private readonly free = false,
  ) {
    exec(`CREATE TABLE IF NOT EXISTS rooms(name TEXT PRIMARY KEY, t INTEGER NOT NULL)`);
  }

  seen(room: string, net: string, now: number): void {
    if (now - (this.at.get(room) ?? Number.NEGATIVE_INFINITY) < STAMP_MS) return;
    const row = this.exec(`SELECT t FROM rooms WHERE name = ?`, room)[0];
    if (!row && !this.free && !this.fresh.take(net, NEW_BURST, NEW_REFILL_MS, now)) return;
    if (this.at.size > 1000) this.at.clear();
    if (row && now - Number(row.t) < STAMP_MS) return void this.at.set(room, Number(row.t));
    this.at.set(room, now);
    this.exec(`INSERT INTO rooms(name, t) VALUES(?, ?) ON CONFLICT(name) DO UPDATE SET t = excluded.t`, room, now);
    if (!row) this.exec(`DELETE FROM rooms WHERE t <= ?`, now - KEEP_MS);
  }

  told(now: number, own = ""): string[] {
    const names = this.exec(`SELECT name FROM rooms WHERE t > ? ORDER BY name = ? DESC, t DESC LIMIT ?`, now - KEEP_MS, DEFAULT_ROOM, ROOMS_TOLD).map((r) =>
      String(r.name),
    );
    return own ? [own, ...names.filter((n) => n !== own)].slice(0, ROOMS_TOLD) : names;
  }
}
