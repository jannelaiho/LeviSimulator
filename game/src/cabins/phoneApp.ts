import type { CabinCard } from "./phoneModel";

export interface CabinsAppHost {
  cards: () => CabinCard[];
  money: () => number;
  rent: (id: string) => boolean;
  buy: (id: string) => boolean;
}

const CSS = `
.cb-top{display:flex;justify-content:space-between;align-items:baseline;padding:10px 12px;background:linear-gradient(160deg,#313b47,#1f252d);border-radius:12px;box-shadow:0 1px 2px rgba(35,42,51,.18);color:#f2f4f6;font-size:12.5px}
.cb-top b{font:600 18px/1 var(--f-display);color:#fff;font-variant-numeric:tabular-nums}
.cb-c{display:flex;flex-direction:column;gap:6px;padding:8px 8px 9px;border:1px solid rgba(35,42,51,.09);border-radius:12px;background:#fff}
.cb-c.mine{box-shadow:inset 3px 0 0 #b8860b}
.cb-c .h{display:flex;justify-content:space-between;align-items:baseline;gap:8px}
.cb-c .h b{font:600 16px/1.1 var(--f-display)}
.cb-c .h small{font:600 12px/1 var(--f-display);opacity:.8;font-variant-numeric:tabular-nums;white-space:nowrap}
.cb-c .l{font-size:12.5px;line-height:1.3;opacity:.85}
.cb-c .b{display:flex;gap:6px}
.cb-btn{all:unset;box-sizing:border-box;cursor:pointer;flex:1;min-height:36px;padding:9px 8px;border-radius:10px;background:#232a33;color:#f2f4f6;font:600 13.5px/1.1 var(--f-display);text-align:center}
.cb-btn:hover,.cb-btn:focus-visible{background:#3a4552;color:#fff}
.cb-btn:focus-visible{outline:2px solid var(--sign);outline-offset:1px}
.cb-btn.alt{background:#fff;color:#232a33;box-shadow:inset 0 0 0 1px rgba(35,42,51,.28)}
.cb-btn.alt:not(.sure):is(:hover,:focus-visible){background:#e3e9ef;color:#232a33}
.cb-btn.sure{background:#7a1f1f;color:#fff}
.cb-btn[disabled]{opacity:.62;cursor:default}
.cb-quiet{font-size:12px;opacity:.7;padding:6px 8px}
html.touch .cb-btn{min-height:44px}
`;

let cssDone = false;
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export function cabinsPhoneApp(host: CabinsAppHost) {
  let sure: string | null = null;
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
