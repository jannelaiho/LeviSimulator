/**
 * (scores) The Kunniataulu phone app (src/player/phone.ts scoresApp).
 * (lb2) Simplified: one landing screen answers the three questions at a glance, from the one summary request:
 *   You        boards where you hold a rank (best rank first, #1 in gold) and your personal bests
 *   Records    the all-time #1 of a few headline boards (name + value)
 *   Up for grabs  up to three empty boards, with their one-line "how"
 *   All boards ›  every board by group, one line each
 * One tap on a board opens its table: Today / Week / All time as a segmented control (default: the period that has
 * data, this week first), your row always visible (sticky; pinned under the table when outside the top), values
 * with units. Mouse, keys (↑/↓ Enter, ←/→ period, Esc back) and fingers. Offline: your personal bests only.
 * All player text goes in escaped or through textContent.
 */
import { BOARDS, boardOf, type BoardDef } from "./boards";
import { fmtScore, PERIOD_NAME, PERIODS, type BoardReply, type Period, type SummaryReply } from "./proto";
import type { Pb } from "./store";
import { TOUCH } from "../ui/device";

export interface PhoneScoresApp {
  name: string;
  sub: string;
  color: string;
  title: string;
  foot: string;
  /** fill the app screen (called when it opens) */
  render: (body: HTMLElement) => void;
  /** Esc / the back button: true = handled inside the app (a board back to the list) */
  back: () => boolean;
  /** other keys while the app is open: true = used */
  key: (code: string) => boolean;
}

export interface AppHost {
  online: () => boolean;
  /** false in a ?debug / dev session: nothing is sent to the tables */
  uploads: boolean;
  char: () => { id: string; name: string } | null;
  pbs: () => Record<string, Pb>;
  summary: (force?: boolean) => Promise<SummaryReply | null>;
  board: (id: string, p: Period) => Promise<BoardReply | null>;
  news: (s: SummaryReply) => string[];
}

