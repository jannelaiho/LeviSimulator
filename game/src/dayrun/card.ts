import { fmtTime } from "../ghost/model";
import { escapeHtml } from "../ui/hud";
import type { DayPlan } from "./plan";
import type { DayRow } from "./proto";

export interface CardModel {
  plan: DayPlan;
  course: string;
  score: number;
  note: string;
  standing: string;
  rows: readonly DayRow[];
  place: number;
  nick: string;
  streak: string;
  tomorrow: string;
}

export const CARD_CSS = `
.dayrun{position:fixed;left:50%;top:max(14px,env(safe-area-inset-top));transform:translateX(-50%);z-index:56;width:min(340px,calc(100vw - 24px));
  box-sizing:border-box;max-height:calc(100vh - 28px);overflow-y:auto;background:var(--plate-solid);color:var(--paper);
  font:400 13px/1.35 var(--f-body);font-variant-numeric:tabular-nums;opacity:0;pointer-events:none;transition:opacity .6s}
.dayrun.show{opacity:1;pointer-events:auto;transition:opacity .2s}
.dayrun header{display:flex;align-items:stretch;background:var(--sign);color:var(--ink)}
.dayrun .no{display:grid;place-items:center;min-width:62px;padding:0 8px;font:600 32px/1 var(--f-display);border-right:2px dashed var(--ink)}
.dayrun header p{margin:0;padding:9px 12px;font-size:12px}
.dayrun header b{display:block;font:600 15px/1.2 var(--f-display)}
.dayrun .in{padding:12px 14px 12px}
.dayrun .t{font:600 38px/1 var(--f-display)}
.dayrun .at{margin:4px 0 10px;color:var(--muted)}
.dayrun ol{margin:0 0 10px;padding:0;list-style:none}
.dayrun li{display:grid;grid-template-columns:28px 1fr auto;padding:4px 0;border-top:1px solid var(--rule)}
.dayrun li.me{color:var(--sign);font-weight:600}
.dayrun li span:nth-child(2){overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dayrun .next{margin:0;color:var(--muted);font-size:12px}
.dayrun footer{display:flex;gap:8px;margin-top:10px}
.dayrun button{min-height:40px;padding:0 14px;border:1px solid var(--rule);background:transparent;color:var(--paper);font:600 12px/1 var(--f-display);letter-spacing:.06em;text-transform:uppercase;cursor:pointer}
.dayrun button[data-a=copy]{flex:1;background:var(--sign);color:var(--ink);border-color:var(--sign)}
.dayrun textarea{display:block;width:100%;box-sizing:border-box;margin-top:10px;font:inherit;color:var(--ink);background:var(--paper);border:0;padding:8px}
@media (max-height:460px){.dayrun .t{font-size:28px}.dayrun ol li:nth-child(n+4):not(.me){display:none}}
`;

export function renderCard(m: CardModel): string {
  const row = (place: string, nick: string, score: number, mine: boolean): string =>
    `<li${mine ? ' class="me"' : ""}><span>${place}</span><span>${escapeHtml(nick)}</span><span>${fmtTime(score)}</span></li>`;
  const listed = m.rows.some((r) => r[3]);
  const rows =
    m.rows.length > 1 || (m.rows.length && !listed)
      ? m.rows.map((r) => row(String(r[0]), r[1], r[2], !!r[3])).join("") + (listed || !m.place ? "" : row(String(m.place), m.nick, m.score, true))
      : "";
  return (
    `<header><span class="no">${m.plan.no}</span><p>Run of the day<b>${escapeHtml(m.plan.title)}</b>${escapeHtml(m.course)}</p></header><div class="in">` +
    `<div class="t">${fmtTime(m.score)}</div><p class="at">${escapeHtml([m.note, m.standing].filter(Boolean).join(" · ") || "Your run counts.")}</p>` +
    `${rows ? `<ol>${rows}</ol>` : ""}<p class="next">${escapeHtml([m.streak, m.tomorrow].filter(Boolean).join(" "))}</p>` +
    `<footer><button type="button" data-a="copy">Copy the result</button><button type="button" data-a="close">Close</button></footer></div>`
  );
}
