/**
 * Frostagram feed: ONE global SQLite-backed Durable Object ("Feed", name "global") for all rooms.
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
 *   GET    /api/feed/<id>/comments         the newest comments, oldest first -> { comments: FeedComment[], count, owner }
 *   POST   /api/feed/<id>/comments?room=   JSON { text, nick, col } -> { comment, count }; pushed as ["c", id, nick, count]
 *   DELETE /api/feed/<id>/comments/<cid>   my own comment, or any comment on my post -> { ok, count }
 *   POST   /api/feed/<id>/comments/<cid>/flag  report a comment: hidden for me at once, for all after FEED_REPORT_HIDE
 *   DELETE /api/feed/<id>                  my own post
 *   POST   /api/feed/debug/fill?n=         only with the FEED_DEBUG=1 var (wrangler dev --var FEED_DEBUG:1), which also
 *                                         lifts the per-network limits for local tests (feedLimits.ts)
 * Every request carries X-Feed-Key (random per browser); only SHA-256(key) is stored ("who").
 * A new post is pushed as ["p", id, nick, tags, quiet]: tags only to the author's room (a nick is unique within a room,
 * not across rooms), quiet when the author posted a moment ago, so a burst of posts rings one banner at most. "The
 * author" for these two limits is the key, the lower-case nick and the network (IP) alike: a fresh key per post must
 * not ring a banner each time.
 */
import { DurableObject } from "cloudflare:workers";
import { COMMENT_COUNT_SQL, COMMENTS_SQL, commentFromRow, dropComments, type FeedExec, LIST_SQL, migrateFeed, postFromRow } from "./feedDb";
import { feedDebug, netLimits } from "./feedLimits";
import { cleanRoom } from "../src/net/protocol";
import {
  cleanCaption,
  cleanComment,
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
  type FeedComment,
  FEED_COMMENTS_PER_POST,
  type FeedPost,
  commentPush,
  commentRefusal,
  postPush,
  postQuiet,
  readFeedToken,
  tagTells,
  tagsToColumn,
} from "../src/net/feedProto";

const HOUR = 3_600_000;
const ACT_BURST = 10;

const json = (o: unknown, status = 200, extra?: HeadersInit) =>
  new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json", "cache-control": "no-store", ...extra } });