const CSS = `
.sc-seg{display:flex;flex:none;box-shadow:inset 0 0 0 2px #1c2418}
.sc-seg button{all:unset;cursor:pointer;flex:1;text-align:center;padding:9px 2px 7px;font:700 14px/1 var(--f-display);letter-spacing:.05em;text-transform:uppercase;color:#1c2418}
.sc-seg button.on{background:#1c2418;color:#c6cfb0}
.sc-seg button:focus-visible{outline:2px solid var(--sign);outline-offset:-4px}
html.touch .sc-seg button{min-height:44px;box-sizing:border-box;display:grid;place-items:center}
.sc-news{padding:6px 9px;background:#7a1f1f;color:#f4f1e8;font-size:12.5px;line-height:1.35;display:flex;flex-direction:column;gap:3px}
.sc-b{all:unset;box-sizing:border-box;width:100%;cursor:pointer;display:flex;align-items:center;gap:8px;min-height:44px;padding:4px 6px;border-bottom:1px solid rgba(28,36,24,.25)}
.sc-b:hover,.sc-b:focus-visible{background:#1c2418;color:#c6cfb0}
.sc-b .n{flex:1;min-width:0;display:flex;flex-direction:column;gap:1px}
.sc-b .n b{font:700 15px/1.1 var(--f-display);letter-spacing:.03em;text-transform:uppercase;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sc-b .n small{font-size:12px;opacity:.8;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sc-b .v{flex:none;font:700 15px/1 var(--f-display);font-variant-numeric:tabular-nums}
.sc-b.more{justify-content:space-between;font:700 14px/1 var(--f-display);letter-spacing:.05em;text-transform:uppercase;border-bottom:0;box-shadow:inset 0 0 0 2px #1c2418;margin-top:4px}
.sc-b.dim{opacity:.55;min-height:36px}
html.touch .sc-b.dim{min-height:44px}
.sc-chip{flex:none;min-width:38px;text-align:center;padding:4px 5px 2px;font:700 15px/1 var(--f-display);font-variant-numeric:tabular-nums;box-shadow:inset 0 0 0 2px currentColor}
.sc-chip i{display:block;font:600 9px/1.1 var(--f-display);font-style:normal;letter-spacing:.06em;text-transform:uppercase;opacity:.8}
.sc-chip.top{background:#b8860b;color:#fff;box-shadow:none}
.sc-b.best{background:rgba(184,134,11,.18)}
.sc-quiet{font-size:12.5px;opacity:.7;padding:4px 6px}
.sc-h{display:flex;flex-direction:column;gap:2px}
.sc-h b{font:700 20px/1.05 var(--f-display);letter-spacing:.03em;text-transform:uppercase}
.sc-h small{font-size:12px;opacity:.8;line-height:1.3}
.sc-you{display:flex;justify-content:space-between;gap:8px;align-items:baseline;padding:7px 10px 6px;background:#1c2418;color:#c6cfb0;font-size:12.5px;line-height:1.3}
.sc-you b{font:700 17px/1.1 var(--f-display);letter-spacing:.03em;color:#fff}
.sc-rows{display:flex;flex-direction:column}
.sc-row{display:flex;align-items:baseline;gap:7px;padding:6px 6px 5px;border-bottom:1px solid rgba(28,36,24,.2);font-size:13px;background:#c6cfb0}
.sc-row .r{flex:none;width:24px;text-align:right;font:700 14px/1 var(--f-display);font-variant-numeric:tabular-nums;opacity:.75}
.sc-row .n{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sc-row .n small{opacity:.7;font-size:11px;margin-left:5px}
.sc-row .v{flex:none;font:700 15px/1 var(--f-display);font-variant-numeric:tabular-nums;letter-spacing:.02em}
.sc-row.p1 .r{opacity:1;color:#8a6100}
.sc-row.p1 .n{font-weight:700}
.sc-row.me{background:#1c2418;color:#c6cfb0;border-bottom-color:#1c2418;position:sticky;top:0;bottom:0;z-index:1}
.sc-row.me .r{opacity:1;color:#ffd21a}
.sc-row.gap{justify-content:center;opacity:.5;padding:1px 0;border:0;font-size:11px}
.sc-note{font-size:12px;line-height:1.35;opacity:.75;padding:2px 2px 6px}
.sc-empty{padding:14px 10px;border:1px dashed rgba(28,36,24,.5);text-align:center;line-height:1.4}
`;

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const EMPTY = [
  "Nobody yet. It is yours for the taking.",
  "Empty. Even the reindeer haven't tried.",
  "No entries. Be the first.",
  "Blank, like a fresh piste at 9:00.",
];
/** (lb2) the boards the landing shows the record of first (the rest: All boards) */
const HEADLINE = ["ski.speed", "ski.jump", "ski.trick", "hunt.moose", "fish.big", "town.karaoke", "town.crawl", "town.fun", "tours.husky", "ski.slalom"];
const RECORDS = 5;
const MINE = 6;
const SHORT: Record<Period, string> = { d: "today", w: "week", a: "all time" };

function left(ms: number): string {
  const m = Math.max(1, Math.round(ms / 60_000));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return h < 48 ? `${h} h ${m % 60} min` : `${Math.floor(h / 24)} d ${h % 24} h`;
}

type View = "home" | "all" | { board: string; from: "home" | "all" };

export class ScoresApp {
  private body: HTMLElement | null = null;
  private view: View = "home";
  private period: Period = "w";
  private gen = 0;
  private scroll: Record<"home" | "all", number> = { home: 0, all: 0 };
  private focusBoard = "";
  /** the last summary the landing got (picks a board's default period; no extra request) */
  private sum: SummaryReply | null = null;

  constructor(private h: AppHost) {}

