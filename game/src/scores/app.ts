/**
 * (scores) The Kunniataulu phone app (src/player/phone.ts scoresApp): every board by group with its leader and
 * your rank, then one board: Today / This week / All time, the top entries, your row marked, your personal best,
 * when the period resets and who won the last one. Works with the mouse, the keys (↑/↓ Enter, ←/→ period, Esc
 * back) and fingers. Offline it shows your personal bests only.
 * All player text goes in through textContent.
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
.sc-tabs{display:flex;gap:4px;flex:none}
.sc-tabs button{all:unset;cursor:pointer;flex:1;text-align:center;padding:9px 2px 7px;font:700 14px/1 var(--f-display);letter-spacing:.05em;text-transform:uppercase;color:#1c2418;box-shadow:inset 0 0 0 2px #1c2418}
.sc-tabs button.on{background:#1c2418;color:#c6cfb0}
.sc-tabs button:focus-visible{outline:2px solid var(--sign);outline-offset:1px}
.sc-news{padding:7px 9px;background:#7a1f1f;color:#f4f1e8;font-size:12.5px;line-height:1.35;display:flex;flex-direction:column;gap:4px}
.sc-news b{font:700 12px/1 var(--f-display);letter-spacing:.12em;text-transform:uppercase;opacity:.85}
.sc-b{all:unset;box-sizing:border-box;width:100%;cursor:pointer;display:flex;align-items:center;gap:8px;min-height:44px;padding:5px 6px;border-bottom:1px solid rgba(28,36,24,.25)}
.sc-b:hover,.sc-b:focus-visible{background:#1c2418;color:#c6cfb0}
.sc-b .n{flex:1;min-width:0;display:flex;flex-direction:column;gap:1px}
.sc-b .n b{font:700 15px/1.1 var(--f-display);letter-spacing:.03em;text-transform:uppercase;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sc-b .n small{font-size:11.5px;opacity:.8;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sc-chip{flex:none;min-width:34px;text-align:center;padding:4px 5px 2px;font:700 15px/1 var(--f-display);font-variant-numeric:tabular-nums;box-shadow:inset 0 0 0 2px currentColor}
.sc-chip.top{background:#b8860b;color:#fff;box-shadow:none}
.sc-chip.none{opacity:.45;box-shadow:inset 0 0 0 1px currentColor;font-size:12px}
.sc-h{display:flex;flex-direction:column;gap:2px}
.sc-h b{font:700 20px/1.05 var(--f-display);letter-spacing:.03em;text-transform:uppercase}
.sc-h small{font-size:11.5px;opacity:.8;line-height:1.3}
.sc-you{padding:7px 10px 6px;background:#1c2418;color:#c6cfb0;font-size:12.5px;line-height:1.35}
.sc-you b{font:700 17px/1.1 var(--f-display);letter-spacing:.03em;color:#fff}
.sc-rows{display:flex;flex-direction:column}
.sc-row{display:flex;align-items:baseline;gap:7px;padding:5px 6px 4px;border-bottom:1px solid rgba(28,36,24,.2);font-size:13px}
.sc-row .r{flex:none;width:22px;text-align:right;font:700 14px/1 var(--f-display);font-variant-numeric:tabular-nums;opacity:.75}
.sc-row .n{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sc-row .n small{opacity:.7;font-size:11px;margin-left:5px}
.sc-row .v{flex:none;font:700 15px/1 var(--f-display);font-variant-numeric:tabular-nums;letter-spacing:.02em}
.sc-row.p1 .r{opacity:1;color:#8a6100}
.sc-row.p1 .n{font-weight:700}
.sc-row.me{background:#1c2418;color:#c6cfb0;border-bottom-color:#1c2418}
.sc-row.me .r{opacity:1;color:#ffd21a}
.sc-row.gap{justify-content:center;opacity:.5;padding:1px 0;border:0;font-size:11px}
.sc-note{font-size:11.5px;line-height:1.35;opacity:.8;padding:2px 2px 6px}
.sc-empty{padding:14px 10px;border:1px dashed rgba(28,36,24,.5);text-align:center;line-height:1.4}
`;

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const EMPTY = ["Nobody yet. It is yours for the taking.", "Empty. Even the reindeer haven't tried.", "No entries. Be the first, be the legend.", "Blank, like a fresh piste at 9:00."];

function left(ms: number): string {
  const m = Math.max(1, Math.round(ms / 60_000));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return h < 48 ? `${h} h ${m % 60} min` : `${Math.floor(h / 24)} d ${h % 24} h`;
}

export class ScoresApp {
  private body: HTMLElement | null = null;
  private view: string | null = null; // board id, or null = the list
  private period: Period = "w";
  private gen = 0;
  private scroll = 0;
  private focusBoard = "";

  constructor(private h: AppHost) {}

  phoneApp(): PhoneScoresApp {
    return {
      name: "Kunniataulu",
      sub: "records · rivals",
      color: "#b8860b",
      title: "Kunniataulu",
      foot: TOUCH ? "Tap a board · tap a period" : "←/→ period · ↑/↓ Enter · Esc back",
      render: (body) => {
        if (!document.getElementById("scores-css")) {
          const st = document.createElement("style");
          st.id = "scores-css";
          st.textContent = CSS;
          document.head.append(st);
        }
        this.body = body;
        this.view = null;
        this.scroll = 0;
        this.draw();
      },
      back: () => {
        if (!this.view || !this.body?.isConnected) return false;
        this.focusBoard = this.view;
        this.view = null;
        this.draw();
        return true;
      },
      key: (code) => {
        if (!this.body?.isConnected) return false;
        const d = code === "ArrowRight" ? 1 : code === "ArrowLeft" ? -1 : 0;
        if (!d) return false;
        const i = PERIODS.indexOf(this.period) + d;
        if (i < 0 || i >= PERIODS.length) return true;
        this.setPeriod(PERIODS[i]);
        return true;
      },
    };
  }

  private setPeriod(p: Period): void {
    if (p === this.period) return;
    if (!this.view && this.body) this.scroll = this.body.scrollTop;
    this.period = p;
    this.draw();
  }

  private tabs(): string {
    return `<div class="sc-tabs">${PERIODS.map((p) => `<button data-p="${p}"${p === this.period ? ' class="on"' : ""}>${PERIOD_NAME[p]}</button>`).join("")}</div>`;
  }
  private wireTabs(body: HTMLElement): void {
    body.querySelectorAll<HTMLButtonElement>(".sc-tabs button").forEach((b) => (b.onclick = () => this.setPeriod(b.dataset.p as Period)));
  }

  private draw(): void {
    const body = this.body;
    if (!body || !body.isConnected) return;
    const gen = ++this.gen;
    if (this.view) void this.drawBoard(body, gen, boardOf(this.view)!);
    else void this.drawList(body, gen);
  }

  // ------------------------------------------------------------------ the list

  private async drawList(body: HTMLElement, gen: number): Promise<void> {
    const online = this.h.online();
    const pbs = this.h.pbs();
    const fill = (s: SummaryReply | null, news: string[]) => {
      let html = online ? this.tabs() : `<div class="ph-card">Offline: your personal bests only. Play online (title screen) to see who you are up against.</div>`;
      if (!this.h.uploads) html += `<div class="ph-card">Debug session: your results stay on this device and are not sent to the tables.</div>`;
      if (news.length) html += `<div class="sc-news"><b>While you were away</b>${news.map((n) => `<span>${esc(n)}</span>`).join("")}</div>`;
      let group = "";
      for (const def of BOARDS) {
        if (def.group !== group) {
          group = def.group;
          html += `<div class="ph-sec">${esc(group)}</div>`;
        }
        const b = s?.boards[def.id];
        const top = b?.top[this.period];
        const me = b?.me[this.period];
        const pb = pbs[def.id];
        const line = !online
          ? pb ? `Your best: ${fmtScore(def, pb.v)}` : "Nothing yet"
          : !s ? "…"
          : top ? `1. ${esc(top[0])} · ${fmtScore(def, top[1])}` : pb ? `Open. Your best: ${fmtScore(def, pb.v)}` : "No entries yet";
        const chip = me ? `<span class="sc-chip${me[0] === 1 ? " top" : ""}">#${me[0]}</span>` : pb && online ? `<span class="sc-chip none">PB</span>` : "";
        html += `<button class="sc-b" data-b="${def.id}"><span class="n"><b>${esc(def.title)}</b><small>${line}</small></span>${chip}</button>`;
      }
      if (online && s) html += `<div class="sc-note">Today resets in ${left(s.left.d)}, the week in ${left(s.left.w)} (Lapland time).</div>`;
      body.innerHTML = html;
      this.wireTabs(body);
      body.querySelectorAll<HTMLButtonElement>(".sc-b").forEach((b) => (b.onclick = () => {
        this.scroll = body.scrollTop;
        this.view = b.dataset.b!;
        this.draw();
      }));
      body.scrollTop = this.scroll;
      if (this.focusBoard) body.querySelector<HTMLButtonElement>(`.sc-b[data-b="${this.focusBoard}"]`)?.focus({ preventScroll: true });
    };
    fill(null, []);
    if (!online) return;
    const s = await this.h.summary();
    if (gen !== this.gen || !body.isConnected) return;
    if (!s) {
      fill(null, []);
      body.querySelector(".sc-tabs")?.insertAdjacentHTML("afterend", `<div class="ph-card">The scorekeeper is in the sauna. Your personal bests are safe; try again in a moment.</div>`);
      body.querySelectorAll<HTMLElement>(".sc-b small").forEach((e) => {
        const pb = pbs[e.closest<HTMLElement>(".sc-b")!.dataset.b!];
        const def = boardOf(e.closest<HTMLElement>(".sc-b")!.dataset.b!);
        e.textContent = pb && def ? `Your best: ${fmtScore(def, pb.v)}` : "Nothing yet";
      });
      return;
    }
    fill(s, this.h.news(s));
  }

  // ------------------------------------------------------------------ one board

  private async drawBoard(body: HTMLElement, gen: number, def: BoardDef): Promise<void> {
    const online = this.h.online();
    const pb = this.h.pbs()[def.id];
    const head = `<div class="sc-h"><b>${esc(def.title)}</b><small>${esc(def.group)}${def.how ? ` · ${esc(def.how)}` : ""}</small></div>`;
    const pbLine = pb ? `Personal best <b>${fmtScore(def, pb.v)}</b>${pb.d ? ` · ${esc(pb.d)}` : ""}` : "No personal best yet. Go and earn one.";
    if (!online) {
      body.innerHTML = `${head}<div class="sc-you">${pbLine}</div><div class="ph-card">Offline: the tables need a connection. Your best is kept on this device and counts the next time you beat it online.</div>`;
      body.scrollTop = 0;
      return;
    }
    body.innerHTML = `${head}${this.tabs()}<div class="sc-you">${pbLine}</div><div class="sc-rows"><div class="sc-empty">Asking the scorekeeper…</div></div>`;
    this.wireTabs(body);
    body.scrollTop = 0;
    body.querySelector<HTMLButtonElement>(".sc-tabs button.on")?.focus({ preventScroll: true });
    const r = await this.h.board(def.id, this.period);
    if (gen !== this.gen || !body.isConnected) return;
    const rows = body.querySelector<HTMLElement>(".sc-rows")!;
    if (!r) {
      rows.innerHTML = `<div class="sc-empty">The scorekeeper is in the sauna. Try again in a moment.</div>`;
      return;
    }
    const you = body.querySelector<HTMLElement>(".sc-you")!;
    const scope = PERIOD_NAME[this.period].toLowerCase();
    you.innerHTML = r.me
      ? `You are <b>#${r.me.rank}</b> ${scope} with <b>${fmtScore(def, r.me.value)}</b>${r.me.rank === 1 ? ". Everyone is after you." : ""}<br>${pbLine}`
      : `No entry ${scope === "all time" ? "yet" : scope}.<br>${pbLine}`;
    rows.innerHTML = "";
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
      el.children[2].textContent = fmtScore(def, value, def.unit !== "time" && rank === 1);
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
    const note = document.createElement("div");
    note.className = "sc-note";
    note.textContent = bits.join(" · ");
    if (r.prev) {
      const w = document.createElement("div");
      w.textContent = `${this.period === "d" ? "Yesterday's" : "Last week's"} winner: ${r.prev[0]}, ${fmtScore(def, r.prev[1])}`;
      note.append(w);
    }
    if (note.textContent) rows.after(note);
  }
}