const err = (status: number, error: string) => json({ error }, status);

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
    if (m === 0xda) return null;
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
  private ipTags = new Map<string, number[]>();
  private ipComments = new Map<string, number[]>();
  private act = new Map<string, { tok: number; t: number }>();
  private run: FeedExec;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.run = (q, ...a) => this.sql.exec<Row>(q, ...a).toArray();
    migrateFeed(this.run);
  }

  private get vars(): { FEED_DEBUG?: unknown } {
    return this.env as { FEED_DEBUG?: unknown };
  }

  async fetch(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const path = url.pathname.replace(/^\/api\/feed/, "") || "/";
    const now = Date.now();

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

    const cm = /^\/(\d{1,9})\/comments(?:\/(\d{1,9})(\/flag)?)?$/.exec(path);
    if (cm) return this.comments(req, who, now, Number(cm[1]), cm[2] ? Number(cm[2]) : 0, !!cm[3]);

    const m = /^\/(\d{1,9})(\/like|\/flag)?$/.exec(path);
    if (!m) return err(404, "Not found");
    const id = Number(m[1]);
    if (!m[2] && req.method === "DELETE") {
      const r = this.sql.exec(`DELETE FROM posts WHERE id = ? AND who = ?`, id, who);
      if (!r.rowsWritten) return err(404, "Not your post (or already gone)");
      this.sql.exec(`DELETE FROM likes WHERE post = ?`, id);
      this.sql.exec(`DELETE FROM flags WHERE post = ?`, id);
      dropComments(this.run, id, true);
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
    let kind = 0;
    try {
      kind = ((await req.json()) as { kind?: string }).kind === "report" ? 1 : 0;
    } catch {}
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

  private commentCount(post: number): number {
    return Number(this.sql.exec<Row>(COMMENT_COUNT_SQL, post).one().n);
  }

  private async comments(req: Request, who: string, now: number, post: number, cid: number, flag: boolean): Promise<Response> {
    const p = this.sql.exec<Row>(`SELECT who FROM posts WHERE id = ? AND hidden = 0`, post).toArray()[0];
    if (!p) return err(404, "That post is gone");
    const owner = p.who === who;
    if (!cid && req.method === "GET") {
      const comments = this.run(COMMENTS_SQL, who, post, who).map(commentFromRow).reverse();
      return json({ comments, count: this.commentCount(post), owner });
    }
    if (!this.actOk(who, now)) return err(429, "Slow down a little.");
    if (!cid && req.method === "POST") return this.addComment(req, who, now, post);
    if (cid && !flag && req.method === "DELETE") {
      // the post's author may clear any comment under it; everyone else only their own
      const r = owner
        ? this.sql.exec(`DELETE FROM comments WHERE id = ? AND post = ?`, cid, post)
        : this.sql.exec(`DELETE FROM comments WHERE id = ? AND post = ? AND who = ?`, cid, post, who);
      if (!r.rowsWritten) return err(404, "Not your comment (or already gone)");
      this.sql.exec(`DELETE FROM cflags WHERE comment = ?`, cid);
      return json({ ok: true, count: this.commentCount(post) });
    }
    if (cid && flag && req.method === "POST") {
      const c = this.sql.exec<Row>(`SELECT who FROM comments WHERE id = ? AND post = ?`, cid, post).toArray()[0];
      if (!c) return err(404, "That comment is gone");
      if (c.who === who) return err(400, "That's your own comment: delete it instead.");
      const added = this.sql.exec(`INSERT OR IGNORE INTO cflags(comment, who) VALUES(?, ?)`, cid, who).rowsWritten > 0;
      let hidden = false;
      if (added) {
        const reports = Number(this.sql.exec<Row>(`SELECT COUNT(*) AS n FROM cflags WHERE comment = ?`, cid).one().n);
        hidden = reports >= FEED_REPORT_HIDE;
        this.sql.exec(`UPDATE comments SET reports = ?, hidden = ? WHERE id = ?`, reports, hidden ? 1 : 0, cid);
      }
      return json({ ok: true, hidden });
    }
    return err(405, "Method not allowed");
  }

  private async addComment(req: Request, who: string, now: number, post: number): Promise<Response> {
    let body: Record<string, unknown>;
    try {
      const text = await req.text();
      if (text.length > 4096) return err(413, "That comment is too long.");
      body = JSON.parse(text) as Record<string, unknown>;
    } catch {
      return err(400, "Bad request");
    }
    const text = cleanComment(body.text);
    if (!text) return err(400, "Write something first.");
    this.sql.exec(`DELETE FROM commentlog WHERE ts < ?`, now - HOUR);
    const mine = this.run(`SELECT ts FROM commentlog WHERE who = ?`, who).map((r) => Number(r.ts));
    const count = this.commentCount(post);
    const no = commentRefusal(mine, count, now);
    if (no) return err(count >= FEED_COMMENTS_PER_POST ? 409 : 429, no);
    const lim = netLimits(this.vars);
    const ip = req.headers.get("cf-connecting-ip") ?? "local";
    const ipl = (this.ipComments.get(ip) ?? []).filter((t) => now - t < HOUR);
    if (ipl.length >= lim.ipCommentsPerHour) return err(429, "Lots of comments from your network. Try again in a bit.");
    const nick = cleanNick(body.nick) || "Tourist";
    const col = typeof body.col === "number" && Number.isInteger(body.col) && body.col >= 0 && body.col <= 0xffffff ? body.col : 0x888888;
    this.sql.exec(`INSERT INTO comments(post, ts, who, nick, col, text) VALUES(?, ?, ?, ?, ?, ?)`, post, now, who, nick, col, text);
    const id = Number(this.sql.exec<Row>(`SELECT last_insert_rowid() AS id`).one().id);
    this.sql.exec(`INSERT INTO commentlog(who, ts) VALUES(?, ?)`, who, now);
    ipl.push(now);
    this.ipComments.set(ip, ipl);
    if (this.ipComments.size > 2000) for (const [k, v] of this.ipComments) if (!v.length || now - v[v.length - 1] > HOUR) this.ipComments.delete(k);
    this.push(commentPush(post, nick, count + 1), now);
    const comment: FeedComment = { id, ts: now, nick, col, text, mine: true };
    return json({ comment, count: count + 1 }, 201);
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
    const rows = this.sql.exec<Row>(LIST_SQL, who, who, before, before, who, lim + 1).toArray();
    const more = rows.length > lim;
    const posts: FeedPost[] = rows.slice(0, lim).map(postFromRow);
    return json({ posts, more, cap: FEED_CAP });
  }

  private async post(req: Request, who: string, now: number, room: string): Promise<Response> {
    const len = Number(req.headers.get("content-length") ?? 0);
    if (len > FEED_IMG_MAX * 1.4 + 4096) return err(413, "That photo is too big.");
    const lim = netLimits(this.vars);
    this.sql.exec(`DELETE FROM ratelog WHERE ts < ?`, now - HOUR);
    const mine = this.sql
      .exec<Row>(`SELECT ts FROM ratelog WHERE who = ? ORDER BY ts DESC`, who)
      .toArray()
      .map((r) => Number(r.ts));
    if (mine.length && now - mine[0] < FEED_MIN_GAP_MS) return err(429, `One post every ${FEED_MIN_GAP_MS / 1000} s. Admire the last one a bit.`);
    if (mine.length >= FEED_PER_HOUR) return err(429, `That's ${FEED_PER_HOUR} posts this hour. The fell needs a break.`);
    const ip = req.headers.get("cf-connecting-ip") ?? "local";
    const ipl = (this.ipLog.get(ip) ?? []).filter((t) => now - t < HOUR);
    if ((ipl.length && now - ipl[ipl.length - 1] < lim.ipMinGapMs) || ipl.length >= lim.ipPerHour)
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
    const quiet = postQuiet(mine, nickTs, lim.countNet ? ipl : [], now);
    const asked = cleanTags(body.tags, nick);
    const ft = readFeedToken(body.ft);
    const tags = asked.length && room && ft ? await this.inRoom(room, nick, ft, asked) : [];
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

  private toldNow(sources: string[], ip: string, tags: string[], now: number): string[] {
    if (!tags.length) return tags;
    this.sql.exec(`DELETE FROM tagnotes WHERE ts < ?`, now - FEED_TAG_GAP_MS);
    if (this.ipTags.size > 5000) for (const [k, ts] of this.ipTags) if (!ts.some((t) => now - t < FEED_TAG_GAP_MS)) this.ipTags.delete(k);
    const countNet = netLimits(this.vars).countNet;
    const out: string[] = [];
    for (const t of tags) {
      const n = t.toLowerCase();
      const byIp = `${ip}|${n}`;
      const fromNet = (this.ipTags.get(byIp) ?? []).filter((x) => now - x < FEED_TAG_GAP_MS);
      const fromAuthor: number[] = [];
      for (const src of sources)
        for (const r of this.sql.exec<Row>(`SELECT ts FROM tagnotes WHERE who = ? AND nick = ?`, src, n)) fromAuthor.push(Number(r.ts));
      if (!tagTells(fromAuthor, countNet ? fromNet : [], now)) continue;
      for (const src of sources) this.sql.exec(`INSERT INTO tagnotes(who, nick, ts) VALUES(?, ?, ?)`, src, n, now);
      fromNet.push(now);
      this.ipTags.set(byIp, fromNet);
      out.push(t);
    }
    return out;
  }

  private rotate(): void {
    const cut = this.sql.exec<Row>(`SELECT id FROM posts ORDER BY id DESC LIMIT 1 OFFSET ?`, FEED_CAP).toArray()[0];
    if (!cut) return;
    const id = Number(cut.id);
    this.sql.exec(`DELETE FROM posts WHERE id <= ?`, id);
    this.sql.exec(`DELETE FROM likes WHERE post <= ?`, id);
    this.sql.exec(`DELETE FROM flags WHERE post <= ?`, id);
    dropComments(this.run, id, false);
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

  private debugFill(n: number, who: string, now: number): Response {
    if (!feedDebug(this.vars)) return err(404, "Not found");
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