  phoneApp(): PhoneScoresApp {
    return {
      name: "Kunniataulu",
      sub: "records · rivals",
      color: "#b8860b",
      title: "Kunniataulu",
      foot: TOUCH ? "" : "↑/↓ Enter · ←/→ period · Esc back",
      render: (body) => {
        if (!document.getElementById("scores-css")) {
          const st = document.createElement("style");
          st.id = "scores-css";
          st.textContent = CSS;
          document.head.append(st);
        }
        this.body = body;
        this.view = "home";
        this.scroll = { home: 0, all: 0 };
        this.focusBoard = "";
        this.draw();
      },
      back: () => {
        if (this.view === "home" || !this.body?.isConnected) return false;
        if (typeof this.view === "object") {
          this.focusBoard = this.view.board;
          this.view = this.view.from;
        } else this.view = "home";
        this.draw();
        return true;
      },
      key: (code) => {
        if (!this.body?.isConnected || typeof this.view !== "object") return false;
        const d = code === "ArrowRight" ? 1 : code === "ArrowLeft" ? -1 : 0;
        if (!d) return false;
        const i = PERIODS.indexOf(this.period) + d;
        if (i >= 0 && i < PERIODS.length) this.setPeriod(PERIODS[i]);
        return true;
      },
    };
  }

  private setPeriod(p: Period): void {
    if (p === this.period) return;
    this.period = p;
    this.draw();
  }

  private open(id: string): void {
    if (!this.body || typeof this.view === "object") return;
    this.scroll[this.view] = this.body.scrollTop;
    // default period: the one that has data, this week first
    const top = this.sum?.boards[id]?.top;
    this.period = !top || top.w ? "w" : top.a ? "a" : top.d ? "d" : "w";
    this.view = { board: id, from: this.view };
    this.draw();
  }

  private draw(): void {
    const body = this.body;
    if (!body || !body.isConnected) return;
    const gen = ++this.gen;
    const v = this.view;
    if (typeof v === "object") void this.drawBoard(body, gen, boardOf(v.board)!);
    else void this.drawList(body, gen, v);
  }

  // ------------------------------------------------------------------ landing / all boards

  private async drawList(body: HTMLElement, gen: number, view: "home" | "all"): Promise<void> {
    const online = this.h.online();
    const fill = (s: SummaryReply | null, news: string[], down: boolean) => {
      body.innerHTML = view === "home" ? this.homeHtml(s, news, online, down) : this.allHtml(s, online);
      body.querySelectorAll<HTMLButtonElement>(".sc-b[data-b]").forEach((b) => (b.onclick = () => this.open(b.dataset.b!)));
      const more = body.querySelector<HTMLButtonElement>(".sc-b.more");
      if (more)
        more.onclick = () => {
          this.scroll.home = body.scrollTop;
          this.view = "all";
          this.draw();
        };
      body.scrollTop = this.scroll[view];
      if (this.focusBoard) body.querySelector<HTMLButtonElement>(`.sc-b[data-b="${this.focusBoard}"]`)?.focus({ preventScroll: true });
    };
    if (!online) return fill(null, [], false);
    fill(this.sum, [], false); // at once: personal bests (and the last summary); fresh numbers when the summary lands
    const s = await this.h.summary();
    if (gen !== this.gen || !body.isConnected) return;
    if (s) this.sum = s;
    fill(s, s && view === "home" ? this.h.news(s) : [], !s);
  }

  /** your rank on a board: the best of the three periods (all time wins a tie) */
  private rankOf(s: SummaryReply | null, id: string): { r: number; v: number; p: Period } | null {
    const me = s?.boards[id]?.me;
    let best: { r: number; v: number; p: Period } | null = null;
    if (me) for (const p of ["a", "w", "d"] as Period[]) if (me[p] && (!best || me[p]![0] < best.r)) best = { r: me[p]![0], v: me[p]![1], p };
    return best;
  }

