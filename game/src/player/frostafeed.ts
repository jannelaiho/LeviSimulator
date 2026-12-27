import { keyText } from "../ui/keyLayout";
import { apiAddress } from "../net/serverAddress";
import { drawFiltered } from "../canvasFilter";
import { dateOf } from "../daily/clock";
import type { Net } from "../net";
import { FEED_CAPTION_MAX, FEED_COMMENT_MAX, FEED_KEY_RE, FEED_PAGE, type FeedComment, type FeedPost, readCommentPush } from "../net/feedProto";
import { addSettingToggle } from "../ui/audioSettings";
import { TOUCH } from "../ui/device";
import { notify } from "../ui/notif";
import { newerUntil, type VillagePost } from "../villagefeed/posts";

const STORE = "levi.feed";
export const FEED_COUNT_GAP_MS = 3 * 60_000;

export type FeedStat =
  | { k: "post"; day: string; counts: boolean; subject: string | null; moments?: readonly string[] }
  | { k: "best"; n: number }
  | { k: "likeIn" }
  | { k: "liked"; id: number };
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
.fg-sheet b{font:600 16px/1 var(--f-display)}
.fg-sheet .note{font-size:12px;color:var(--sign)}
.fg-sheet .note.quiet{color:var(--muted)}
.fg-sheet input{font:inherit;font-size:14px;padding:6px 8px;border-radius:var(--r-sm) var(--r-sm) 0 0;border:0;border-bottom:2px solid var(--paper);background:rgba(255,255,255,.08);color:var(--paper);outline:none;min-width:0}
.fg-sheet input:focus{border-bottom-color:var(--sign)}
.fg-sheet .row{display:flex;gap:6px}
.fg-sheet button{all:unset;cursor:pointer;border-radius:var(--r-sm);padding:8px 11px 6px;font:600 15px/1 var(--f-display);background:rgba(255,255,255,.1);text-align:center}
.fg-sheet button.go{background:var(--sign);color:var(--ink)}
.fg-sheet button:focus-visible,.fg-sheet button:hover{outline:2px solid var(--paper)}
.fg-sheet button[disabled]{opacity:.5;cursor:default}
.fg-sheet .st{font-size:12px;color:var(--muted);min-height:1em}
.fg-sheet .st.bad{color:var(--bad)}
.fg-tabs{margin-left:auto;display:flex;gap:4px}
.ph-head .fg-tabs button.on{background:var(--sign)}
html.touch .ph-head .fg-tabs button{padding:0 11px;font-size:14px}
html.phone .ph-head .fg-tabs button.on{display:none}
html.phone .ph-head:has(.fg-tabs)>span:not(.fg-tabs){display:none}
.fg-list{display:flex;flex-direction:column;gap:12px}
.fg-post{display:flex;flex-direction:column;gap:6px;padding:10px;border-radius:12px;background:#fff;border:1px solid rgba(35,42,51,.09)}
.fg-ph{display:flex;align-items:center;gap:6px;font-size:12.5px}
.fg-ph i{width:14px;height:14px;flex:none;border-radius:50%;box-shadow:0 0 0 1px rgba(35,42,51,.3)}
.fg-ph b{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fg-ph .m{opacity:.7;font-size:11px;white-space:nowrap}
.fg-post button{all:unset;cursor:pointer}
.fg-post button:focus-visible{outline:2px solid #232a33}
.fg-post .fg-more{padding:0 6px;font:700 16px/1 var(--f-body)}
.fg-img{position:relative;width:100%;aspect-ratio:1;border-radius:8px;overflow:hidden;background:#aab493}
.fg-img img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;display:block}
.fg-img img:not([src]){visibility:hidden}
.fg-cap{word-wrap:break-word;font-size:13px}
.fg-vil .fg-cap{font-size:14.5px;line-height:1.35}
.fg-meta{font-size:11px;opacity:.7;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fg-act{display:flex;align-items:center;gap:10px;font:600 13px/1 var(--f-display)}
.fg-post .fg-like{display:inline-flex;align-items:center;gap:5px;padding:4px 6px 2px 2px}
.fg-like svg{width:18px;height:18px;fill:none;stroke:#232a33;stroke-width:2}
.fg-like.on svg{fill:#c0202c;stroke:#c0202c}
html.touch .fg-post :is(.fg-like,.fg-cmt,.fg-more){min-width:44px;min-height:40px;box-sizing:border-box}
html.touch .fg-post .fg-more{display:grid;place-items:center}
.fg-menu{display:none;gap:6px}
.fg-menu.show{display:flex;flex-wrap:wrap}
.fg-menu button{padding:6px 10px;border-radius:8px;background:#232a33;color:#f2f4f6;font:600 12px/1 var(--f-display);}
.fg-gone{font-size:11.5px;opacity:.65;font-style:italic;padding:2px 0}
.fg-pill{position:sticky;top:0;z-index:2;align-self:center;display:none;padding:7px 14px;border-radius:999px;background:#c0202c;color:#fff;font:600 12px/1 var(--f-display);cursor:pointer;box-shadow:0 2px 6px #0004}
.fg-pill.show{display:block}
.fg-end{font-size:11px;opacity:.6;text-align:center;padding:6px 0 10px}
.fg-sheet .fg-tagrow:empty{display:none}
.fg-tags{font-size:12px;margin-top:-2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fg-post.fg-hi{outline:3px solid #c0202c;outline-offset:3px} /* the post a notification opened */
.fg-post .fg-cmt{display:inline-flex;align-items:center;gap:5px;padding:4px 6px 2px 2px}
.fg-cmt svg{width:18px;height:18px;fill:none;stroke:#232a33;stroke-width:2}
.fg-cmt.on svg{fill:#232a33}
.fg-cmts{display:none;flex-direction:column;gap:5px;padding:4px 0 2px;border-top:1px solid rgba(35,42,51,.09)}
.fg-cmts.show{display:flex}
.fg-c{display:flex;align-items:flex-start;gap:6px;font-size:12.5px;line-height:1.3}
.fg-c i{width:10px;height:10px;flex:none;margin-top:3px;border-radius:50%;box-shadow:0 0 0 1px rgba(35,42,51,.3)}
.fg-c .t{flex:1;min-width:0;word-wrap:break-word}
.fg-c .t b{margin-right:5px}
.fg-c .m{opacity:.6;font-size:11px;white-space:nowrap}
.fg-c .fg-cx{padding:0 4px;font:700 13px/1 var(--f-body);opacity:.7}
.fg-c .fg-cx.sure{opacity:1;padding:3px 8px;border-radius:6px;background:#232a33;color:#f2f4f6;font:600 11px/1 var(--f-display);}
.fg-cnone{font-size:11.5px;opacity:.65;font-style:italic}
.fg-cin{display:flex;gap:6px;align-items:center}
.fg-cin input{flex:1;min-width:0;font:inherit;font-size:13px;padding:7px 10px;border:1px solid rgba(35,42,51,.2);border-radius:10px;background:#f6f8fa;color:#232a33;outline:none}
.fg-post .fg-cin button{padding:7px 12px;border-radius:10px;background:#232a33;color:#f2f4f6;font:600 12px/1 var(--f-display);}
.fg-post .fg-cin button[disabled]{opacity:.5;cursor:default}
.fg-cst{font-size:11.5px;color:#c0202c;min-height:0}
.fg-cst:empty{display:none}
.ph-head .fg-tabs button[data-t=cam]{box-shadow:inset 0 0 0 1.5px currentColor} /* the camera, one obvious tap from the feed */
`;

const BUBBLE = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5.5h16v10.5H10l-4.5 4v-4H4z"/></svg>`;
const HEART = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.5s-7.5-4.6-9.3-9.2C1.4 7.9 3.6 4.5 7 4.5c2.1 0 3.6 1.1 5 3 1.4-1.9 2.9-3 5-3 3.4 0 5.6 3.4 4.3 6.8-1.8 4.6-9.3 9.2-9.3 9.2z"/></svg>`;

interface Store {
  prompt: boolean;
  noted: boolean;
  mine: number[];
  key: string;
  counted: number;
  selfLiked: number[];
  seen: number;
}

function loadStore(): Store {
  let s: Partial<Store> = {};
  try {
    s = JSON.parse(localStorage.getItem(STORE) ?? "{}") as Partial<Store>;
  } catch {}
  const key =
    typeof s.key === "string" && FEED_KEY_RE.test(s.key)
      ? s.key
      : Array.from(crypto.getRandomValues(new Uint8Array(32)), (b) => (b % 36).toString(36)).join("");
  const nums = (v: unknown) => (Array.isArray(v) ? v.filter((n): n is number => typeof n === "number").slice(-60) : []);
  return {
    prompt: s.prompt !== false,
    noted: !!s.noted,
    mine: nums(s.mine),
    key,
    counted: Number(s.counted) || 0,
    selfLiked: nums(s.selfLiked),
    seen: Number(s.seen) || 0,
  };
}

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
    drawFiltered(g, filterCss, gl, [sx, sy, side, side], [0, 0, N, N]);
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
    c.width = c.height = 0;
    if (out.length * 0.75 < 62_000) break;
  }
  return out;
}

export interface FeedTagging {
  offer(row: HTMLElement): void;
  body(): { tags: string[]; ft: string } | null;
  key(code: string): boolean;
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
  private base = apiAddress("/api/feed");
  private sheet: HTMLDivElement;
  private sheetImg: HTMLImageElement;
  private sheetIn: HTMLInputElement;
  private sheetNote: HTMLElement;
  private sheetSt: HTMLElement;
  private sheetGo: HTMLButtonElement;
  private pending: { jpeg: string; meta: PostMeta; subject: string | null; moments: readonly string[] } | null = null; // subject, moments: what was in frame (never sent)
  private posting = false;
  private view: { body: HTMLElement; list: HTMLElement; pill: HTMLElement; end: HTMLElement; io: IntersectionObserver; more: IntersectionObserver } | null =
    null;
  private oldest = 0;
  private newest = 0;
  private hasMore = false;
  private loading = false;
  private gen = 0;
  private likeToast = { t: 0, n: 0, last: "" };
  private likesIn = new Set<string>();
  private told = new Set<string>();
  private want = 0;
  lastError = "";
  readonly comments = true;
  tagging: FeedTagging | null = null;
  private sheetTags: HTMLElement;
  villagers: (() => readonly VillagePost[]) | null = null;
  private village: readonly VillagePost[] = [];
  private villageAt = 0;

  constructor(
    private o: {
      net: Net;
      toast: (text: string, kind?: "info" | "good" | "bad") => void;
      overlay: HTMLElement;
      onPosted?: () => void;
      /** Answers whether it has told the player something, so that the feed adds nothing. */
      onSheetClosed?: () => boolean;
    },
  ) {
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
      "online",
      "Frostagram: offer to post snaps",
      () => this.st.prompt,
      (on) => ((this.st.prompt = on), this.save()),
    );
  }

  private save(): void {
    try {
      localStorage.setItem(STORE, JSON.stringify(this.st));
    } catch {}
  }

  get prompts(): boolean {
    return this.st.prompt;
  }

  isMine(id: number): boolean {
    return this.st.mine.includes(id);
  }

  get seenId(): number {
    return this.st.seen;
  }

  get sheetOpen(): boolean {
    return this.sheet.classList.contains("show");
  }

  offer(jpeg: string, meta: PostMeta, subject: string | null = null, moments: readonly string[] = [], suggestion = "", focus = true): boolean {
    if (!this.st.prompt || !this.o.net.client.isOnline) return false;
    this.pending = { jpeg, meta, subject, moments };
    this.sheetImg.src = jpeg;
    this.sheetIn.value = suggestion;
    this.sheetNote.textContent = this.st.noted ? "Visible to all players" : "Posts are visible to all players.";
    this.sheetNote.classList.toggle("quiet", this.st.noted);
    this.sheetSt.textContent = "";
    this.sheetSt.classList.remove("bad");
    this.sheetGo.disabled = false;
    this.sheetGo.textContent = "Post";
    this.tagging?.offer(this.sheetTags);
    this.sheet.classList.add("show");
    if (!TOUCH && focus) setTimeout(() => this.sheetIn.focus(), 0);
    return true;
  }

  sheetKey(code: string): void {
    if (this.tagging?.key(code)) return;
    if (code === "Enter" || code === "NumpadEnter") void this.submit();
    else if (code === "Escape") this.closeSheet(true);
  }

  closeSheet(kept: boolean): void {
    if (!this.sheetOpen) return;
    this.sheet.classList.remove("show");
    const told = this.o.onSheetClosed?.();
    this.sheetIn.blur();
    this.sheetImg.removeAttribute("src");
    this.pending = null;
    if (kept && !told) this.o.toast("Kept private. Your secret is safe with the reindeer.", "info");
  }

  private recordPost(id: number, subject: string | null, moments: readonly string[] = []): void {
    this.st.mine.push(id);
    if (this.st.mine.length > 60) this.st.mine.splice(0, this.st.mine.length - 60);
    this.st.noted = true;
    // a post soon after the last counted one adds nothing to the totals, but what it shows for the first time still counts
    const now = Date.now();
    const counts = now - this.st.counted >= FEED_COUNT_GAP_MS;
    if (counts) this.st.counted = now;
    this.save();
    stat({ k: "post", day: dateOf(now), counts, subject, moments });
    this.newest = Math.max(this.newest, id);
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
    if (this.pending !== p) return;
    if (r?.post) {
      this.recordPost(r.post.id, p.subject, p.moments);
      this.closeSheet(false);
      this.o.toast("Posted. Fame is one reindeer away.", "good");
      this.o.onPosted?.();
      return;
    }
    this.sheetGo.disabled = false;
    this.sheetGo.textContent = "Retry";
    this.sheetSt.classList.add("bad");
    this.sheetSt.textContent = r?.error ?? "Offline — the feed needs a connection";
  }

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
        // not the feed's own answer: a refusal from in front of it, or a crash
        if (!res.ok) {
          this.lastError = String(res.status);
          return null;
        }
      }
      if (!res.ok) this.lastError = String(j.error ?? res.status);
      return { ...(j as T), status: res.status } as T & { error?: string; status?: number };
    } catch {
      this.lastError = "network";
      return null;
    }
  }

  onPush(m: unknown[]): void {
    if (m[0] === "p" && typeof m[1] === "number") {
      if (this.st.mine.includes(m[1])) return;
      if (typeof m[2] === "string" && this.muted(m[2])) return;
      const pill = !!this.view && m[1] > this.newest;
      if (pill) this.view?.pill.classList.add("show");
      if (this.tagging?.post(m, !!this.view)) return;
      if (!this.view && m[1] > this.st.seen && typeof m[2] === "string" && m[2] !== this.o.net.id.nick) {
        notify({ app: "feed", key: "feed.post", text: `${m[2].slice(0, 16)} posted a photo`, many: (n) => `${n} new photos on Frostagram`, item: m[1] });
      }
    } else if (m[0] === "c") {
      this.onComment(m);
    } else if (m[0] === "l" && typeof m[1] === "number" && typeof m[3] === "number") {
      const likes = m[3];
      const card = this.view?.list.querySelector<HTMLElement>(`.fg-post[data-id="${m[1]}"] .fg-like span`);
      if (card) card.textContent = String(likes);
      if (!this.st.mine.includes(m[1]) || this.muted(String(m[2] ?? ""))) return;
      const lk = `${m[1]}:${String(m[2] ?? "")}`;
      const first = !this.likesIn.has(lk);
      if (first) this.likesIn.add(lk), stat({ k: "likeIn" });
      const others = likes - (this.st.selfLiked.includes(m[1]) ? 1 : 0);
      stat({ k: "best", n: others });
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

  private onComment(m: unknown[]): void {
    const c = readCommentPush(m);
    if (!c || this.muted(c.nick)) return;
    const self = c.nick === this.o.net.id.nick;
    const card = this.view?.list.querySelector<HTMLElement>(`.fg-post[data-id="${c.post}"]`);
    if (card) {
      const n = card.querySelector(".fg-cmt span");
      if (n) n.textContent = String(c.count);
      if (!self && card.querySelector(".fg-cmts.show")) void this.loadComments(card, c.post);
    }
    if (!self && this.st.mine.includes(c.post))
      notify({
        app: "feed",
        key: "feed.comment",
        text: `${c.nick.slice(0, 16)} commented on your photo`,
        many: (n) => `${n} new comments on your photos`,
        item: c.post,
      });
  }

  render(body: HTMLElement, head: HTMLElement, camera: () => void): void {
    this.teardown();
    const gen = ++this.gen;
    const tabs = document.createElement("span");
    tabs.className = "fg-tabs";
    tabs.innerHTML = `<button data-t="cam" title="${keyText("Camera (C)")}">Camera</button><button class="on" title="${keyText("Feed (G)")}">Feed</button>`;
    tabs.querySelector<HTMLButtonElement>("[data-t=cam]")!.onclick = camera;
    head.append(tabs);
    body.style.gap = "0";
    if (!this.o.net.client.isOnline) {
      body.innerHTML = `<div class="ph-card">Offline. Private snaps still work.</div>`;
      return;
    }
    body.innerHTML = `<div class="fg-pill">New posts ↑</div><div class="fg-list"></div><div class="fg-end">Loading…</div>`;
    const list = body.querySelector<HTMLElement>(".fg-list")!;
    const pill = body.querySelector<HTMLElement>(".fg-pill")!;
    const end = body.querySelector<HTMLElement>(".fg-end")!;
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

  focus(id: number): void {
    this.want = id;
  }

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
      this.village = this.villagers?.() ?? [];
      this.villageAt = 0;
    }
    for (const p of r.posts) {
      this.villageSince(v.list, p.ts);
      if (p.mine || !this.muted(p.nick)) v.list.append(this.card(p));
      if (p.mine) {
        this.selfMark(p.id, p.liked);
        stat({ k: "best", n: p.likes - (p.liked ? 1 : 0) });
      }
      this.newest = Math.max(this.newest, p.id);
      this.oldest = this.oldest ? Math.min(this.oldest, p.id) : p.id;
    }
    this.hasMore = !!r.more;
    if (!this.hasMore) this.villageSince(v.list, Number.NEGATIVE_INFINITY);
    if (fresh && this.want) {
      const el = v.list.querySelector<HTMLElement>(`.fg-post[data-id="${this.want}"]`);
      this.want = 0;
      if (el) {
        el.classList.add("fg-hi");
        requestAnimationFrame(() => el.scrollIntoView({ block: "start" }));
        setTimeout(() => el.classList.remove("fg-hi"), 2500);
      }
    }
    if (fresh && this.newest > this.st.seen) (this.st.seen = this.newest), this.save();
    v.end.textContent = this.hasMore
      ? "Loading…"
      : v.list.querySelector(".fg-post:not(.fg-vil)")
        ? "That's all. Go make memories."
        : "No posts yet. Be the first.";
    if (this.hasMore)
      requestAnimationFrame(() => {
        if (this.view !== v || gen !== this.gen) return;
        const b = v.body.getBoundingClientRect(),
          e = v.end.getBoundingClientRect();
        if (e.top < b.bottom + 300) void this.load(gen, false);
      });
  }

  private villageSince(list: HTMLElement, ts: number): void {
    const end = newerUntil(this.village, this.villageAt, ts);
    while (this.villageAt < end) {
      const p = this.village[this.villageAt++];
      const el = document.createElement("div");
      el.className = "fg-post fg-vil";
      el.innerHTML = `<div class="fg-ph"><i></i><b></b><span class="m"></span></div><div class="fg-cap"></div><div class="fg-meta"></div>`;
      el.querySelector<HTMLElement>(".fg-ph i")!.style.background = `#${p.col.toString(16).padStart(6, "0")}`;
      el.querySelector(".fg-ph b")!.textContent = p.nick;
      el.querySelector(".fg-ph .m")!.textContent = ago(p.ts);
      el.querySelector(".fg-cap")!.textContent = p.cap;
      el.querySelector(".fg-meta")!.textContent = `${p.place} · villager`;
      list.append(el);
    }
  }

  private selfMark(id: number, on: boolean): void {
    const has = this.st.selfLiked.includes(id);
    if (on === has) return;
    if (on) this.st.selfLiked.push(id);
    else this.st.selfLiked.splice(this.st.selfLiked.indexOf(id), 1);
    if (this.st.selfLiked.length > 60) this.st.selfLiked.splice(0, this.st.selfLiked.length - 60);
    this.save();
  }

  private dropMuted(): void {
    for (const el of this.view?.list.querySelectorAll<HTMLElement>(".fg-post[data-nick]") ?? []) {
      if (!this.muted(el.dataset.nick ?? "")) continue;
      const img = el.querySelector(".fg-img img");
      if (img) this.view?.io.unobserve(img);
      el.remove();
    }
  }

  private muted(nick: string): boolean {
    return this.o.net.mutes.hasName(nick);
  }

  private card(p: FeedPost): HTMLElement {
    const el = document.createElement("div");
    el.className = "fg-post";
    el.dataset.id = String(p.id);
    if (!p.mine) el.dataset.nick = p.nick;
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
    if (p.tags?.length) {
      const tags = document.createElement("div");
      tags.className = "fg-tags";
      tags.textContent = `with ${p.tags.join(", ")}`;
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
      setLike(on, Math.max(0, n));
      const r = await this.api<{ liked?: boolean; likes?: number }>("POST", `/${p.id}/like`, undefined, { nick: this.o.net.id.nick });
      if (r && typeof r.likes === "number") {
        setLike(!!r.liked, r.likes);
        if (p.mine) this.selfMark(p.id, !!r.liked);
        else if (r.liked) stat({ k: "liked", id: p.id });
      } else {
        setLike(!on, Math.max(0, n + (on ? -1 : 1)));
        if (r?.error) this.o.toast(r.error, "bad");
      }
    };
    this.commentsUi(el, p);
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
      menu.innerHTML = `<button data-m="report">Report</button><button data-m="hide">Hide</button><button data-mute></button>`;
      const mute = menu.querySelector<HTMLButtonElement>("[data-mute]")!;
      mute.textContent = `Mute ${p.nick}`;
      mute.onclick = () => {
        this.o.net.setMutedName(p.nick, true);
        this.dropMuted();
      };
      menu.querySelectorAll<HTMLButtonElement>("button[data-m]").forEach((b) => {
        b.onclick = async () => {
          const kind = b.dataset.m === "report" ? "report" : "hide";
          gone(kind === "report" ? "Reported. Hidden for you. Kiitos." : "Hidden.");
          const r = await this.api<{ ok?: boolean }>("POST", `/${p.id}/flag`, { kind });
          if (!r?.ok) this.o.toast(r?.error ?? "Offline: it'll be back next time.", "bad");
        };
      });
    }
    el.querySelector<HTMLButtonElement>(".fg-more")!.onclick = () => menu.classList.toggle("show");
    return el;
  }

  private commentsUi(el: HTMLElement, p: FeedPost): void {
    const btn = document.createElement("button");
    btn.className = "fg-cmt";
    btn.title = "Comments";
    btn.innerHTML = `${BUBBLE}<span></span>`;
    btn.querySelector("span")!.textContent = String(p.comments ?? 0);
    el.querySelector(".fg-like")!.after(btn);
    const box = document.createElement("div");
    box.className = "fg-cmts";
    box.innerHTML =
      `<div class="fg-clist"></div><div class="fg-cst"></div>` +
      `<div class="fg-cin"><input type="text" maxlength="${FEED_COMMENT_MAX}" placeholder="Add a comment" autocomplete="off" spellcheck="false" enterkeyhint="send">` +
      `<button>Send</button></div>`;
    el.append(box);
    const input = box.querySelector("input")!;
    const send = box.querySelector<HTMLButtonElement>(".fg-cin button")!;
    const status = box.querySelector<HTMLElement>(".fg-cst")!;
    btn.onclick = () => {
      const open = !box.classList.contains("show");
      box.classList.toggle("show", open);
      btn.classList.toggle("on", open);
      if (!open) return input.blur();
      void this.loadComments(el, p.id);
      if (!TOUCH) setTimeout(() => input.focus(), 0);
    };
    const submit = async () => {
      const text = input.value.trim();
      if (!text || send.disabled) return;
      send.disabled = true;
      status.textContent = "";
      const r = await this.api<{ comment?: FeedComment; count?: number }>("POST", `/${p.id}/comments`, {
        text,
        nick: this.o.net.id.nick,
        col: this.o.net.id.look[0],
      });
      send.disabled = false;
      if (r?.comment) {
        input.value = "";
        const list = box.querySelector<HTMLElement>(".fg-clist")!;
        list.querySelector(".fg-cnone")?.remove();
        list.append(this.commentRow(r.comment, p.id, el, true));
        this.setCount(el, r.count);
      } else status.textContent = r?.error ?? "Offline: the comment didn't go.";
    };
    send.onclick = () => void submit();
    input.addEventListener("keydown", (e) => {
      if (e.isComposing) return;
      // typing a comment must not move, emote or leave the phone
      e.stopPropagation();
      if (e.key === "Enter") e.preventDefault(), void submit();
      else if (e.key === "Escape") e.preventDefault(), input.blur();
    });
  }

  private setCount(el: HTMLElement, n: number | undefined): void {
    const span = el.querySelector(".fg-cmt span");
    if (span && typeof n === "number") span.textContent = String(n);
  }

  private async loadComments(el: HTMLElement, post: number): Promise<void> {
    const list = el.querySelector<HTMLElement>(".fg-clist");
    if (!list) return;
    const r = await this.api<{ comments?: FeedComment[]; count?: number; owner?: boolean }>("GET", `/${post}/comments`);
    if (!el.isConnected) return;
    if (!r?.comments) {
      list.innerHTML = "";
      const none = document.createElement("div");
      none.className = "fg-cnone";
      none.textContent = r ? (r.error ?? "Comments are having a sauna break.") : "Offline: comments need a connection.";
      list.append(none);
      return;
    }
    list.innerHTML = "";
    for (const c of r.comments) if (c.mine || !this.muted(c.nick)) list.append(this.commentRow(c, post, el, !!r.owner));
    if (!r.comments.length) list.innerHTML = `<div class="fg-cnone">No comments yet. Say something nice.</div>`;
    this.setCount(el, r.count);
  }

  private commentRow(c: FeedComment, post: number, el: HTMLElement, owner: boolean): HTMLElement {
    const row = document.createElement("div");
    row.className = "fg-c";
    row.dataset.id = String(c.id);
    row.innerHTML = `<i></i><span class="t"><b></b><span></span></span><span class="m"></span><button class="fg-cx"></button>`;
    row.querySelector<HTMLElement>("i")!.style.background = `#${c.col.toString(16).padStart(6, "0")}`;
    row.querySelector(".t b")!.textContent = c.mine ? `${c.nick} (you)` : c.nick;
    row.querySelector(".t span")!.textContent = c.text;
    row.querySelector(".m")!.textContent = ago(c.ts);
    const x = row.querySelector<HTMLButtonElement>(".fg-cx")!;
    const del = c.mine || owner;
    x.textContent = del ? "×" : "⋯";
    x.title = del ? "Delete" : "Report";
    x.onclick = async () => {
      if (!x.classList.contains("sure")) {
        x.classList.add("sure");
        x.textContent = del ? "Delete?" : "Report";
        return;
      }
      const gone = (text: string) => {
        const g = document.createElement("div");
        g.className = "fg-cnone";
        g.textContent = text;
        row.replaceWith(g);
      };
      if (del) {
        const r = await this.api<{ ok?: boolean; count?: number }>("DELETE", `/${post}/comments/${c.id}`);
        if (r?.ok) gone("Comment deleted."), this.setCount(el, r.count);
        else this.o.toast(r?.error ?? "Couldn't delete: offline?", "bad");
      } else {
        gone("Reported. Hidden for you. Kiitos.");
        const r = await this.api<{ ok?: boolean }>("POST", `/${post}/comments/${c.id}/flag`);
        if (!r?.ok) this.o.toast(r?.error ?? "Offline: it'll be back next time.", "bad");
      }
    };
    return row;
  }
}

function ago(ts: number): string {
  const m = Math.max(0, Math.round((Date.now() - ts) / 60000));
  if (m < 1) return "now";
  if (m < 60) return `${m} min`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h} h` : `${Math.round(h / 24)} d`;
}
