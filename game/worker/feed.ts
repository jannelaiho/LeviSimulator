/**
 * (feed) Frostagram feed: ONE global SQLite-backed Durable Object ("Feed", name "global") for all rooms.
 *
 * Why global: rooms are small (≤ 40) and usually just sirkka-1; a per-room feed would be empty most of the
 * time and would split when the room overflows. Uploads are HTTP (not the game socket: MAX_MSG_BYTES is 1 KB
 * and 60 KB frames would stall state batches), images are plain cacheable GETs. Live "new post" / "liked"
 * pushes go to the Room DOs that recently used the feed (rooms table), which broadcast ["F", …] on their sockets.
 *
 * Routes (worker/index.ts forwards /api/feed*):
 *   GET    /api/feed?before=<id>&n=<≤20>   newest first, JSON { posts: FeedPost[], more }
 *   GET    /api/feed/<id>.jpg              the JPEG, Cache-Control public 1 day
 *   POST   /api/feed?room=<room>           JSON { img: base64 JPEG, cap, nick, col, filter, place, gtime, tags?, ft? } -> { post }
 *                                         tags: nicks of players in the author's room right now, ft: the author's feed token
 *                                         (Welcome.ft); both checked with that Room DO
 *   POST   /api/feed/<id>/like?room=       toggle my like -> { liked, likes }
 *   POST   /api/feed/<id>/flag             JSON { kind: "hide" | "report" } -> { ok, hidden }
 *   DELETE /api/feed/<id>                  my own post
 *   POST   /api/feed/debug/fill?n=         only with the FEED_DEBUG=1 var (wrangler dev --var FEED_DEBUG:1)
 * Every request carries X-Feed-Key (random per browser); only SHA-256(key) is stored ("who").
 * A new post is pushed as ["p", id, nick, tags, quiet]: tags only to the author's room (a nick is unique within a room,
 * not across rooms), quiet when the author posted a moment ago, so a burst of posts rings one banner at most. "The
 * author" for these two limits is the key, the lower-case nick and the network (IP) alike: a fresh key per post must
 * not ring a banner each time.
 */
import { DurableObject } from "cloudflare:workers";
import { cleanRoom } from "../src/net/protocol";
import {
  cleanCaption,
  cleanFilter,
  cleanNick,
  cleanShort,
  cleanTags,
  FEED_CAP,
  FEED_GTIME_MAX,
  FEED_IMG_MAX,
  FEED_IMG_MAX_SIDE,
  FEED_IMG_MIN_SIDE,
  FEED_KEY_RE,
  FEED_MIN_GAP_MS,
  FEED_NOTIFY_GAP_MS,
  FEED_PAGE,
  FEED_PER_HOUR,
  FEED_PLACE_MAX,
  FEED_REPORT_HIDE,
  FEED_TAG_GAP_MS,
  type FeedPost,
  postPush,
  postQuiet,
  readFeedToken,
  tagTells,
  tagsFromColumn,
  tagsToColumn,
} from "../src/net/feedProto";

const HOUR = 3_600_000;
/** per IP (memory only, never stored): a bit looser than per key (shared NATs), stops key cycling */
const IP_MIN_GAP_MS = 10_000;
const IP_PER_HOUR = 40;
/** likes / flags per key: burst 10, then 1 per second */
const ACT_BURST = 10;

const json = (o: unknown, status = 200, extra?: HeadersInit) =>
  new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...extra } });
const err = (status: number, error: string) => json({ error }, status);

/** Width / height from the first SOF marker, or null if this isn't a sane baseline/progressive JPEG. */
export function jpegSize(b: Uint8Array): { w: number; h: number } | null {
  if (b.length < 128 || b[0] !== 0xff || b[1] !== 0xd8 || b[2] !== 0xff) return null;
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) return null;
    const m = b[i + 1];
    if (m === 0xff) {
      i++;
      continue;
    }
    if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) {
      i += 2;
      continue;
    }
    const len = (b[i + 2] << 8) | b[i + 3];
    if (len < 2) return null;
    if (m === 0xc0 || m === 0xc1 || m === 0xc2) return { h: (b[i + 5] << 8) | b[i + 6], w: (b[i + 7] << 8) | b[i + 8] };
    if (m === 0xda) return null; // scan before a frame header
    i += 2 + len;
  }
  return null;
}

