/**
 * Character backups: ONE global SQLite-backed Durable Object ("Saves", name "global"), like the leaderboards
 * (worker/scores.ts). It keeps the latest compressed save per recovery code and never reads inside it.
 *
 * Storage: saves(id, rev, at, sum, data), meta(k, v)
 *   id    SHA-256 of the code (src/cloudsave/proto.ts cloudId): the table alone restores nothing
 *   rev   counts writes; a write names the rev it was based on and is refused if another device wrote since
 *   at    last write or read (ms); rows untouched for CLOUD_KEEP_MS are deleted
 *   sum   the writer's checksum of what it wrote, answered with every head so a device knows its own write again
 *   data  base64url deflate-raw JSON, the same body as an offline LEVI1 code
 *   meta  "pruned": when old rows were last deleted, kept across restarts so the full scan runs once a day
 *
 * Routes (worker/index.ts forwards /api/save*), the code in the x-save-key header so it stays out of URLs and logs:
 *   GET /api/save[?head=1]   -> GetReply (rev 0 when nothing is stored)
 *   PUT /api/save  PutBody   -> PutReply (stale + the stored head when the write is based on an old rev)
 * Anti-abuse: size cap, writes rate-limited per code and per address, new codes limited per address and refused
 * once the table passes CLOUD_MAX_DB_BYTES (memory-only buckets, like the leaderboards).
 */
import { DurableObject } from "cloudflare:workers";
import {
  CLOUD_IP_NEW_PER_HOUR,
  CLOUD_IP_READ_BURST,
  CLOUD_IP_READ_REFILL_MS,
  CLOUD_IP_WRITE_BURST,
  CLOUD_IP_WRITE_REFILL_MS,
  CLOUD_KEEP_MS,
  CLOUD_KEY_RE,
  CLOUD_MAX_DATA,
  CLOUD_MAX_DB_BYTES,
  CLOUD_WRITE_BURST,
  CLOUD_WRITE_REFILL_MS,
  cleanPutBody,
  cloudId,
  decidePut,
  type CloudHead,
  type GetReply,
  type PutReply,
} from "../src/cloudsave/proto";

const HOUR = 3_600_000;

/**
 * The local test worker (`wrangler dev --var FEED_DEBUG:1`, never set in production; worker/feedLimits.ts) lifts the
 * per-address and per-code limits: every player of a test run shares one address and backs up as it starts.
 */
const localTest = (env: unknown): boolean => (env as { FEED_DEBUG?: unknown }).FEED_DEBUG === "1";
const PRUNE_EVERY_MS = 24 * HOUR;

const json = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const err = (status: number, error: string) => json({ error }, status);

type Row = Record<string, SqlStorageValue>;
interface Bucket {
  tok: number;
  t: number;
}

