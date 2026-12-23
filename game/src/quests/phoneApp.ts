import type { OfferRow, QuestLog } from "./index";
import type { Target } from "./defs";
import { onTouch } from "../ui/touchTexts";

export interface QuestsAppHost {
  log: () => QuestLog;
  sections: () => string;
  track: (n: number) => void;
  drop: (id: string) => void;
  leaveCoop: () => void;
  ways: (id: string, t: Target) => { marked: boolean; fare: number | null; hop: { name: string; why: string | null } | null };
  go: (act: "mark" | "taxi" | "hop", id: string, t: Target) => void;
  offerMarked: (o: OfferRow) => boolean;
  markOffer: (o: OfferRow) => void;
}

const CSS = `
.qa-top{display:flex;justify-content:space-between;align-items:baseline;padding:10px 12px;background:linear-gradient(160deg,#313b47,#1f252d);border-radius:12px;box-shadow:0 1px 2px rgba(35,42,51,.18);color:#f2f4f6;font-size:12.5px}
.qa-top b{font:600 18px/1 var(--f-display);color:#fff;font-variant-numeric:tabular-nums}
.qa-h{padding:8px 2px 0;font:600 12px/1 var(--f-display);color:#5d6672}
.qa-c{display:flex;flex-direction:column;gap:5px;padding:8px 10px 9px;border:1px solid rgba(35,42,51,.09);border-radius:12px;background:#fff}
.qa-c.on{box-shadow:inset 3px 0 0 #b8860b}
.qa-c .h{display:flex;justify-content:space-between;align-items:baseline;gap:8px}
.qa-c .h b{font:600 16px/1.1 var(--f-display)}
.qa-c .h small{font:600 12px/1 var(--f-display);opacity:.8;font-variant-numeric:tabular-nums;white-space:nowrap}
.qa-c .l{font-size:12.5px;line-height:1.3}
.qa-c .l i{display:block;opacity:.7;font-style:normal;font-variant-numeric:tabular-nums}
.qa-c .b{display:flex;gap:6px}
.qa-btn{all:unset;box-sizing:border-box;cursor:pointer;flex:1;min-height:36px;padding:9px 8px;border-radius:10px;background:#232a33;color:#f2f4f6;font:600 13.5px/1.1 var(--f-display);text-align:center}
.qa-btn:hover,.qa-btn:focus-visible{background:#3a4552;color:#fff}
.qa-btn:focus-visible{outline:2px solid var(--sign);outline-offset:1px}
.qa-btn.alt{background:#fff;color:#232a33;box-shadow:inset 0 0 0 1px rgba(35,42,51,.28)}
.qa-btn.alt:not(.sure):is(:hover,:focus-visible){background:#e3e9ef;color:#232a33}
.qa-c .w .qa-btn{font-size:12.5px;min-height:32px}
.qa-c .why{font-size:11.5px;opacity:.7}
.qa-btn.sure{background:#7a1f1f;color:#fff}
.qa-btn[disabled]{opacity:.62;cursor:default}
.qa-quiet{font-size:12px;opacity:.7;padding:6px 10px}
.qa-sec{padding:2px 2px 8px}
.qa-sec .ph-sec{font:600 12px/1 var(--f-display);opacity:.75;padding:8px 0 4px}
.qa-sec .st{font-size:12.5px;padding:2px 0 4px}
.qa-sec .rw{display:flex;justify-content:space-between;align-items:center;gap:8px;min-height:36px;padding:4px 0;border-bottom:1px solid rgba(35,42,51,.09);font-size:13px}
.qa-sec .rw .n{display:flex;flex-direction:column;gap:1px;min-width:0}
.qa-sec .rw small{font-size:11.5px;opacity:.75;line-height:1.25}
.qa-sec .rw.locked{opacity:.68}
.qa-sec button{all:unset;box-sizing:border-box;cursor:pointer;min-width:36px;min-height:36px;display:inline-grid;place-items:center;border-radius:10px;background:#232a33;color:#f2f4f6}
.qa-sec button:hover,.qa-sec button:focus-visible{background:#3a4552;color:#fff}
.qa-sec button:focus-visible{outline:2px solid var(--sign);outline-offset:1px}
html.touch .qa-btn,html.touch .qa-sec button{min-height:44px;min-width:44px}
`;