async function hashKey(key: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode("frostagram:" + key)));
  return Array.from(d.slice(0, 12), (x) => x.toString(16).padStart(2, "0")).join("");
}

function b64decode(s: string): Uint8Array | null {
  try {
    const bin = atob(s);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

type Row = Record<string, SqlStorageValue>;

export class Feed extends DurableObject<Env> {
  private sql: SqlStorage;
  private ipLog = new Map<string, number[]>();
  /** per IP + lower-case tagged nick (memory only, like ipLog): when tags from that network told them */
  private ipTags = new Map<string, number[]>();
  private act = new Map<string, { tok: number; t: number }>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS posts(
      id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, who TEXT NOT NULL, nick TEXT NOT NULL, col INTEGER NOT NULL,
      cap TEXT NOT NULL, filter TEXT NOT NULL, place TEXT NOT NULL, gtime TEXT NOT NULL, img BLOB NOT NULL,
      likes INTEGER NOT NULL DEFAULT 0, reports INTEGER NOT NULL DEFAULT 0, hidden INTEGER NOT NULL DEFAULT 0)`);
    this.sql.exec(`CREATE TABLE IF NOT EXISTS likes(post INTEGER NOT NULL, who TEXT NOT NULL, PRIMARY KEY(post, who))`);
    // kind 0 = hidden by this player, 1 = reported (also hides it for them)
    this.sql.exec(`CREATE TABLE IF NOT EXISTS flags(post INTEGER NOT NULL, who TEXT NOT NULL, kind INTEGER NOT NULL, PRIMARY KEY(post, who))`);
    // post times per key for the rate limit (survives deletes / rotation); pruned to the last hour
    this.sql.exec(`CREATE TABLE IF NOT EXISTS ratelog(who TEXT NOT NULL, ts INTEGER NOT NULL)`);
    this.sql.exec(`CREATE INDEX IF NOT EXISTS ratelog_who ON ratelog(who, ts)`);
    // rooms whose players used the feed recently: they get the live pushes
    this.sql.exec(`CREATE TABLE IF NOT EXISTS rooms(name TEXT PRIMARY KEY, t INTEGER NOT NULL)`);
    // tags came later: rows written before have none (""), and code from before never names the column
    if (
      !this.sql
        .exec<Row>(`PRAGMA table_info(posts)`)
        .toArray()
        .some((c) => c.name === "tags")
    )
      this.sql.exec(`ALTER TABLE posts ADD COLUMN tags TEXT NOT NULL DEFAULT ''`);
    // who (a key hash, or "n:" + the author's lower-case nick) told whom (lower-case nick) they were tagged, for FEED_TAG_GAP_MS
    this.sql.exec(`CREATE TABLE IF NOT EXISTS tagnotes(who TEXT NOT NULL, nick TEXT NOT NULL, ts INTEGER NOT NULL)`);
    // when each author nick ("n:" + lower case) last posted, for FEED_NOTIFY_GAP_MS whatever key they use
    this.sql.exec(`CREATE TABLE IF NOT EXISTS notelog(src TEXT NOT NULL, ts INTEGER NOT NULL)`);
  }

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const path = url.pathname.replace(/^\/api\/feed/, "") || "/";
    const now = Date.now();

    // images need no key: plain cacheable GETs (<img src>)
    const im = /^\/(\d{1,9})\.jpg$/.exec(path);
    if (im && (req.method === "GET" || req.method === "HEAD")) return this.image(Number(im[1]));

    const key = req.headers.get("x-feed-key") ?? "";
    if (!FEED_KEY_RE.test(key)) return err(400, "Missing feed key");
    const who = await hashKey(key);
    const room = cleanRoom(url.searchParams.get("room"));
    if (room) this.sql.exec(`INSERT INTO rooms(name, t) VALUES(?, ?) ON CONFLICT(name) DO UPDATE SET t = excluded.t`, room, now);

    if (path === "/" && req.method === "GET")
      return this.list(who, Number(url.searchParams.get("before")) || 0, Number(url.searchParams.get("n")) || FEED_PAGE);
    if (path === "/" && req.method === "POST") return this.post(req, who, now, room);
    if (path === "/debug/fill" && req.method === "POST") return this.debugFill(Math.min(400, Number(url.searchParams.get("n")) || 0), who, now);

    const m = /^\/(\d{1,9})(\/like|\/flag)?$/.exec(path);
    if (!m) return err(404, "Not found");
    const id = Number(m[1]);
    if (!m[2] && req.method === "DELETE") {
      const r = this.sql.exec(`DELETE FROM posts WHERE id = ? AND who = ?`, id, who);
      if (!r.rowsWritten) return err(404, "Not your post (or already gone)");
      this.sql.exec(`DELETE FROM likes WHERE post = ?`, id);
      this.sql.exec(`DELETE FROM flags WHERE post = ?`, id);
      return json({ ok: true });
    }
    if (req.method !== "POST" || !m[2]) return err(405, "Method not allowed");
    if (!this.actOk(who, now)) return err(429, "Slow down a little.");
    const p = this.sql.exec<Row>(`SELECT id, who, likes, hidden FROM posts WHERE id = ?`, id).toArray()[0];
    if (!p) return err(404, "That post is gone");
    if (m[2] === "/like") {
      const had = this.sql.exec(`DELETE FROM likes WHERE post = ? AND who = ?`, id, who).rowsWritten > 0;
      if (!had) this.sql.exec(`INSERT INTO likes(post, who) VALUES(?, ?)`, id, who);
      const likes = Math.max(0, Number(p.likes) + (had ? -1 : 1));
      this.sql.exec(`UPDATE posts SET likes = ? WHERE id = ?`, likes, id);
      if (!had && p.who !== who) {
        const nick = cleanNick(url.searchParams.get("nick")) || "Someone";
        this.push(["l", id, nick, likes], now);
      }
      return json({ liked: !had, likes });
    }
    // flag: hide (just for me) or report (hides for me; FEED_REPORT_HIDE reports hide it for everyone)
    let kind = 0;
    try {
      kind = ((await req.json()) as { kind?: string }).kind === "report" ? 1 : 0;
    } catch {
      /* hide */
    }
    if (p.who === who) return err(400, "That's your own post: delete it instead.");
    const prev = this.sql.exec<Row>(`SELECT kind FROM flags WHERE post = ? AND who = ?`, id, who).toArray()[0];
    if (!prev) this.sql.exec(`INSERT INTO flags(post, who, kind) VALUES(?, ?, ?)`, id, who, kind);
    else if (kind > Number(prev.kind)) this.sql.exec(`UPDATE flags SET kind = ? WHERE post = ? AND who = ?`, kind, id, who);
    let hidden = Number(p.hidden) === 1;
    if (kind === 1 && (!prev || Number(prev.kind) === 0)) {
      const reports = Number(this.sql.exec<Row>(`SELECT COUNT(*) AS n FROM flags WHERE post = ? AND kind = 1`, id).one().n);
      hidden = reports >= FEED_REPORT_HIDE;
      this.sql.exec(`UPDATE posts SET reports = ?, hidden = ? WHERE id = ?`, reports, hidden ? 1 : 0, id);
    }
    return json({ ok: true, hidden });
  }

  private image(id: number): Response {
    const r = this.sql.exec<Row>(`SELECT img FROM posts WHERE id = ? AND hidden = 0`, id).toArray()[0];
    if (!r) return new Response("Not found", { status: 404, headers: { "cache-control": "public, max-age=300" } });
    // ids are never reused (AUTOINCREMENT), so a long browser cache is safe; one day keeps hidden posts from lingering forever
    return new Response(r.img as ArrayBuffer, {
      headers: { "content-type": "image/jpeg", "cache-control": "public, max-age=86400", "x-content-type-options": "nosniff" },
    });
  }

  private list(who: string, before: number, n: number): Response {
    const lim = Math.max(1, Math.min(20, Math.floor(n)));
    const rows = this.sql
      .exec<Row>(
        `SELECT p.id, p.ts, p.nick, p.col, p.cap, p.filter, p.place, p.gtime, p.likes, p.tags, p.who = ? AS mine,
           EXISTS(SELECT 1 FROM likes l WHERE l.post = p.id AND l.who = ?) AS liked
         FROM posts p
         WHERE p.hidden = 0 AND (? = 0 OR p.id < ?) AND NOT EXISTS(SELECT 1 FROM flags f WHERE f.post = p.id AND f.who = ?)
         ORDER BY p.id DESC LIMIT ?`,
        who,
        who,
        before,
        before,
        who,
        lim + 1,
      )
      .toArray();
    const more = rows.length > lim;
    const posts: FeedPost[] = rows.slice(0, lim).map((r) => {
      const tags = tagsFromColumn(r.tags);
      return {
        id: Number(r.id),
        ts: Number(r.ts),
        nick: String(r.nick),
        col: Number(r.col),
        cap: String(r.cap),
        filter: String(r.filter),
        place: String(r.place),
        gtime: String(r.gtime),
        likes: Number(r.likes),
        liked: !!r.liked,
        mine: !!r.mine,
        ...(tags.length ? { tags } : {}),
      };
    });
    return json({ posts, more, cap: FEED_CAP });
  }

  private async post(req: Request, who: string, now: number, room: string): Promise<Response> {
    const len = Number(req.headers.get("content-length") ?? 0);
    if (len > FEED_IMG_MAX * 1.4 + 4096) return err(413, "That photo is too big.");
    // rate limits: per key (stored), per IP (memory only)
    this.sql.exec(`DELETE FROM ratelog WHERE ts < ?`, now - HOUR);
    const mine = this.sql
      .exec<Row>(`SELECT ts FROM ratelog WHERE who = ? ORDER BY ts DESC`, who)
      .toArray()
      .map((r) => Number(r.ts));
    if (mine.length && now - mine[0] < FEED_MIN_GAP_MS) return err(429, `One post every ${FEED_MIN_GAP_MS / 1000} s. Admire the last one a bit.`);
    if (mine.length >= FEED_PER_HOUR) return err(429, `That's ${FEED_PER_HOUR} posts this hour. The fell needs a break.`);
    const ip = req.headers.get("cf-connecting-ip") ?? "local";
    const ipl = (this.ipLog.get(ip) ?? []).filter((t) => now - t < HOUR);
    if ((ipl.length && now - ipl[ipl.length - 1] < IP_MIN_GAP_MS) || ipl.length >= IP_PER_HOUR)
      return err(429, "Lots of posts from your network. Try again in a bit.");
    let body: Record<string, unknown>;
    try {
      const text = await req.text();
      if (text.length > FEED_IMG_MAX * 1.4 + 4096) return err(413, "That photo is too big.");
      body = JSON.parse(text) as Record<string, unknown>;
    } catch {
      return err(400, "Bad request");
    }
    const img = typeof body.img === "string" ? b64decode(body.img) : null;
    if (!img) return err(400, "No photo");
    if (img.length > FEED_IMG_MAX) return err(413, "That photo is too big.");
    const sz = jpegSize(img);
    if (!sz || sz.w < FEED_IMG_MIN_SIDE || sz.h < FEED_IMG_MIN_SIDE || sz.w > FEED_IMG_MAX_SIDE || sz.h > FEED_IMG_MAX_SIDE)
      return err(400, "Only Frostagram snaps can be posted.");
    const nick = cleanNick(body.nick) || "Tourist";
    const col = typeof body.col === "number" && Number.isInteger(body.col) && body.col >= 0 && body.col <= 0xffffff ? body.col : 0x888888;
    const cap = cleanCaption(body.cap);
    const filter = cleanFilter(body.filter);
    const place = cleanShort(body.place, FEED_PLACE_MAX) || "Levi";
    const gtime = cleanShort(body.gtime, FEED_GTIME_MAX);
    const byNick = `n:${nick.toLowerCase()}`;
    this.sql.exec(`DELETE FROM notelog WHERE ts < ?`, now - FEED_NOTIFY_GAP_MS);
    const nickTs = this.sql
      .exec<Row>(`SELECT ts FROM notelog WHERE src = ?`, byNick)
      .toArray()
      .map((r) => Number(r.ts));
    // a post soon after the author's previous one (by key, nick or network) is still listed, but rings no banner
    const quiet = postQuiet(mine, nickTs, ipl, now);
    const asked = cleanTags(body.tags, nick);
    const ft = readFeedToken(body.ft);
    const tags = asked.length && room && ft ? await this.inRoom(room, nick, ft, asked) : [];
    // the room lookup let other requests in: this key may have posted meanwhile
    const again = this.sql.exec<Row>(`SELECT MAX(ts) AS t FROM ratelog WHERE who = ?`, who).one().t;
    if (asked.length && again !== null && Date.now() - Number(again) < FEED_MIN_GAP_MS) return err(429, "One post at a time.");

    const buf = img.buffer.slice(img.byteOffset, img.byteOffset + img.byteLength) as ArrayBuffer;
    this.sql.exec(
      `INSERT INTO posts(ts, who, nick, col, cap, filter, place, gtime, img, tags) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      now,
      who,
      nick,
      col,
      cap,
      filter,
      place,
      gtime,
      buf,
      tagsToColumn(tags),
    );
    const id = Number(this.sql.exec<Row>(`SELECT last_insert_rowid() AS id`).one().id);
    this.sql.exec(`INSERT INTO ratelog(who, ts) VALUES(?, ?)`, who, now);
    this.sql.exec(`INSERT INTO notelog(src, ts) VALUES(?, ?)`, byNick, now);
    ipl.push(now);
    this.ipLog.set(ip, ipl);
    if (this.ipLog.size > 2000) for (const [k, v] of this.ipLog) if (!v.length || now - v[v.length - 1] > HOUR) this.ipLog.delete(k);
    this.rotate();
    const told = this.toldNow([who, byNick], ip, tags, now);
    this.push(postPush(id, nick, [], quiet), now, room ? { room, m: postPush(id, nick, told, quiet) } : undefined);
    const post: FeedPost = { id, ts: now, nick, col, cap, filter, place, gtime, likes: 0, liked: false, mine: true, ...(tags.length ? { tags } : {}) };
    return json({ post }, 201);
  }

  /**
   * The asked tags that are players in the author's room now, spelled as the room has them. None unless `ft` is the
   * feed token of the room's connection playing `author` (the Room answers [] otherwise), or when the room cannot say
   * (an older Room without /feed-roster answers 426).
   */
  private async inRoom(room: string, author: string, ft: string, asked: string[]): Promise<string[]> {
    let roster: unknown;
    try {
      const q = new URLSearchParams({ tok: ft, nick: author });
      const res = await this.env.ROOMS.get(this.env.ROOMS.idFromName(room)).fetch(`https://room/feed-roster?${q}`);
      if (!res.ok) return [];
      roster = await res.json();
    } catch {
      return [];
    }
    if (!Array.isArray(roster)) return [];
    const byLower = new Map<string, string>();
    for (const n of roster) if (typeof n === "string") byLower.set(n.toLowerCase(), n);
    if (!byLower.has(author.toLowerCase())) return [];
    const out: string[] = [];
    for (const t of asked) {
      const n = byLower.get(t.toLowerCase());
      if (n) out.push(n);
    }
    return out;
  }

  /**
   * The tags to tell now: each nick at most once per FEED_TAG_GAP_MS from one author, where the author is any of
   * `sources` (the key, the nick) or the network `ip` (the tag still shows on the post).
   */
  private toldNow(sources: string[], ip: string, tags: string[], now: number): string[] {
    if (!tags.length) return tags;
    this.sql.exec(`DELETE FROM tagnotes WHERE ts < ?`, now - FEED_TAG_GAP_MS);
    if (this.ipTags.size > 5000) for (const [k, ts] of this.ipTags) if (!ts.some((t) => now - t < FEED_TAG_GAP_MS)) this.ipTags.delete(k);
    const out: string[] = [];
    for (const t of tags) {
      const n = t.toLowerCase();
      const byIp = `${ip}|${n}`;
      const fromNet = (this.ipTags.get(byIp) ?? []).filter((x) => now - x < FEED_TAG_GAP_MS);
      const fromAuthor: number[] = [];
      for (const src of sources)
        for (const r of this.sql.exec<Row>(`SELECT ts FROM tagnotes WHERE who = ? AND nick = ?`, src, n)) fromAuthor.push(Number(r.ts));
      if (!tagTells(fromAuthor, fromNet, now)) continue;
      for (const src of sources) this.sql.exec(`INSERT INTO tagnotes(who, nick, ts) VALUES(?, ?, ?)`, src, n, now);
      fromNet.push(now);
      this.ipTags.set(byIp, fromNet);
      out.push(t);
    }
    return out;
  }

  /** Keep the newest FEED_CAP posts; their likes / flags go with them. */
  private rotate(): void {
    const cut = this.sql.exec<Row>(`SELECT id FROM posts ORDER BY id DESC LIMIT 1 OFFSET ?`, FEED_CAP).toArray()[0];
    if (!cut) return;
    const id = Number(cut.id);
    this.sql.exec(`DELETE FROM posts WHERE id <= ?`, id);
    this.sql.exec(`DELETE FROM likes WHERE post <= ?`, id);
    this.sql.exec(`DELETE FROM flags WHERE post <= ?`, id);
  }

  private actOk(who: string, now: number): boolean {
    const a = this.act.get(who) ?? { tok: ACT_BURST, t: now };
    a.tok = Math.min(ACT_BURST, a.tok + (now - a.t) / 1000);
    a.t = now;
    this.act.set(who, a);
    if (this.act.size > 5000) this.act.clear();
    if (a.tok < 1) return false;
    a.tok -= 1;
    return true;
  }

  /**
   * Tell the rooms used in the last 2 h (their Room DO broadcasts ["F", ...push] on its sockets). own: a different
   * push for one room (the author's, which alone hears about tags).
   */
  private push(m: unknown[], now: number, own?: { room: string; m: unknown[] }): void {
    const rooms = this.sql.exec<Row>(`SELECT name FROM rooms WHERE t > ? ORDER BY t DESC LIMIT 20`, now - 2 * HOUR).toArray();
    this.sql.exec(`DELETE FROM rooms WHERE t <= ?`, now - 2 * HOUR);
    const all = JSON.stringify(["F", ...m]);
    const mine = own ? JSON.stringify(["F", ...own.m]) : all;
    for (const r of rooms) {
      const stub = this.env.ROOMS.get(this.env.ROOMS.idFromName(String(r.name)));
      const body = own && String(r.name) === own.room ? mine : all;
      this.ctx.waitUntil(
        stub.fetch("https://room/feed-notify", { method: "POST", body }).then(
          () => {},
          () => {},
        ),
      );
    }
  }

  /** Test hook (FEED_DEBUG=1 only): n tiny posts from a "Robot" key, bypassing the rate limits, to exercise rotation. */
  private debugFill(n: number, who: string, now: number): Response {
    if ((this.env as unknown as { FEED_DEBUG?: string }).FEED_DEBUG !== "1") return err(404, "Not found");
    const img = tinyJpeg();
    for (let i = 0; i < n; i++)
      this.sql.exec(
        `INSERT INTO posts(ts, who, nick, col, cap, filter, place, gtime, img) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        now + i,
        "robot:" + who,
        "FillBot",
        0x3366cc,
        `fill #${i + 1}`,
        "Raw",
        "Debugville",
        "Day 1 · 12:00",
        img,
      );
    this.rotate();
    const st = this.sql.exec<Row>(`SELECT COUNT(*) AS n, MIN(id) AS lo, MAX(id) AS hi FROM posts`).one();
    return json({ count: Number(st.n), minId: Number(st.lo), maxId: Number(st.hi), dbBytes: this.sql.databaseSize });
  }
}

/** a valid-looking JPEG header only (debug fill rows; never served as a real photo) */
function tinyJpeg(): ArrayBuffer {
  return new Uint8Array([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 1, 0, 1, 0, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1, 0xff, 0xd9]).buffer;
}