export class Saves extends DurableObject<Env> {
  private sql: SqlStorage;
  private keyRate = new Map<string, Bucket>();
  private ipWrite = new Map<string, Bucket>();
  private ipRead = new Map<string, Bucket>();
  private ipNew = new Map<string, Bucket>();
  private pruned = 0;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS saves(id TEXT PRIMARY KEY, rev INTEGER NOT NULL, at INTEGER NOT NULL, sum TEXT NOT NULL, data TEXT NOT NULL)`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, v INTEGER NOT NULL)`);
    // the object sleeps between players: an in-memory time alone would scan every row after each wake
    this.pruned = Number(this.sql.exec<Row>(`SELECT v FROM meta WHERE k = 'pruned'`).toArray()[0]?.v ?? 0);
  }

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname !== "/api/save") return err(404, "Not found");
    const key = req.headers.get("x-save-key") ?? "";
    if (!CLOUD_KEY_RE.test(key)) return err(400, "Bad code");
    const ip = req.headers.get("cf-connecting-ip") ?? "local";
    const now = Date.now();
    if (req.method === "GET") {
      if (!this.take(this.ipRead, ip, CLOUD_IP_READ_BURST, CLOUD_IP_READ_REFILL_MS, now)) return err(429, "Slow down a little.");
      return this.read(await cloudId(key), url.searchParams.get("head") === "1", now);
    }
    if (req.method === "PUT") return this.write(req, key, ip, now);
    return err(405, "Method not allowed");
  }

  private head(id: string): CloudHead | null {
    const r = this.sql.exec<Row>(`SELECT rev, at, sum FROM saves WHERE id = ?`, id).toArray()[0];
    return r ? { rev: Number(r.rev), at: Number(r.at), sum: String(r.sum) } : null;
  }

  private read(id: string, headOnly: boolean, now: number): Response {
    const r = this.sql
      .exec<Row>(headOnly ? `SELECT rev, at, sum FROM saves WHERE id = ?` : `SELECT rev, at, sum, data FROM saves WHERE id = ?`, id)
      .toArray()[0];
    if (!r) return json({ rev: 0, at: 0 } satisfies GetReply);
    // a full read (a restore) counts as use, so a code kept in a drawer and restored yearly is not pruned
    if (!headOnly && now - Number(r.at) > HOUR) this.sql.exec(`UPDATE saves SET at = ? WHERE id = ?`, now, id);
    const out: GetReply = { rev: Number(r.rev), at: Number(r.at), sum: String(r.sum) };
    if (!headOnly) out.data = String(r.data);
    return json(out);
  }

  private async write(req: Request, key: string, ip: string, now: number): Promise<Response> {
    if (Number(req.headers.get("content-length") ?? 0) > CLOUD_MAX_DATA + 200) return err(413, "That save is too large.");
    if (!this.take(this.keyRate, key, CLOUD_WRITE_BURST, CLOUD_WRITE_REFILL_MS, now)) return err(429, "Saving too often.");
    if (!this.take(this.ipWrite, ip, CLOUD_IP_WRITE_BURST, CLOUD_IP_WRITE_REFILL_MS, now)) return err(429, "Lots of saves from your network.");
    let body: ReturnType<typeof cleanPutBody>;
    try {
      const text = await req.text();
      if (text.length > CLOUD_MAX_DATA + 200) return err(413, "That save is too large.");
      body = cleanPutBody(JSON.parse(text));
    } catch {
      return err(400, "Bad request");
    }
    if (!body) return err(400, "Bad request");
    const id = await cloudId(key);
    const row = this.head(id);
    if (!row) {
      if (!this.take(this.ipNew, ip, CLOUD_IP_NEW_PER_HOUR, HOUR / CLOUD_IP_NEW_PER_HOUR, now)) return err(429, "Lots of new characters from your network.");
      if (this.ctx.storage.sql.databaseSize > CLOUD_MAX_DB_BYTES) return err(507, "Backups are full right now.");
    }
    const d = decidePut(row, body.base);
    if (!d.ok) return json({ ...d.head, stale: true } satisfies PutReply);
    this.sql.exec(
      `INSERT INTO saves(id, rev, at, sum, data) VALUES(?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET rev = excluded.rev, at = excluded.at, sum = excluded.sum, data = excluded.data`,
      id,
      d.rev,
      now,
      body.sum,
      body.data,
    );
    this.prune(now);
    return json({ rev: d.rev, at: now, sum: body.sum } satisfies PutReply);
  }

  private prune(now: number): void {
    if (now - this.pruned < PRUNE_EVERY_MS) return;
    this.pruned = now;
    this.sql.exec(`INSERT INTO meta(k, v) VALUES('pruned', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v`, now);
    this.sql.exec(`DELETE FROM saves WHERE at < ?`, now - CLOUD_KEEP_MS);
  }

  private take(map: Map<string, Bucket>, id: string, burst: number, refill: number, now: number): boolean {
    if (localTest(this.env)) return true;
    const b = map.get(id) ?? { tok: burst, t: now };
    b.tok = Math.min(burst, b.tok + Math.max(0, now - b.t) / refill);
    b.t = now;
    map.set(id, b);
    if (map.size > 5000) map.clear();
    if (b.tok < 1) return false;
    b.tok -= 1;
    return true;
  }
}
