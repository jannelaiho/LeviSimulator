import { escapeHtml } from "../ui/escapeHtml.ts";
import { lineText } from "./lines";
import type { HutReply, HutRow } from "./proto";
import { closeButton } from "../ui/closeButton";

export const BOOK_CSS = `
.hutbook{width:min(400px,calc(100vw - 24px));z-index:56;font-variant-numeric:tabular-nums}
.hutbook h2{padding:12px 16px 2px}
.hutbook .news{margin:0;padding:0 16px 8px;color:var(--muted);font-size:var(--t-small)}
.hutbook ol{margin:0;padding:6px 0;list-style:none;background:var(--paper);color:var(--ink);max-height:min(46vh,340px);overflow-y:auto;touch-action:pan-y}
.hutbook li{display:grid;grid-template-columns:78px 1fr;column-gap:10px;padding:7px 14px 8px 0;border-bottom:1px solid color-mix(in srgb,var(--ink) 14%,transparent)}
.hutbook li:last-child{border-bottom:0}
.hutbook li time{padding-left:14px;font-size:var(--t-note);line-height:1.6;border-right:1px solid color-mix(in srgb,var(--sign) 70%,transparent)}
.hutbook li p{margin:0}
.hutbook li small{display:block;margin-top:2px;font-size:var(--t-note);opacity:.75}
.hutbook li.anon p{opacity:.7;font-style:italic}
.hutbook footer{display:flex;gap:8px;padding:10px 14px 12px}
.hutbook button{min-height:40px}
.hutbook button[data-a=sign]{flex:1;background:var(--sign);color:var(--ink)}
@media (max-height:460px){.hutbook ol{max-height:40vh}}
`;

const plural = (n: number, one: string): string => `${n} ${one}${n === 1 ? "" : "s"}`;
export const logs = (n: number): string => plural(n, "log");
const people = (n: number): string => (n === 1 ? "one visitor" : `${n} visitors`);

function dayName(day: number, today: number): string {
  if (day >= today) return "Today";
  if (day === today - 1) return "Yesterday";
  return `${today - day} days ago`;
}

function woodText(left: number, took: number): string {
  const parts = [left ? `left ${logs(left)}` : "", took ? `burned ${logs(took)}` : ""].filter(Boolean);
  return parts.join(", ") || "left no wood";
}

function row([day, nick, line, left, took, mine, warmed]: HutRow, today: number): string {
  const when = `<time>${dayName(day, today)}</time>`;
  if (line < 0) {
    const wood = woodText(left, took);
    if (!mine) return `<li class="anon">${when}<p>Somebody ${wood} and ${day >= today ? "has not signed" : "did not sign"}.</p></li>`;
    return `<li class="anon">${when}<div><p>You ${wood}. ${day >= today ? "Not signed yet." : "You did not sign."}</p>${thanks(warmed)}</div></li>`;
  }
  const name = `${escapeHtml(nick)}${mine ? " (you)" : ""}`;
  return `<li>${when}<div><p>${escapeHtml(lineText(line))}</p><small>${name}, ${woodText(left, took)}</small>${thanks(warmed)}</div></li>`;
}

const thanks = (warmed: string): string => (warmed ? `<small>${escapeHtml(warmed)} got warm on it.</small>` : "");

/** What happened at the hut after the player was last there, as plain text; null when there is nothing to tell. */
export function newsText(since: HutReply["since"]): string | null {
  if (!since) return null;
  const { n, wood, warmed } = since;
  if (!n) return "Nobody has been here since you.";
  const left =
    wood === 0
      ? n === 1
        ? "and left no wood"
        : "and nobody left wood"
      : wood === n
        ? n === 1
          ? "and left wood"
          : "and all left wood"
        : `and ${wood} left wood`;
  return `Since you were here: ${people(n)}, ${left}.${warmed ? ` ${warmed} got warm on your logs.` : ""}`;
}

export function renderBook(r: HutReply, news: string | null, maySignNow: boolean): string {
  return (
    `<h2>Guest book</h2><p class="news">${escapeHtml(news ?? "Read it, sign it, and leave the pen where it was.")}</p>` +
    `<ol>${r.rows.map((q) => row(q, r.day)).join("")}</ol>` +
    `<footer>${maySignNow ? '<button type="button" data-a="sign">Sign the book</button>' : ""}${closeButton()}</footer>`
  );
}
