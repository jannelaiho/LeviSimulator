/**
 * The cabin shop phone app (src/player/phone.ts cabinsApp): the log cabins near the village with their state,
 * distance and direction, and Rent / Buy buttons that do what the sign by the door does, from anywhere.
 * Buying costs a lot, so a tap on Buy first turns into "Confirm €3000"; any other tap, Esc or leaving the app
 * clears it. Keys: ↑/↓ + Enter (the phone moves focus), Esc back. Fingers: 44 px targets.
 * Everything shown is ours; no player text.
 */
import type { CabinCard } from "./phoneModel";

export interface CabinsAppHost {
  cards: () => CabinCard[];
  money: () => number;
  /** the deal, with the toast and the save; true when it went through */
  rent: (id: string) => boolean;
  buy: (id: string) => boolean;
}

const CSS = `
.cb-top{display:flex;justify-content:space-between;align-items:baseline;padding:7px 10px 6px;background:#232a33;color:#f2f4f6;font-size:12.5px}
.cb-top b{font:600 18px/1 var(--f-display);color:#fff;font-variant-numeric:tabular-nums}
.cb-c{display:flex;flex-direction:column;gap:6px;padding:8px 8px 9px;border-bottom:1px solid rgba(35,42,51,.25);background:#f2f4f6}
.cb-c.mine{box-shadow:inset 4px 0 0 #b8860b}
.cb-c .h{display:flex;justify-content:space-between;align-items:baseline;gap:8px}
.cb-c .h b{font:600 16px/1.1 var(--f-display)}
.cb-c .h small{font:600 12px/1 var(--f-display);opacity:.8;font-variant-numeric:tabular-nums;white-space:nowrap}
.cb-c .l{font-size:12.5px;line-height:1.3;opacity:.85}
.cb-c .b{display:flex;gap:6px}
.cb-btn{all:unset;box-sizing:border-box;cursor:pointer;flex:1;min-height:36px;padding:9px 6px 7px;background:#232a33;color:#f2f4f6;font:600 13.5px/1.1 var(--f-display);text-align:center}
.cb-btn:hover,.cb-btn:focus-visible{background:var(--sign);color:var(--ink)}
.cb-btn.alt{background:#fff;color:#232a33;box-shadow:inset 0 0 0 2px #232a33}
.cb-btn.alt:hover,.cb-btn.alt:focus-visible{background:var(--sign)}
.cb-btn.sure{background:#7a1f1f;color:#fff}
.cb-btn[disabled]{opacity:.4;cursor:default}
.cb-quiet{font-size:12px;opacity:.7;padding:6px 8px}
html.touch .cb-btn{min-height:44px}
`;

let cssDone = false;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export function cabinsPhoneApp(host: CabinsAppHost) {
  /** the Buy button waiting for its second tap */
  let sure: string | null = null;
  /** what the body shows now, so a refresh with nothing new draws nothing */
  let shown = "";
  return {
    name: "Cabins",
    sub: "rent · buy · keys",
    color: "#7a5230",
    title: "Cabins",
    foot: "Rent a few nights or buy one for good · Esc back",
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
        const cards = host.cards();
        const sig = `${sure}|${Math.floor(host.money())}|${JSON.stringify(cards)}`;
        if (!full && sig === shown) return;
        shown = sig;
        full = true;
        body.innerHTML =
          `<div class="cb-top"><span>Your wallet</span><b>€${Math.floor(host.money())}</b></div>` +
          (cards.length
            ? cards
                .map((c) => {
                  const buyBtn = c.buy
                    ? `<button class="cb-btn alt${sure === c.id ? " sure" : ""}" data-buy="${esc(c.id)}"${c.buyShort ? " disabled" : ""}>${
                        sure === c.id ? `Confirm €${c.buy.price}` : `Buy €${c.buy.price}`
                      }</button>`
                    : "";
                  const rentBtn = c.rent
                    ? `<button class="cb-btn" data-rent="${esc(c.id)}"${c.rentShort ? " disabled" : ""}>${esc(c.rent.label)} €${c.rent.price}</button>`
                    : "";
                  return `<div class="cb-c${c.status === "free" ? "" : " mine"}"><div class="h"><b>${esc(c.name)}</b><small>${c.arrow} ${c.dist} m</small></div><div class="l">${esc(c.line)}</div>${
                    rentBtn || buyBtn ? `<div class="b">${rentBtn}${buyBtn}</div>` : ""
                  }</div>`;
                })
                .join("")
            : `<div class="cb-quiet">No cabins to let in this part of the world.</div>`) +
          `<div class="cb-quiet">Decorations are in the catalogue on the coffee table, inside a cabin you hold the key to.</div>`;
        body.querySelectorAll<HTMLButtonElement>("[data-rent]").forEach((b) => {
          b.onclick = () => {
            sure = null;
            host.rent(b.dataset.rent!);
            draw();
          };
        });
        body.querySelectorAll<HTMLButtonElement>("[data-buy]").forEach((b) => {
          b.onclick = () => {
            const id = b.dataset.buy!;
            if (sure !== id) sure = id;
            else {
              sure = null;
              host.buy(id);
            }
            draw();
            body.querySelector<HTMLButtonElement>(`[data-buy="${id}"]`)?.focus();
          };
        });
      };
      if (full) sure = null;
      draw();
    },
  };
}
