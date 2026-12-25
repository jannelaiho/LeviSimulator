import { audio } from "../audio";
import { calmMotion } from "../comfort/motion";
import { sceneTaken } from "../cutscene/holdSkip";
import { defineFeature } from "../features/context";
import type { SimState } from "../sim/types";
import { popCard } from "../ui/popCard";
import { couponAt, drawLeaf, LEAF_H, LEAF_W, stampCoupon } from "./paper";
import { cardFull, PLACES, stampCount } from "./rules";

declare module "../features/context" {
  interface Handles {
    coffeecard: { leaves(): HTMLElement | null };
  }
}

const SHOW_S = 4.6;
const REACH_MS = 520;
const DOWN_MS = 200;
const HOLD_MS = 150;
const AWAY_MS = 300;
const PER_LEAF = 9;

const CSS = `
.coffee.pop-card{width:min(440px,calc(100vw - 24px),calc((100vh - 40px)*${(LEAF_W / LEAF_H).toFixed(3)}));padding:0;border-radius:3px;border-image:none!important;background:none!important;overflow:visible;pointer-events:none;
  box-shadow:0 1px 0 rgba(60,40,20,.5),0 12px 28px rgba(10,14,24,.45)}
html.touch .coffee.pop-card{width:min(440px,calc(100vw - 24px),100vh)}
html.coffee-up .tc-tags{visibility:hidden}
.coffee canvas,.coffee-leaves canvas{display:block;width:100%;height:auto}
.coffee canvas{border-radius:3px}
.coffee svg{position:absolute;width:25%;opacity:0;transform:translate(-50%,-50%)}
.coffee-leaves{border-radius:3px;overflow:hidden;box-shadow:0 1px 3px rgba(35,42,51,.35)}
.coffee-leaves canvas+canvas{border-top:1px solid rgba(80,55,30,.55)}
`;

/** The stamp from above: a wooden block with a turned handle. */
const TOOL = `<svg viewBox="0 0 100 100" aria-hidden="true"><rect x="10" y="14" width="80" height="74" rx="5" fill="#5b3a22"/><rect x="10" y="14" width="80" height="68" rx="5" fill="#a8743f"/>
<path d="M14 30H86M14 47H86M14 66H86" stroke="#8f5f31" stroke-width="2"/><circle cx="50" cy="50" r="25" fill="#3b2115"/><circle cx="50" cy="47" r="23" fill="#7a4a29"/><ellipse cx="43" cy="39" rx="9" ry="6" fill="#b98a58"/></svg>`;

export default defineFeature(
  "coffeecard",
  PLACES.length > 0 && {
    after: ["phone", "interiors"],
    mount(ctx) {
      const phone = ctx.get("phone");
      const style = document.createElement("style");
      style.textContent = CSS;
      document.head.append(style);
      const card = document.createElement("div");
      card.className = "coffee pop-card";
      card.setAttribute("role", "img");
      ctx.hud.root.append(card);
      const pop = popCard(card, SHOW_S);

      let state: SimState | null = null;
      let seen = 0;
      let turn = 0;
      let up = false;
      const mark = (on: boolean): void => void document.documentElement.classList.toggle("coffee-up", (up = on));
      const sharp = (): number => Math.min(2, devicePixelRatio || 1);

      function show(s: SimState): void {
        const mine = ++turn;
        const venue = s.coffeeCard![seen];
        const at = PLACES.findIndex((p) => p.venue === venue);
        seen++;
        if (at < 0) return;
        const leaf = Math.floor(at / PER_LEAF);
        const i = at % PER_LEAF;
        const calm = calmMotion();
        const paper = drawLeaf(leaf, new Set(s.coffeeCard!.slice(0, calm ? seen : seen - 1)), sharp());
        card.setAttribute("aria-label", `Coffee card: ${PLACES[at].name} stamped, ${stampCount(s)} of ${PLACES.length}`);
        card.replaceChildren(paper);
        pop.show(true);
        mark(true);
        if (!calm) press(paper, leaf, i, mine);
        if (seen === 1) ctx.toast("A coffee card. It lives in your phone, under Visit Sirkka.", "good");
        else if (cardFull(s)) ctx.toast("The card is full. Your coffee is free at all of them.", "good");
      }

      function press(paper: HTMLCanvasElement, leaf: number, i: number, mine: number): void {
        const { x, y } = couponAt(i);
        card.insertAdjacentHTML("beforeend", TOOL);
        const tool = card.lastElementChild as SVGElement;
        tool.style.left = `${(x / LEAF_W) * 100}%`;
        tool.style.top = `${(y / LEAF_H) * 100}%`;
        const total = DOWN_MS + HOLD_MS + AWAY_MS;
        const down = { transform: "translate(-50%,-50%)", filter: "drop-shadow(1px 2px 1px rgba(20,10,0,.5))" };
        const up = { transform: "translate(60%,75%) scale(1.8) rotate(16deg)", filter: "drop-shadow(16px 26px 10px rgba(20,10,0,.3))" };
        tool.animate(
          [
            { ...up, easing: "cubic-bezier(.5,0,.9,.6)" },
            { ...down, offset: DOWN_MS / total },
            { ...down, offset: (DOWN_MS + HOLD_MS) / total, easing: "cubic-bezier(.3,.2,.6,1)" },
            up,
          ],
          { duration: total, delay: REACH_MS },
        );
        // solid wood: it fades only at the far end of its way
        tool.animate([{ opacity: 0 }, { opacity: 1, offset: 0.08 }, { opacity: 1, offset: 0.9 }, { opacity: 0 }], { duration: total, delay: REACH_MS });
        window.setTimeout(() => {
          if (mine !== turn || !paper.isConnected) return;
          stampCoupon(paper, leaf, i);
          audio.play("woodKnock", null, { gain: 0.5, pitch: 0.7 });
          paper.animate([{ transform: "translateY(2px)" }, { transform: "none" }], { duration: 110 });
        }, REACH_MS + DOWN_MS);
      }

      ctx.onFrame("afterVehicles", (f) => {
        const s = f.state;
        if (up && !pop.isOpen()) mark(false);
        if (s !== state) {
          state = s;
          seen = s.coffeeCard?.length ?? 0;
          turn++;
          return;
        }
        if ((s.coffeeCard?.length ?? 0) <= seen || !f.playing || f.paused || pop.isOpen() || ctx.ui.choice.isOpen || phone.isOpen || sceneTaken()) return;
        show(s);
      });

      ctx.onDispose(() => (turn++, mark(false), card.remove(), style.remove()));
      return {
        leaves() {
          const s = ctx.state();
          if (!stampCount(s)) return null;
          const both = document.createElement("div");
          both.className = "coffee-leaves";
          const stamped = new Set(s.coffeeCard);
          for (let k = 0; k * PER_LEAF < PLACES.length; k++) both.append(drawLeaf(k, stamped, sharp()));
          both.setAttribute("role", "img");
          both.setAttribute("aria-label", `Coffee card, ${stampCount(s)} of ${PLACES.length} stamps`);
          return both;
        },
      };
    },
  },
);
