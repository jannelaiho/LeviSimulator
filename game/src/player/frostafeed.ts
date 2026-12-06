/**
 * (feed) Frostagram feed: post a snap, scroll everyone's snaps in the phone, like / report / hide / delete.
 *
 * Server: worker/feed.ts (one global Feed Durable Object, HTTP under /api/feed, images as cacheable GETs).
 * Live: the room relays ["F", "p", id, nick] (new post → "New posts" pill) and ["F", "l", id, nick, likes]
 * (a like → quiet toast if it's one of my posts) over the game socket (net.onFeed).
 *
 * Phone wiring (src/player/phone.ts): feedJpeg() in afterRender, offer() shows the post sheet in the selfie
 * overlay, render() fills the "feed" phone screen, teardown() when leaving it.
 * Only canvas captures of the game are ever posted (there is no file picker); the server checks JPEG + size.
 */
import { FROSTATAG_ENABLED } from "../flags";
import type { Net } from "../net";
import { FEED_CAPTION_MAX, FEED_KEY_RE, FEED_PAGE, type FeedPost } from "../net/feedProto";
import { addSettingToggle } from "../ui/audioSettings";
import { TOUCH } from "../ui/device";
import { notify } from "../ui/notif"; // (notif) phone notifications

const STORE = "levi.feed";
/** (frosta) a post counts for achievements / daily challenges only this long after the last counted one (anti-spam) */
export const FEED_COUNT_GAP_MS = 3 * 60_000;

/**
 * (frosta) What the feed did, for achievements and daily challenges (src/achievements/engine.ts feedStat()).
 * All counted here, client-side, from what the server already says: a post that succeeded (and at least
 * FEED_COUNT_GAP_MS after the last counted one), a like pushed for one of my posts (the server only pushes likes by
 * other people; one per liker nick per post per session), the likes from others on one of my posts (my own like on it
 * taken off), another person's post I liked (by id: unlike + like again counts once).
 */