let cssDone = false;
const COOP = "#coop";
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const far = (m: number) => (m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`);

export function questsPhoneApp(host: QuestsAppHost) {
  let sure: string | null = null;
  let shown = "";
  return {
    name: "Quests",
    sub: "jobs · locals · story",
    color: "#a07a1c",
    title: "Quests",
    foot: "Track one to follow it on the HUD · Esc back",
    back: (): boolean => {
      if (sure === null) return false;
      sure = null;
      return true;
    },
    render(body: HTMLElement, full = true): void {
      if (!cssDone) {
        cssDone = true;
        const st = document.createElement("style");
        st.textContent = CSS;
        document.head.appendChild(st);
      }
      const draw = () => {
        const log = host.log();
        const extra = host.sections();
        const wy = new Map(log.active.map((a) => [a.id, a.target ? host.ways(a.id, a.target) : null] as const));
        const marks = log.offers.map((o) => host.offerMarked(o));
        const sig = `${sure}|${marks}|${JSON.stringify(log)}|${extra}|${JSON.stringify([...wy])}`;
        if (!full && sig === shown) return;
        shown = sig;
        full = true;
        // a live distance redraws the body: keep the finger's or key's place and the scroll
        const at = document.activeElement as HTMLElement | null;
        const keep = at && body.contains(at) ? [...body.querySelectorAll("button")].indexOf(at as HTMLButtonElement) : -1;
        const top = body.scrollTop;
        const co = log.coop;
        const coopCard = co
          ? `<div class="qa-c${co.tracked ? " on" : ""}"><div class="h"><b>${esc(co.title)}</b><small>👥 co-op</small></div>` +
            `<div class="l">${esc(co.step)}${co.prog ? `<i>${esc(co.prog)}</i>` : ""}<i>With ${esc(co.who)} · ${esc(co.giver)}</i></div>` +
            `<div class="b"><button class="qa-btn" data-track="${log.active.length}"${co.tracked ? " disabled" : ""}>${co.tracked ? "Tracking" : "Track"}</button>` +
            `<button class="qa-btn alt${sure === COOP ? " sure" : ""}" data-leave>${sure === COOP ? "Confirm leave" : "Leave"}</button></div></div>`
          : "";
        const ways = (a: QuestLog["active"][number]): string => {
          if (!a.target) return "";
          const w = wy.get(a.id);
          if (!w) return "";
          const hop = w.hop;
          const btns =
            `<button class="qa-btn alt" data-go="mark" data-id="${esc(a.id)}">${w.marked ? "Remove marker" : "Show on map"}</button>` +
            (w.fare !== null ? `<button class="qa-btn alt" data-go="taxi" data-id="${esc(a.id)}">Taxi · €${w.fare}</button>` : "") +
            (hop ? `<button class="qa-btn alt" data-go="hop" data-id="${esc(a.id)}"${hop.why ? " disabled" : ""}>Teleport</button>` : "");
          const note = hop ? `<div class="why">Teleport lands at ${esc(hop.name)}${hop.why ? `: ${esc(hop.why)}` : ""}.</div>` : "";
          return `<div class="b w">${btns}</div>${note}`;
        };
        const active = log.active.length
          ? log.active
              .map(
                (a) =>
                  `<div class="qa-c${a.tracked ? " on" : ""}"><div class="h"><b>${esc(a.title)}</b><small>${a.step}/${a.steps}</small></div>` +
                  `<div class="l">${a.handIn ? `Hand it in to ${esc(a.giver)}.` : esc(onTouch(a.text))}${a.prog ? `<i>${esc(a.prog)}</i>` : ""}</div>` +
                  ways(a) +
                  `<div class="b"><button class="qa-btn" data-track="${a.n}"${a.tracked ? " disabled" : ""}>${a.tracked ? "Tracking" : "Track"}</button>` +
                  `<button class="qa-btn alt${sure === a.id ? " sure" : ""}" data-drop="${esc(a.id)}">${sure === a.id ? "Confirm drop" : "Drop"}</button></div></div>`,
              )
              .join("")
          : co
            ? ""
            : `<div class="qa-quiet">Nothing on. Anyone with a "!" over their head has a job.</div>`;
        const offers = log.offers.length
          ? log.offers
              .map(
                (o, i) =>
                  `<div class="qa-c"><div class="h"><b>${esc(o.title)}</b><small>${far(o.dist)}</small></div><div class="l">${esc(o.giver)}: ${esc(onTouch(o.pitch))}<i>Pays about €${o.money}</i></div>` +
                  `<div class="b w"><button class="qa-btn alt" data-offer="${i}">${marks[i] ? "Remove marker" : "Show on map"}</button></div></div>`,
              )
              .join("")
          : `<div class="qa-quiet">The locals have no more jobs today.</div>`;
        const jobs = `<div class="qa-h">Jobs on offer</div>${offers}`;
        const busy = log.active.length > 0 || !!co;
        body.innerHTML =
          `<div class="qa-top"><span>Done</span><b>${log.done}/${log.total}</b></div>` +
          `<div class="qa-h">On now · ${log.active.length}/${log.max}</div>${active}${coopCard}` +
          `${busy ? "" : jobs}<div class="qa-sec">${extra}</div>${busy ? jobs : ""}`;
        body.querySelectorAll<HTMLButtonElement>("[data-offer]").forEach((b) => {
          b.onclick = () => {
            sure = null;
            host.markOffer(log.offers[Number(b.dataset.offer)]);
            draw();
          };
        });
        body.querySelectorAll<HTMLButtonElement>("[data-track]").forEach((b) => {
          b.onclick = () => {
            sure = null;
            host.track(Number(b.dataset.track));
            draw();
          };
        });
        body.querySelectorAll<HTMLButtonElement>("[data-leave]").forEach((b) => {
          b.onclick = () => {
            if (sure !== COOP) sure = COOP;
            else {
              sure = null;
              host.leaveCoop();
            }
            draw();
            body.querySelector<HTMLButtonElement>("[data-leave]")?.focus();
          };
        });
        body.querySelectorAll<HTMLButtonElement>("[data-go]").forEach((b) => {
          b.onclick = () => {
            const a = log.active.find((q) => q.id === b.dataset.id);
            if (!a?.target) return;
            sure = null;
            host.go(b.dataset.go as "mark" | "taxi" | "hop", a.id, a.target);
            draw();
          };
        });
        body.querySelectorAll<HTMLButtonElement>("[data-drop]").forEach((b) => {
          b.onclick = () => {
            const id = b.dataset.drop!;
            if (sure !== id) sure = id;
            else {
              sure = null;
              host.drop(id);
            }
            draw();
            body.querySelector<HTMLButtonElement>(`[data-drop="${id}"]`)?.focus();
          };
        });
        body.scrollTop = top;
        if (keep >= 0) body.querySelectorAll("button")[keep]?.focus();
      };
      if (full) sure = null;
      draw();
    },
  };
}