  private homeHtml(s: SummaryReply | null, news: string[], online: boolean, down: boolean): string {
    const pbs = this.h.pbs();
    const loading = online && !s && !down;
    let html = "";
    if (!online) html += `<div class="ph-card">Offline: your bests only.</div>`;
    else if (down) html += `<div class="ph-card">The scorekeeper is in the sauna. Your bests are safe; try again in a moment.</div>`;
    if (!this.h.uploads) html += `<div class="ph-card">Practice session: scores stay on this device.</div>`;
    if (news.length) html += `<div class="sc-news">${news.map((n) => `<span>${esc(n)}</span>`).join("")}</div>`;
    // ---- you
    const mine = BOARDS.map((def) => ({ def, rank: this.rankOf(s, def.id), pb: pbs[def.id] }))
      .filter((m) => m.rank || m.pb)
      .sort((a, b) => (a.rank?.r ?? 1e9) - (b.rank?.r ?? 1e9));
    html += `<div class="ph-sec">You</div>`;
    if (!mine.length) html += `<div class="sc-quiet">${loading ? "…" : "Not on any board yet. Pick one below."}</div>`;
    mine.slice(0, MINE).forEach(({ def, rank, pb }, i) => {
      const val = pb ? fmtScore(def, pb.v) : rank ? fmtScore(def, rank.v) : "";
      const chip = rank ? `<span class="sc-chip${rank.r === 1 ? " top" : ""}">#${rank.r}<i>${SHORT[rank.p]}</i></span>` : "";
      html += `<button class="sc-b${i === 0 && rank ? " best" : ""}" data-b="${def.id}"><span class="n"><b>${esc(def.title)}</b></span><span class="v">${val}</span>${chip}</button>`;
    });
    if (mine.length > MINE) html += `<div class="sc-quiet">and ${mine.length - MINE} more in All boards</div>`;
    // ---- records: the all-time #1 of the headline boards (not the ones you lead: they are above)
    if (s) {
      const shown = new Set(mine.filter((m) => m.rank?.r === 1 && m.rank.p === "a").map((m) => m.def.id));
      const led = BOARDS.filter((d) => s.boards[d.id]?.top.a && !shown.has(d.id));
      const order = (d: BoardDef) => (HEADLINE.includes(d.id) ? HEADLINE.indexOf(d.id) : 100 + BOARDS.indexOf(d));
      const rec = led.sort((a, b) => order(a) - order(b)).slice(0, RECORDS);
      if (rec.length) {
        html += `<div class="ph-sec">Records</div>`;
        for (const def of rec) {
          const t = s.boards[def.id].top.a!;
          html += `<button class="sc-b" data-b="${def.id}"><span class="n"><b>${esc(def.title)}</b><small>${esc(t[0])}</small></span><span class="v">${fmtScore(def, t[1])}</span></button>`;
        }
      }
    }
    // ---- up for grabs: boards nobody is on (offline: ones you have not tried), not the quiet collection boards
    if (s || !online || down) {
      const open = BOARDS.filter((d) => !d.quiet && !pbs[d.id] && (s ? !Object.keys(s.boards[d.id]?.top ?? {}).length : true));
      if (open.length) {
        const k = Math.floor(Date.now() / 86_400_000) % open.length; // a different three each day
        const pick = [...open.slice(k), ...open.slice(0, k)].slice(0, 3);
        html += `<div class="ph-sec">${s ? "Up for grabs" : "Try next"}</div>`;
        for (const def of pick)
          html += `<button class="sc-b" data-b="${def.id}"><span class="n"><b>${esc(def.title)}</b><small>${esc(def.how ?? "")}</small></span></button>`;
      }
    }
    html += `<button class="sc-b more"><span>All ${BOARDS.length} boards</span><span>›</span></button>`;
    return html;
  }

  private allHtml(s: SummaryReply | null, online: boolean): string {
    const pbs = this.h.pbs();
    let html = "";
    let group = "";
    for (const def of BOARDS) {
      if (def.group !== group) html += `<div class="ph-sec">${esc((group = def.group))}</div>`;
      const t = s?.boards[def.id]?.top.a;
      const rank = this.rankOf(s, def.id);
      const pb = pbs[def.id];
      const line = t ? `${esc(t[0])} · ${fmtScore(def, t[1])}` : pb ? `Your best ${fmtScore(def, pb.v)}` : online && !s ? "…" : online ? "Empty" : "";
      const chip = rank ? `<span class="sc-chip${rank.r === 1 ? " top" : ""}">#${rank.r}<i>${SHORT[rank.p]}</i></span>` : "";
      html += `<button class="sc-b${t || pb ? "" : " dim"}" data-b="${def.id}"><span class="n"><b>${esc(def.title)}</b>${line ? `<small>${line}</small>` : ""}</span>${chip}</button>`;
    }
    return html;
  }