export type FeedStat = { k: "post"; day: string; subject: string | null } | { k: "best"; n: number } | { k: "likeIn" } | { k: "liked"; id: number };
const statFns: ((e: FeedStat) => void)[] = [];
export function onFeedStat(fn: (e: FeedStat) => void): void {
  statFns.push(fn);
}
function stat(e: FeedStat): void {
  for (const f of statFns) {
    try {
      f(e);
    } catch (err) {
      console.warn("[feed] stat listener", err);
    }
  }
}
const CSS = `
.fg-sheet{position:absolute;left:50%;bottom:78px;transform:translateX(-50%);display:none;gap:10px;align-items:flex-start;width:min(420px,calc(100vw - 24px));box-sizing:border-box;
  padding:10px;background:var(--plate-solid);color:var(--paper);pointer-events:auto;font:500 13px/1.35 var(--f-body);z-index:2}
.fg-sheet.show{display:flex}
.fg-sheet img{width:96px;height:96px;object-fit:cover;flex:none;border:1px solid var(--paper)}
.fg-sheet .col{flex:1;min-width:0;display:flex;flex-direction:column;gap:6px}
.fg-sheet b{font:700 16px/1 var(--f-display);letter-spacing:.04em;text-transform:uppercase}
.fg-sheet .note{font-size:12px;color:var(--sign)}
.fg-sheet .note.quiet{color:var(--muted)}
.fg-sheet input{font:inherit;font-size:14px;padding:6px 8px;border-radius:0;border:0;border-bottom:2px solid var(--paper);background:rgba(244,241,232,.08);color:var(--paper);outline:none;min-width:0}
.fg-sheet input:focus{border-bottom-color:var(--sign)}
.fg-sheet .row{display:flex;gap:6px}
.fg-sheet button{all:unset;cursor:pointer;padding:8px 11px 6px;font:700 15px/1 var(--f-display);letter-spacing:.05em;text-transform:uppercase;background:rgba(244,241,232,.1);text-align:center}
.fg-sheet button.go{background:var(--sign);color:var(--ink)}
.fg-sheet button:focus-visible,.fg-sheet button:hover{outline:2px solid var(--paper)}
.fg-sheet button[disabled]{opacity:.5;cursor:default}
.fg-sheet .st{font-size:12px;color:var(--muted);min-height:1em}
.fg-sheet .st.bad{color:var(--bad)}
.fg-tabs{margin-left:auto;display:flex;gap:4px}
.ph-head .fg-tabs button.on{background:var(--sign)}
.fg-list{display:flex;flex-direction:column;gap:12px}
.fg-post{display:flex;flex-direction:column;gap:4px}
.fg-ph{display:flex;align-items:center;gap:6px;font-size:12.5px}
.fg-ph i{width:12px;height:12px;flex:none;box-shadow:0 0 0 1px #1c2418}
.fg-ph b{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fg-ph .m{opacity:.7;font-size:11px;white-space:nowrap}
.fg-post button{all:unset;cursor:pointer}
.fg-post button:focus-visible{outline:2px solid #1c2418}
.fg-post .fg-more{padding:0 6px;font:700 16px/1 var(--f-body)}
.fg-img{position:relative;width:100%;aspect-ratio:1;background:#aab493;box-shadow:inset 0 0 0 1px rgba(28,36,24,.35)}
.fg-img img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block}
.fg-img img:not([src]){visibility:hidden}
.fg-cap{word-wrap:break-word;font-size:13px}
.fg-meta{font-size:11px;opacity:.7;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fg-act{display:flex;align-items:center;gap:10px;font:700 13px/1 var(--f-display)}
.fg-post .fg-like{display:inline-flex;align-items:center;gap:5px;padding:4px 6px 2px 2px}
.fg-like svg{width:18px;height:18px;fill:none;stroke:#1c2418;stroke-width:2}
.fg-like.on svg{fill:#c0202c;stroke:#c0202c}
.fg-menu{display:none;gap:6px}
.fg-menu.show{display:flex}
.fg-menu button{padding:5px 8px 3px;background:#1c2418;color:#c6cfb0;font:700 12px/1 var(--f-display);letter-spacing:.05em;text-transform:uppercase}
.fg-gone{font-size:11.5px;opacity:.65;font-style:italic;padding:2px 0}
.fg-pill{position:sticky;top:0;z-index:2;align-self:center;display:none;padding:6px 12px 4px;background:#c0202c;color:#fff;font:700 12px/1 var(--f-display);letter-spacing:.08em;text-transform:uppercase;cursor:pointer;box-shadow:0 2px 6px #0004}
.fg-pill.show{display:block}
.fg-end{font-size:11px;opacity:.6;text-align:center;padding:6px 0 10px}
.fg-sheet .fg-tagrow:empty{display:none}
.fg-tags{font-size:12px;margin-top:-2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fg-post.fg-hi{outline:3px solid #c0202c;outline-offset:3px} /* (notif) the post a notification opened */
.ph-head .fg-tabs button[data-t=cam]{box-shadow:inset 0 0 0 2px currentColor} /* (frosta) the camera, one obvious tap from the feed */
`;

const HEART = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.5s-7.5-4.6-9.3-9.2C1.4 7.9 3.6 4.5 7 4.5c2.1 0 3.6 1.1 5 3 1.4-1.9 2.9-3 5-3 3.4 0 5.6 3.4 4.3 6.8-1.8 4.6-9.3 9.2-9.3 9.2z"/></svg>`;

interface Store {
  /** offer "Post to Frostagram" after a snap */
  prompt: boolean;
  /** the "Posts are visible to all players" note was seen with a successful post */
  noted: boolean;
  /** ids of my posts (for the "liked your post" toast) */
  mine: number[];
  key: string;
  /** (frosta) when the last post was counted for achievements (ms) · my posts I liked myself · newest post id seen in the feed */
  counted: number;
  selfLiked: number[];
  seen: number;
}

