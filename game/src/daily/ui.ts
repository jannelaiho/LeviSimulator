/**
 * (daily) The "Today" section at the top of the Achievements phone app: the day's three (and the multiplayer bonus)
 * with progress and rewards, the time to the reset, the streak and its next milestone, packs waiting for room.
 * Redraws itself in place (#dl-today) when something changes; the Achievements app draws it with its home screen.
 */
import { fmtLeft } from "./clock";
import { allReward, milestoneOf, rewardOf, PITY_TEXT, type DailyBook } from "./book";
import { descOf, fmtN, TPL_BY_ID, type Tier } from "./templates";
import type { Pick } from "./gen";

export interface DailyUiHost {
  book: DailyBook;
  /** ms to the reset */
  left: () => number;
  cards: boolean;
  online: () => boolean;
  live: boolean;
  /** (dailycash) today's allowance line ("" before it pays) */
  cash?: () => string;
}

const CSS = `
.dl{display:flex;flex-direction:column;border:2px solid #1c2418;margin-bottom:8px}
.dl-h{display:flex;align-items:baseline;justify-content:space-between;gap:8px;padding:6px 8px 5px;background:#1c2418;color:#c6cfb0}
.dl-h b{font:700 17px/1 var(--f-display);letter-spacing:.1em;text-transform:uppercase;color:#fff}
.dl-h span{font:600 11.5px/1.2 var(--f-display);letter-spacing:.04em;text-align:right;font-variant-numeric:tabular-nums}
.dl-c{display:flex;gap:8px;padding:6px 6px 7px 6px;border-top:1px solid rgba(28,36,24,.2)}
.dl-c .m{flex:none;width:22px;text-align:center;font:700 18px/1.1 var(--f-display);color:#8a6100}
.dl-c .t{flex:1;min-width:0;display:flex;flex-direction:column;gap:3px}
.dl-c .t em{font:700 10.5px/1 var(--f-display);letter-spacing:.1em;text-transform:uppercase;font-style:normal;opacity:.6}
.dl-c .t b{font:700 14.5px/1.1 var(--f-display);letter-spacing:.03em;text-transform:uppercase}
.dl-c .t span{font-size:12px;line-height:1.3}
.dl-c .t small{font-size:11px;opacity:.8;font-variant-numeric:tabular-nums}
.dl-c.done .t b,.dl-c.done .t span{opacity:.55}
.dl-c.done .m{color:#2e5a2e}
.dl-c.bonus{background:rgba(28,36,24,.05)}
.dl-f{padding:6px 8px;border-top:1px solid rgba(28,36,24,.2);font-size:12px;line-height:1.35}
.dl-f.all{background:#2e5a2e;color:#f4f1e8}
.dl-bar{height:6px;background:rgba(28,36,24,.18);position:relative;overflow:hidden}
.dl-bar i{position:absolute;left:0;top:0;bottom:0;background:#b8860b}
`;

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const TIER: Record<Tier, string> = { easy: "Easy", medium: "Medium", spicy: "Spicy", bonus: "Bonus, with others" };

function rw(r: { packs: number; money: number; pity?: string }): string {
  return [
    r.packs ? `${r.packs} card pack${r.packs > 1 ? "s" : ""}` : "",
    r.pity ? PITY_TEXT[r.pity as keyof typeof PITY_TEXT] : "",
    r.money ? `€${r.money}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

export class DailyUi {
  constructor(private h: DailyUiHost) {}

  /** redraw the section if it is on screen */
  refresh(): void {
    const el = document.getElementById("dl-today");
    if (el) el.outerHTML = this.html();
  }

  bind(_root: HTMLElement): void {
    /* nothing to click: the section only reads */
  }

  html(): string {
    if (!document.getElementById("daily-css")) {
      const st = document.createElement("style");
      st.id = "daily-css";
      st.textContent = CSS;
      document.head.append(st);
    }
    const b = this.h.book;
    const c = b.d.cur;
    const streak = b.streakNow();
    const head = `<div class="dl-h"><b>Today</b><span>new three in ${esc(fmtLeft(this.h.left()))}${streak ? ` · streak ${streak}` : ""}${b.d.best > Math.max(1, streak) ? ` (best ${b.d.best})` : ""}</span></div>`;
    if (!c) return `<div class="dl" id="dl-today">${head}<div class="dl-f">Today's three appear once you are out on the fell.</div></div>`;
    let html = `<div class="dl" id="dl-today">${head}`;
    if (!this.h.live) html += `<div class="dl-f">Debug session: nothing counts here.</div>`;
    const row = (p: Pick, done: boolean, bonus: boolean) => {
      const t = TPL_BY_ID.get(p.id);
      if (!t) return "";
      const v = Math.min(p.n, b.progress(p));
      const pct = Math.max(0, Math.min(100, (v / p.n) * 100));
      const prog =
        p.n > 1 && !done ? `<span class="dl-bar"><i style="width:${pct.toFixed(0)}%"></i></span><small>${esc(fmtN(t, v))} / ${esc(fmtN(t, p.n))}</small>` : "";
      return `<div class="dl-c${done ? " done" : ""}${bonus ? " bonus" : ""}"><span class="m">${done ? "✓" : "☐"}</span><span class="t"><em>${TIER[t.tier]} · ${esc(rw(rewardOf(t.tier, this.h.cards)))}</em><b>${esc(t.name)}</b><span>${esc(descOf(t, p.n))}</span>${prog}</span></div>`;
    };
    c.picks.forEach((p, i) => (html += row(p, c.done[i], false)));
    if (c.all) {
      const next = [3, 7, 14, 30].find((n) => n > streak) ?? Math.ceil((streak + 1) / 30) * 30;
      html += `<div class="dl-f all">All three done. Streak: ${streak} day${streak === 1 ? "" : "s"}. Next streak reward at ${next} days: ${esc(rw(milestoneOf(next, this.h.cards)!))}.</div>`;
    } else {
      html += `<div class="dl-f">All three: ${esc(rw(allReward(this.h.cards)))}. Miss a day and the streak starts again.</div>`;
    }
    if (c.bonus) html += row(c.bonus, c.bonusDone, true);
    const cash = this.h.cash?.() ?? ""; // (dailycash)
    if (cash) html += `<div class="dl-f">${esc(cash)}</div>`;
    const wait = b.waiting();
    if (wait) html += `<div class="dl-f">${wait} pack${wait > 1 ? "s" : ""} waiting: your pack bag is full. Open some in Bufo Album.</div>`;
    return html + `</div>`;
  }
}