  // ------------------------------------------------------------------ one board

  private async drawBoard(body: HTMLElement, gen: number, def: BoardDef): Promise<void> {
    const online = this.h.online();
    const pb = this.h.pbs()[def.id];
    const head = `<div class="sc-h"><b>${esc(def.title)}</b>${def.how ? `<small>${esc(def.how)}</small>` : ""}</div>`;
    const best = pb ? `<span>Best <b>${fmtScore(def, pb.v)}</b></span>` : "";
    if (!online) {
      body.innerHTML = `${head}<div class="sc-you"><span>${pb ? "Offline: the table needs a connection." : "No best yet."}</span>${best}</div>`;
      body.scrollTop = 0;
      return;
    }
    const seg = `<div class="sc-seg">${PERIODS.map((p) => `<button data-p="${p}"${p === this.period ? ' class="on"' : ""}>${p === "w" ? "Week" : PERIOD_NAME[p]}</button>`).join("")}</div>`;
    body.innerHTML = `${head}${seg}<div class="sc-you"><span>…</span>${best}</div><div class="sc-rows"></div>`;
    body.querySelectorAll<HTMLButtonElement>(".sc-seg button").forEach((b) => (b.onclick = () => this.setPeriod(b.dataset.p as Period)));
    body.scrollTop = 0;
    body.querySelector<HTMLButtonElement>(".sc-seg button.on")?.focus({ preventScroll: true });
    const r = await this.h.board(def.id, this.period);
    if (gen !== this.gen || !body.isConnected) return;
    const rows = body.querySelector<HTMLElement>(".sc-rows")!;
    const you = body.querySelector<HTMLElement>(".sc-you > span")!;
    if (!r) {
      you.textContent = "";
      rows.innerHTML = `<div class="sc-empty">The scorekeeper is in the sauna. Try again in a moment.</div>`;
      return;
    }
    you.innerHTML = r.me
      ? `You <b>#${r.me.rank}</b> · ${fmtScore(def, r.me.value)}`
      : `Not on it ${this.period === "a" ? "yet" : PERIOD_NAME[this.period].toLowerCase()}`;
    const add = (rank: number, nick: string, value: number, detail: string, me: boolean) => {
      const el = document.createElement("div");
      el.className = `sc-row${rank === 1 ? " p1" : ""}${me ? " me" : ""}`;
      el.innerHTML = `<span class="r"></span><span class="n"></span><span class="v"></span>`;
      el.children[0].textContent = rank === 1 ? "★" : String(rank);
      el.children[1].textContent = me ? `${nick} (you)` : nick;
      if (detail) {
        const d = document.createElement("small");
        d.textContent = detail;
        el.children[1].append(d);
      }
      el.children[2].textContent = fmtScore(def, value);
      rows.append(el);
    };
    for (const [rank, nick, value, detail, , me] of r.rows) add(rank, nick, value, detail, me === 1);
    if (r.me && !r.rows.some((x) => x[5] === 1)) {
      rows.insertAdjacentHTML("beforeend", `<div class="sc-row gap">· · ·</div>`);
      add(r.me.rank, this.h.char()?.name ?? "You", r.me.value, r.me.detail, true);
    }
    if (!r.rows.length) rows.innerHTML = `<div class="sc-empty">${EMPTY[(def.id.length + this.period.charCodeAt(0)) % EMPTY.length]}</div>`;
    const bits: string[] = [];
    if (r.total > r.rows.length) bits.push(`Top ${r.rows.length} of ${r.total}`);
    if (r.left) bits.push(`Resets in ${left(r.left)}`);
    if (r.prev) bits.push(`${this.period === "d" ? "Yesterday" : "Last week"}: ${r.prev[0]}, ${fmtScore(def, r.prev[1])}`);
    if (bits.length) {
      const note = document.createElement("div");
      note.className = "sc-note";
      note.textContent = bits.join(" · ");
      rows.after(note);
    }
  }
}