function loadStore(): Store {
  let s: Partial<Store> = {};
  try {
    s = JSON.parse(localStorage.getItem(STORE) ?? "{}") as Partial<Store>;
  } catch {
    /* fresh */
  }
  const key =
    typeof s.key === "string" && FEED_KEY_RE.test(s.key)
      ? s.key
      : Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => (b % 36).toString(36)).join("");
  const nums = (v: unknown) => (Array.isArray(v) ? v.filter((n): n is number => typeof n === "number").slice(-60) : []); // (frosta)
  return {
    prompt: s.prompt !== false,
    noted: !!s.noted,
    mine: nums(s.mine),
    key,
    counted: Number(s.counted) || 0,
    selfLiked: nums(s.selfLiked),
    seen: Number(s.seen) || 0,
  }; // (frosta)
}

/** HTTP base of the feed: same origin as the game socket (?server= / VITE_NET_URL), else this origin. */
function feedBase(): string {
  const q = new URLSearchParams(location.search).get("server");
  const env = (import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_NET_URL;
  const ws = q || env;
  if (ws && /^wss?:\/\//.test(ws)) {
    const u = new URL(ws);
    return `${u.protocol === "wss:" ? "https:" : "http:"}//${u.host}/api/feed`;
  }
  return "/api/feed";
}

/** A photo for the feed: centre square of the frame, filtered + tinted + vignetted like the postcard, JPEG ~25–60 KB. */
export function feedJpeg(gl: HTMLCanvasElement, filterCss: string, tint: string | null): string {
  const side = Math.min(gl.width, gl.height);
  const sx = (gl.width - side) / 2,
    sy = (gl.height - side) / 2;
  let out = "";
  for (const [N, q] of [
    [560, 0.72],
    [560, 0.6],
    [480, 0.55],
    [400, 0.5],
  ] as const) {
    const c = document.createElement("canvas");
    c.width = c.height = N;
    const g = c.getContext("2d")!;
    g.filter = filterCss;
    g.drawImage(gl, sx, sy, side, side, 0, 0, N, N);
    g.filter = "none";
    if (tint) {
      g.fillStyle = tint;
      g.fillRect(0, 0, N, N);
    }
    const vg = g.createRadialGradient(N / 2, N / 2, N * 0.38, N / 2, N / 2, N * 0.75);
    vg.addColorStop(0, "rgba(0,0,0,0)");
    vg.addColorStop(1, "rgba(0,0,0,0.35)");
    g.fillStyle = vg;
    g.fillRect(0, 0, N, N);
    out = c.toDataURL("image/jpeg", q);
    c.width = c.height = 0; // free the backing store now (iOS)
    if (out.length * 0.75 < 62_000) break;
  }
  return out;
}

/** Tagging and post notifications (src/feedtags), set by that feature when it is on. */
export interface FeedTagging {
  /** the post sheet opened: fill its tag row */
  offer(row: HTMLElement): void;
  /** fields added to the post's body */
  body(): { tags: string[]; ft: string } | null;
  /** a key while the sheet is open and the caption is not focused; true = used */
  key(code: string): boolean;
  /** a new post pushed by the server, not mine; true = handled (notified or deliberately not) */
  post(m: unknown[], viewOpen: boolean): boolean;
}

export interface PostMeta {
  nick: string;
  col: number;
  filter: string;
  place: string;
  gtime: string;
}

export class FrostaFeed {
  private st = loadStore();
  private base = feedBase();
  // post sheet (in the selfie overlay)
  private sheet: HTMLDivElement;
  private sheetImg: HTMLImageElement;
  private sheetIn: HTMLInputElement;
  private sheetNote: HTMLElement;
  private sheetSt: HTMLElement;
  private sheetGo: HTMLButtonElement;
  private pending: { jpeg: string; meta: PostMeta; subject: string | null } | null = null; // (frosta) subject: what was in frame (never sent)
  private posting = false;
  // feed view
  private view: { body: HTMLElement; list: HTMLElement; pill: HTMLElement; end: HTMLElement; io: IntersectionObserver; more: IntersectionObserver } | null =
    null;
  private oldest = 0;
  private newest = 0;
  private hasMore = false;
  private loading = false;
  private gen = 0;
  private likeToast = { t: 0, n: 0, last: "" };
  /** (frosta) "post:nick" likes already counted this session */
  private likesIn = new Set<string>();
  /** (notif) like milestones already told ("post:n") · a post to scroll to once the feed has loaded */
  private told = new Set<string>();
  private want = 0;
  /** last server reply (tests) */
  lastError = "";
  tagging: FeedTagging | null = null;
  private sheetTags: HTMLElement;

  constructor(private o: { net: Net; toast: (text: string, kind?: "info" | "good" | "bad") => void; overlay: HTMLElement; onPosted?: () => void }) {
    if (!document.getElementById("feed-css")) {
      const s = document.createElement("style");
      s.id = "feed-css";
      s.textContent = CSS;
      document.head.append(s);
    }
    this.sheet = document.createElement("div");
    this.sheet.className = "fg-sheet";
    this.sheet.innerHTML =
      `<img alt=""><div class="col"><b>Post to Frostagram?</b><span class="note"></span>` +
      `<input type="text" maxlength="${FEED_CAPTION_MAX}" placeholder="Caption (optional)" autocomplete="off" spellcheck="false">` +
      `<div class="fg-tagrow"></div><div class="row"><button class="go" data-a="post">Post</button><button data-a="keep">Keep private</button></div><span class="st"></span></div>`;
    this.sheetImg = this.sheet.querySelector("img")!;
    this.sheetIn = this.sheet.querySelector("input")!;
    this.sheetNote = this.sheet.querySelector(".note")!;
    this.sheetSt = this.sheet.querySelector(".st")!;
    this.sheetGo = this.sheet.querySelector("[data-a=post]")!;
    this.sheetTags = this.sheet.querySelector(".fg-tagrow")!;
    this.sheet.addEventListener("mousedown", (e) => e.stopPropagation());
    this.sheet.addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest("button");
      if (b?.dataset.a === "post") void this.submit();
      else if (b?.dataset.a === "keep") this.closeSheet(true);
    });
    this.sheetIn.addEventListener("keydown", (e) => {
      if (e.isComposing) return;
      e.stopPropagation(); // typing a caption must not move / emote / snap
      if (e.key === "Enter") e.preventDefault(), void this.submit();
      else if (e.key === "Escape") e.preventDefault(), this.closeSheet(true);
    });
    o.overlay.append(this.sheet);
    o.net.onFeed = (m) => this.onPush(m);
    addSettingToggle(
      "Frostagram: offer to post snaps",
      () => this.st.prompt,
      (on) => ((this.st.prompt = on), this.save()),
    );
  }

  private save(): void {
    try {
      localStorage.setItem(STORE, JSON.stringify(this.st));
    } catch {
      /* private mode */
    }
  }

  get prompts(): boolean {
    return this.st.prompt;
  }

  /** one of the posts made from this browser */
  isMine(id: number): boolean {
    return this.st.mine.includes(id);
  }

  /** the newest post id the feed has shown here */
  get seenId(): number {
    return this.st.seen;
  }

  get sheetOpen(): boolean {
    return this.sheet.classList.contains("show");
  }

  // ------------------------------------------------------------------ posting

  /** After a snap: show "Post to Frostagram / Keep private" (unless switched off in Settings or offline). */
  offer(jpeg: string, meta: PostMeta, subject: string | null = null): boolean {
    // (frosta) subject
    if (!this.st.prompt || !this.o.net.client.isOnline) return false;
    this.pending = { jpeg, meta, subject };
    this.sheetImg.src = jpeg;
    this.sheetIn.value = "";
    this.sheetNote.textContent = this.st.noted ? "Visible to all players" : "Posts are visible to all players.";
    this.sheetNote.classList.toggle("quiet", this.st.noted);
    this.sheetSt.textContent = "";
    this.sheetSt.classList.remove("bad");
    this.sheetGo.disabled = false;
    this.sheetGo.textContent = "Post";
    this.tagging?.offer(this.sheetTags);
    this.sheet.classList.add("show");
    if (!TOUCH) setTimeout(() => this.sheetIn.focus(), 0); // no surprise keyboard on phones
    return true;
  }

  /** Keys while the sheet is open and the caption isn't focused: Enter = post, Esc = keep private. */
  sheetKey(code: string): void {
    if (this.tagging?.key(code)) return;
    if (code === "Enter" || code === "NumpadEnter") void this.submit();
    else if (code === "Escape") this.closeSheet(true);
  }

  closeSheet(kept: boolean): void {
    if (!this.sheetOpen) return;
    this.sheet.classList.remove("show");
    this.sheetIn.blur();
    this.sheetImg.removeAttribute("src");
    this.pending = null;
    if (kept) this.o.toast("Kept private. Your secret is safe with the reindeer.", "info");
  }

  private async submit(): Promise<void> {
    const p = this.pending;
    if (!p || this.posting) return;
    this.posting = true;
    this.sheetGo.disabled = true;
    this.sheetSt.classList.remove("bad");
    this.sheetSt.textContent = "Posting…";
    const r = await this.api<{ post?: FeedPost; error?: string }>("POST", "", {
      img: p.jpeg.slice(p.jpeg.indexOf(",") + 1),
      cap: this.sheetIn.value,
      ...p.meta,
      ...this.tagging?.body(),
    });
    this.posting = false;
    if (this.pending !== p) return; // closed meanwhile
    if (r?.post) {
      this.st.mine.push(r.post.id);
      if (this.st.mine.length > 60) this.st.mine.splice(0, this.st.mine.length - 60);
      this.st.noted = true;
      // (frosta) counts for achievements / daily challenges unless it follows the last counted post too closely
      const now = Date.now();
      const counts = now - this.st.counted >= FEED_COUNT_GAP_MS;
      if (counts) this.st.counted = now;
      this.save();
      if (counts) stat({ k: "post", day: new Date(now).toISOString().slice(0, 10), subject: p.subject });
      this.newest = Math.max(this.newest, r.post.id);
      this.closeSheet(false);
      this.o.toast("Posted to Frostagram. Fame is one reindeer away.", "good");
      this.o.onPosted?.();
      return;
    }
    this.sheetGo.disabled = false;
    this.sheetGo.textContent = "Retry";
    this.sheetSt.classList.add("bad");
    this.sheetSt.textContent = r?.error ?? "Offline — the feed needs a connection";
  }

  // ------------------------------------------------------------------ HTTP

  private async api<T>(
    method: string,
    path: string,
    body?: unknown,
    q: Record<string, string> = {},
  ): Promise<(T & { error?: string; status?: number }) | null> {
    const qs = new URLSearchParams({ room: this.o.net.client.room, ...q }).toString();
    try {
      const res = await fetch(`${this.base}${path}?${qs}`, {
        method,
        headers: { "x-feed-key": this.st.key, ...(body ? { "content-type": "application/json" } : {}) },
        body: body ? JSON.stringify(body) : undefined,
        cache: "no-store",
      });
      let j: Record<string, unknown> = {};
      try {
        j = (await res.json()) as Record<string, unknown>;
      } catch {
        j = { error: res.ok ? undefined : `Server said ${res.status}` };
      }
      if (!res.ok) this.lastError = String(j.error ?? res.status);
      return { ...(j as T), status: res.status } as T & { error?: string; status?: number };
    } catch {
      this.lastError = "network";
      return null;
    }
  }

  // ------------------------------------------------------------------ live pushes

  onPush(m: unknown[]): void {
    if (m[0] === "p" && typeof m[1] === "number") {
      if (this.st.mine.includes(m[1])) return;
      const pill = !!this.view && m[1] > this.newest;
      if (pill) this.view?.pill.classList.add("show");
      if (this.tagging?.post(m, !!this.view)) return;
      if (!this.view && m[1] > this.st.seen && typeof m[2] === "string" && m[2] !== this.o.net.id.nick) {
        // (notif) a post by somebody else: one line (a burst becomes "N new photos")
        notify({ app: "feed", key: "feed.post", text: `${m[2].slice(0, 16)} posted a photo`, many: (n) => `${n} new photos on Frostagram`, item: m[1] });
      }
    } else if (m[0] === "l" && typeof m[1] === "number" && typeof m[3] === "number") {
      const likes = m[3];
      const card = this.view?.list.querySelector<HTMLElement>(`.fg-post[data-id="${m[1]}"] .fg-like span`);
      if (card) card.textContent = String(likes);
      if (!this.st.mine.includes(m[1])) return;
      // (frosta) a like by somebody else (the server pushes no others): once per liker per post; best = likes minus mine
      const lk = `${m[1]}:${String(m[2] ?? "")}`;
      const first = !this.likesIn.has(lk);
      if (first) this.likesIn.add(lk), stat({ k: "likeIn" });
      const others = likes - (this.st.selfLiked.includes(m[1]) ? 1 : 0);
      stat({ k: "best", n: others });
      // (notif) a like (once per liker per post) and a like milestone, as phone notifications; the old toast when they're off
      const ms = [5, 10, 25, 50, 100].includes(others) && !this.told.has(`${m[1]}:${others}`);
      if (ms) this.told.add(`${m[1]}:${others}`);
      if (ms && notify({ app: "feed", key: "feed.milestone", text: `Your photo hit ${others} likes`, item: m[1] })) return;
      if (
        first &&
        notify({
          app: "feed",
          key: "feed.like",
          text: `${String(m[2] ?? "Someone").slice(0, 16)} liked your photo`,
          many: (n) => `${n} new likes on your photos`,
          item: m[1],
        })
      )
        return;
      if (!first) return;
      // quiet + coalesced: at most one toast every 8 s
      const now = performance.now();
      const who = String(m[2] ?? "Someone").slice(0, 16);
      this.likeToast.n++;
      this.likeToast.last = who;
      if (now - this.likeToast.t < 8000) return;
      const n = this.likeToast.n;
      this.likeToast = { t: now, n: 0, last: "" };
      this.o.toast(n > 1 ? `${who} and ${n - 1} more liked your Frostagram post` : `${who} liked your Frostagram post (${likes})`, "info");
    }
  }

  // ------------------------------------------------------------------ feed view

  /** Fill the phone's feed screen. head = the phone header (tabs go there). */
  render(body: HTMLElement, head: HTMLElement, camera: () => void): void {
    this.teardown();
    const gen = ++this.gen;
    const tabs = document.createElement("span");
    tabs.className = "fg-tabs";
    tabs.innerHTML = `<button data-t="cam" title="Camera (C)">Camera</button><button class="on" title="Feed (G)">Feed</button>`; // (frosta) C
    tabs.querySelector<HTMLButtonElement>("[data-t=cam]")!.onclick = camera;
    head.append(tabs);
    body.style.gap = "0";
    if (!this.o.net.client.isOnline) {
      body.innerHTML = `<div class="ph-card">Offline — the feed needs a connection.<br><br>Private snaps still work: Camera, then Space.</div>`;
      return;
    }
    body.innerHTML = `<div class="fg-pill">New posts ↑</div><div class="fg-list"></div><div class="fg-end">Loading…</div>`;
    const list = body.querySelector<HTMLElement>(".fg-list")!;
    const pill = body.querySelector<HTMLElement>(".fg-pill")!;
    const end = body.querySelector<HTMLElement>(".fg-end")!;
    // images only while near the viewport (few decoded bitmaps in memory: iPhones)
    const io = new IntersectionObserver(
      (es) => {
        for (const e of es) {
          const img = e.target as HTMLImageElement;
          if (e.isIntersecting) {
            if (!img.getAttribute("src")) img.src = img.dataset.src!;
          } else if (img.getAttribute("src")) img.removeAttribute("src");
        }
      },
      { root: body, rootMargin: "500px 0px" },
    );
    const more = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && this.hasMore && void this.load(gen, false), {
      root: body,
      rootMargin: "300px 0px",
    });
    more.observe(end);
    this.view = { body, list, pill, end, io, more };
    pill.onclick = () => {
      pill.classList.remove("show");
      body.scrollTop = 0;
      void this.load(gen, true);
    };
    void this.load(gen, true);
  }

  /** (notif) scroll to this post when the feed next loads (opened from a notification) */
  focus(id: number): void {
    this.want = id;
  }

  /** Leaving the feed screen: drop observers and image references. */
  teardown(): void {
    if (!this.view) return;
    this.view.io.disconnect();
    this.view.more.disconnect();
    this.view.list.querySelectorAll("img").forEach((i) => i.removeAttribute("src"));
    this.view = null;
  }

  private async load(gen: number, fresh: boolean): Promise<void> {
    if (this.loading && !fresh) return;
    this.loading = true;
    const r = await this.api<{ posts?: FeedPost[]; more?: boolean }>("GET", "", undefined, {
      n: String(FEED_PAGE),
      ...(fresh ? {} : { before: String(this.oldest) }),
    });
    this.loading = false;
    const v = this.view;
    if (!v || gen !== this.gen) return;
    if (!r || !r.posts) {
      if (fresh) v.list.innerHTML = "";
      v.end.textContent = r ? (r.error ?? "The feed is having a sauna break.") : "Offline — the feed needs a connection.";
      return;
    }
    if (fresh) {
      v.list.querySelectorAll("img").forEach((i) => (v.io.unobserve(i), i.removeAttribute("src")));
      v.list.innerHTML = "";
      this.oldest = 0;
    }
    for (const p of r.posts) {
      v.list.append(this.card(p));
      if (p.mine) {
        // (frosta) likes from others on my posts (my own like taken off)
        this.selfMark(p.id, p.liked);
        stat({ k: "best", n: p.likes - (p.liked ? 1 : 0) });
      }
      this.newest = Math.max(this.newest, p.id);
      this.oldest = this.oldest ? Math.min(this.oldest, p.id) : p.id;
    }
    this.hasMore = !!r.more;
    if (fresh && this.want) {
      // (notif) opened from a notification: that post, highlighted
      const el = v.list.querySelector<HTMLElement>(`.fg-post[data-id="${this.want}"]`);
      this.want = 0;
      if (el) {
        el.classList.add("fg-hi");
        requestAnimationFrame(() => el.scrollIntoView({ block: "start" }));
        setTimeout(() => el.classList.remove("fg-hi"), 2500);
      }
    }
    if (fresh && this.newest > this.st.seen) (this.st.seen = this.newest), this.save(); // (frosta)
    v.end.textContent = this.hasMore
      ? "Loading…"
      : v.list.children.length
        ? "That's all. Go make memories."
        : "No posts yet. Be the first: Camera, Space, Post.";
    // the sentinel may still be in view after a short page: keep going
    if (this.hasMore)
      requestAnimationFrame(() => {
        if (this.view !== v || gen !== this.gen) return;
        const b = v.body.getBoundingClientRect(),
          e = v.end.getBoundingClientRect();
        if (e.top < b.bottom + 300) void this.load(gen, false);
      });
  }

  /** (frosta) remember whether I liked one of my own posts (its like is not counted as from others) */
  private selfMark(id: number, on: boolean): void {
    const has = this.st.selfLiked.includes(id);
    if (on === has) return;
    if (on) this.st.selfLiked.push(id);
    else this.st.selfLiked.splice(this.st.selfLiked.indexOf(id), 1);
    if (this.st.selfLiked.length > 60) this.st.selfLiked.splice(0, this.st.selfLiked.length - 60);
    this.save();
  }

  private card(p: FeedPost): HTMLElement {
    const el = document.createElement("div");
    el.className = "fg-post";
    el.dataset.id = String(p.id);
    // all user text via textContent (escaped by construction)
    el.innerHTML =
      `<div class="fg-ph"><i></i><b></b><span class="m"></span><button class="fg-more" title="More">⋯</button></div>` +
      `<div class="fg-menu"></div><div class="fg-img"><img alt="" decoding="async" width="560" height="560"></div>` +
      `<div class="fg-act"><button class="fg-like" title="Like">${HEART}<span></span></button><span class="m"></span></div>` +
      `<div class="fg-cap"></div><div class="fg-meta"></div>`;
    el.querySelector<HTMLElement>(".fg-ph i")!.style.background = `#${p.col.toString(16).padStart(6, "0")}`;
    el.querySelector(".fg-ph b")!.textContent = p.mine ? `${p.nick} (you)` : p.nick;
    el.querySelector(".fg-ph .m")!.textContent = ago(p.ts);
    const img = el.querySelector("img")!;
    img.dataset.src = `${this.base}/${p.id}.jpg`;
    img.alt = p.cap ? `${p.nick}: ${p.cap}` : `Snap by ${p.nick}`;
    this.view?.io.observe(img);
    const cap = el.querySelector<HTMLElement>(".fg-cap")!;
    if (p.cap) cap.textContent = p.cap;
    else cap.remove();
    if (FROSTATAG_ENABLED && p.tags?.length) {
      const tags = document.createElement("div");
      tags.className = "fg-tags";
      tags.textContent = `with ${p.tags.join(", ")}`;
      // under the name, so a post opened from a tag banner shows the tag without scrolling
      el.querySelector(".fg-ph")!.after(tags);
    }
    el.querySelector(".fg-meta")!.textContent = [p.place, p.gtime, p.filter !== "Raw" ? p.filter : ""].filter(Boolean).join(" · ");
    const like = el.querySelector<HTMLButtonElement>(".fg-like")!;
    const cnt = like.querySelector("span")!;
    const setLike = (on: boolean, n: number) => {
      like.classList.toggle("on", on);
      like.title = on ? "Unlike" : "Like";
      cnt.textContent = String(n);
    };
    setLike(p.liked, p.likes);
    like.onclick = async () => {
      const on = !like.classList.contains("on");
      const n = Number(cnt.textContent) + (on ? 1 : -1);
      setLike(on, Math.max(0, n)); // optimistic
      const r = await this.api<{ liked?: boolean; likes?: number }>("POST", `/${p.id}/like`, undefined, { nick: this.o.net.id.nick });
      if (r && typeof r.likes === "number") {
        setLike(!!r.liked, r.likes);
        if (p.mine)
          this.selfMark(p.id, !!r.liked); // (frosta) liking your own post counts for nothing
        else if (r.liked) stat({ k: "liked", id: p.id }); // (frosta)
      } else setLike(!on, Math.max(0, n + (on ? -1 : 1)));
    };
    const menu = el.querySelector<HTMLElement>(".fg-menu")!;
    const gone = (text: string) => {
      this.view?.io.unobserve(img);
      img.removeAttribute("src");
      const g = document.createElement("div");
      g.className = "fg-gone";
      g.textContent = text;
      el.replaceWith(g);
    };
    if (p.mine) {
      menu.innerHTML = `<button data-m="del">Delete</button>`;
      const del = menu.querySelector<HTMLButtonElement>("[data-m=del]")!;
      del.onclick = async () => {
        if (del.dataset.sure !== "1") return void ((del.dataset.sure = "1"), (del.textContent = "Delete? Tap again"));
        const r = await this.api<{ ok?: boolean }>("DELETE", `/${p.id}`);
        if (r?.ok) gone("Deleted.");
        else this.o.toast(r?.error ?? "Couldn't delete: offline?", "bad");
      };
    } else {
      menu.innerHTML = `<button data-m="report">Report</button><button data-m="hide">Hide</button>`;
      menu.querySelectorAll<HTMLButtonElement>("button").forEach((b) => {
        b.onclick = async () => {
          const kind = b.dataset.m === "report" ? "report" : "hide";
          gone(kind === "report" ? "Reported. Hidden for you. Kiitos." : "Hidden."); // hide right away; the server remembers
          const r = await this.api<{ ok?: boolean }>("POST", `/${p.id}/flag`, { kind });
          if (!r?.ok) this.o.toast(r?.error ?? "Offline: it'll be back next time.", "bad");
        };
      });
    }
    el.querySelector<HTMLButtonElement>(".fg-more")!.onclick = () => menu.classList.toggle("show");
    return el;
  }
}

function ago(ts: number): string {
  const m = Math.max(0, Math.round((Date.now() - ts) / 60000));
  if (m < 1) return "now";
  if (m < 60) return `${m} min`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h} h` : `${Math.round(h / 24)} d`;
}
