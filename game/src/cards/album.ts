/**
 * (cards) The lazily loaded part of the bufo cards: the catalogue, card rendering (DOM + CSS, our own frame),
 * the Bufo Album phone app (sets, pages, detail; search and the full grid in ./collection.ts) and the pack opening view.
 * Loaded by src/cards/index.ts the first time the album is opened. Card images load per card, only when shown.
 * Every name goes in through esc() / textContent.
 */
import catalogue from "./catalogue.json";
import { FINISHES, oneIn, PITY, RARITY_POINTS, RATE, rollPack, type Pull } from "./odds";
import type { CharCards, Copy } from "./store";
import { doTrade, tradeOptions, type TradeOption } from "./trade";
import { audio } from "../audio";
import { TOUCH } from "../ui/device";
import { collButtonHtml, createCollection } from "./collection"; // (coll)
import { PackRip, reducedMotion, sfx } from "./rip"; // (packrip) the tear-open pack

export interface AlbumHost {
  data: () => CharCards | null;
  touch: () => void;
  save: () => void;
  gameDay: () => number;
  report: (distinct: number, score: number) => void;
  maxPacks: number;
}

export interface Album {
  render: (body: HTMLElement, foot: HTMLElement | null) => void;
  back: () => boolean;
  key: (code: string) => boolean;
  overlayKey: (code: string, e: KeyboardEvent) => boolean;
  readonly overlayOpen: boolean;
  /** (fix3) start the pack opening now (the "open it now" offer); false when there is nothing to open */
  openPack: () => boolean;
}

// ------------------------------------------------------------------ the catalogue

export interface CardCatalogue {
  sets: [string, string][];
  cards: [string, number, number, number][];
  names: Record<string, string>;
}
export const CARD_CATALOGUE: CardCatalogue = {
  sets: catalogue.sets.map((row): [string, string] => {
    const [id, name] = row;
    if (row.length !== 2 || typeof id !== "string" || typeof name !== "string") throw new Error("invalid card set");
    return [id, name];
  }),
  cards: catalogue.cards.map((row): [string, number, number, number] => {
    const [id, set, rarity, flags] = row;
    if (
      row.length !== 4 ||
      typeof id !== "string" ||
      typeof set !== "number" ||
      !Number.isFinite(set) ||
      typeof rarity !== "number" ||
      !Number.isFinite(rarity) ||
      typeof flags !== "number" ||
      !Number.isFinite(flags)
    )
      throw new Error("invalid card");
    return [id, set, rarity, flags];
  }),
  names: catalogue.names,
};
const CAT = CARD_CATALOGUE;
const N = CAT.cards.length;
const ID = CAT.cards.map((c) => c[0]);
const SET = CAT.cards.map((c) => c[1]);
const RAR = CAT.cards.map((c) => c[2]);
const FLAGS = CAT.cards.map((c) => c[3]);
const INDEX = new Map(ID.map((id, i) => [id, i]));
const BY_RARITY: number[][] = [[], [], [], [], []];
const BY_SET: number[][] = CAT.sets.map(() => []);
for (let i = 0; i < N; i++) {
  BY_RARITY[RAR[i]].push(i);
  BY_SET[SET[i]].push(i);
}
const BY_RARITY_ID = BY_RARITY.map((t) => t.map((i) => ID[i]));
const nameOf = (i: number) =>
  CAT.names[ID[i]] ??
  ID[i]
    .split("-")
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1))
    .join(" ");
const BASE = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? "/";
const imgOf = (i: number) => `${BASE}cards/i/${ID[i]}.${FLAGS[i] & 2 ? "gif" : "webp"}`;
const numOf = (i: number) => String(i + 1).padStart(4, "0");
const RNAME = ["Common", "Uncommon", "Rare", "Epic", "Legendary"];
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const rng = (): number => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;

/** the copy to show for a card: the rarest finish, then the first pulled */
function bestCopy(copies: Copy[] | undefined): Copy | null {
  if (!copies || !copies.length) return null;
  return copies.reduce((a, b) => (FINISHES[b[1]].mul > FINISHES[a[1]].mul ? b : a));
}

export function collectionScore(c: CharCards): { distinct: number; score: number } {
  let distinct = 0,
    score = 0;
  for (const [id, copies] of Object.entries(c.c)) {
    const i = INDEX.get(id);
    const b = bestCopy(copies);
    if (i === undefined || !b) continue;
    distinct++;
    score += RARITY_POINTS[RAR[i]] * FINISHES[b[1]].mul;
  }
  return { distinct, score: Math.round(score) };
}

// ------------------------------------------------------------------ card rendering

const CSS = `
.bc{--c1:#9aa0a6;--c2:#4b5157;--c3:#e6e9ec;position:relative;box-sizing:border-box;width:10em;height:14em;flex:none;border-radius:.55em;padding:.42em;
  background:linear-gradient(145deg,var(--c1),var(--c2) 70%,var(--c1));box-shadow:0 .12em .5em rgba(0,0,0,.45),inset 0 0 0 .08em rgba(255,255,255,.35);
  display:flex;flex-direction:column;gap:.28em;color:#fff;font-family:var(--f-display,system-ui);overflow:hidden;user-select:none;-webkit-user-select:none}
.bc.r1{--c1:#5dbb63;--c2:#23602a;--c3:#e4f4e2}
.bc.r2{--c1:#4d93e6;--c2:#173f73;--c3:#e0ecfa}
.bc.r3{--c1:#b06ae6;--c2:#4b2170;--c3:#f0e4fa}
.bc.r4{--c1:#f3c449;--c2:#8a5a07;--c3:#fff4d6}
.bc.r4{background:linear-gradient(135deg,#ffe28a,#c98a12 35%,#fff1b8 50%,#b57708 70%,#ffd768)}
.bc-top{display:flex;align-items:center;gap:.3em;min-height:2.05em;padding:.2em .45em;border-radius:.3em .3em .15em .15em;background:linear-gradient(180deg,rgba(0,0,0,.18),rgba(0,0,0,.42)),var(--c2);
  box-shadow:inset 0 .06em 0 rgba(255,255,255,.25)}
.bc-name{flex:1;min-width:0;font-weight:700;font-size:.78em;line-height:1.08;letter-spacing:.02em;text-transform:uppercase;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;max-height:2.16em;text-shadow:0 .06em .1em rgba(0,0,0,.5)}
.bc-name.n1{font-size:.68em}
.bc-name.n2{font-size:.6em}
.bc-name.n3{font-size:.52em;line-height:1.12;max-height:2.24em}
.bc-gem{flex:none;width:.7em;height:.7em;transform:rotate(45deg);background:var(--c3);box-shadow:0 0 0 .1em var(--c2),0 0 .35em var(--c1)}
.bc-art{position:relative;flex:1;min-height:0;border-radius:.2em;overflow:hidden;
  background:radial-gradient(circle at 20% 30%,#fff 0 .06em,transparent .07em) 0 0/1.3em 1.3em,radial-gradient(circle at 70% 80%,#fff 0 .05em,transparent .06em) 0 0/1.7em 1.7em,linear-gradient(180deg,var(--c3),#dfe8ef 70%,#c8d6e0);
  box-shadow:inset 0 0 0 .12em rgba(0,0,0,.45),inset 0 .25em .5em rgba(0,0,0,.18)}
.bc-art img{position:absolute;inset:6% 6% 4%;width:88%;height:90%;object-fit:contain;image-rendering:auto;filter:drop-shadow(0 .12em .1em rgba(0,0,0,.3))}
.bc-foot{display:flex;justify-content:space-between;align-items:center;padding:.18em .45em .12em;border-radius:.15em .15em .3em .3em;background:rgba(0,0,0,.45);font-size:.52em;font-weight:700;letter-spacing:.08em;text-transform:uppercase;font-variant-numeric:tabular-nums}
.bc-foot i{font-style:normal;opacity:.85}
.bc.mini{border-radius:.5em;padding:.5em}
.bc.mini .bc-top,.bc.mini .bc-foot{display:none}
.bc.mini .bc-art img{inset:4%;width:92%;height:92%}
.bc .bc-n{position:absolute;left:.45em;bottom:.35em;padding:.15em .3em .05em;border-radius:.25em;background:rgba(0,0,0,.55);font:700 1.7em/1 var(--f-display,system-ui);color:#fff;text-shadow:0 0 .2em #000,0 0 .1em #000;display:none}
.bc.mini .bc-n{display:block}
.bc .bc-x{position:absolute;right:.45em;top:.4em;padding:.15em .35em .05em;border-radius:.3em;background:#0d1014;color:#fff;font:700 1.8em/1 var(--f-display,system-ui);display:none}
.bc.mini .bc-x{display:block}
.bc.sil{background:linear-gradient(145deg,#7b8288,#3d4247)}
.bc.sil .bc-art{background:repeating-linear-gradient(45deg,#cfd6db 0 .35em,#c3cbd1 .35em .7em)}
.bc.sil .bc-art::after{content:"";position:absolute;inset:10% 8% 6%;background:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'%3E%3Cg fill='%23000' fill-opacity='.3'%3E%3Ccircle cx='29' cy='36' r='15'/%3E%3Ccircle cx='71' cy='36' r='15'/%3E%3Cellipse cx='50' cy='66' rx='42' ry='30'/%3E%3C/g%3E%3C/svg%3E") center/contain no-repeat}
.bc.sil .bc-gem{background:#888}
/* finishes */
.bc-fx,.bc-sig{position:absolute;inset:0;pointer-events:none;display:none}
.bc.f1 .bc-fx{display:block;border-radius:inherit;mix-blend-mode:color-dodge;opacity:.7;
  background:linear-gradient(115deg,transparent 20%,rgba(255,80,160,.55) 30%,rgba(255,220,90,.55) 38%,rgba(90,255,170,.55) 46%,rgba(80,170,255,.55) 54%,rgba(190,110,255,.55) 62%,transparent 72%) var(--hx,0%) 0/250% 100%;
  animation:bc-holo 4.5s ease-in-out infinite alternate}
.bc.f1.tilt .bc-fx{animation:none}
@keyframes bc-holo{from{background-position:0% 0}to{background-position:100% 0}}
.bc.f1 .bc-art{background:linear-gradient(115deg,#fbe3f2,#e3f6ff,#eaffef,#fff6dc)}
.bc.f2{background:linear-gradient(135deg,#fff3b0,#d29a1c 30%,#fff7d0 48%,#b37a0b 66%,#ffe07a)}
.bc.f2 .bc-top,.bc.f2 .bc-foot{background:linear-gradient(180deg,#8a5f07,#5c3d02);color:#ffeaa6}
.bc.f2 .bc-art{background:radial-gradient(circle at 50% 40%,#fff8dc,#f0cf74 70%,#c8962a)}
.bc.f2 .bc-fx{display:block;mix-blend-mode:soft-light;background:linear-gradient(120deg,transparent 35%,rgba(255,255,255,.8) 50%,transparent 65%) var(--hx,0%) 0/300% 100%;animation:bc-holo 3.2s ease-in-out infinite alternate}
.bc.f3{background:#0b0f0d;box-shadow:0 .12em .5em rgba(0,0,0,.6),inset 0 0 0 .1em #2bff88}
.bc.f3 .bc-top,.bc.f3 .bc-foot{background:#06120b;color:#5dffa7;font-family:ui-monospace,Menlo,Consolas,monospace}
.bc.f3 .bc-art{background:#0d1a14}
.bc.f3 .bc-art img{filter:drop-shadow(.08em 0 0 rgba(255,0,80,.75)) drop-shadow(-.08em 0 0 rgba(0,230,255,.75));animation:bc-glitch 2.6s steps(1) infinite}
.bc.f3 .bc-fx{display:block;border-radius:inherit;background:repeating-linear-gradient(0deg,rgba(0,0,0,.28) 0 .1em,transparent .1em .26em);mix-blend-mode:multiply}
@keyframes bc-glitch{0%,86%,100%{transform:none}88%{transform:translate(.12em,-.05em) skewX(4deg)}91%{transform:translate(-.15em,.04em)}94%{transform:translate(.06em,0) skewX(-3deg)}}
.bc.f4 .bc-art{position:absolute;inset:0;border-radius:inherit;box-shadow:inset 0 0 0 .42em var(--c2),inset 0 0 0 .5em rgba(255,255,255,.3)}
.bc.f4 .bc-art img{inset:12% 2% 8%;width:96%;height:80%;transform:scale(1.18)}
.bc.f4 .bc-top,.bc.f4 .bc-foot{position:relative;z-index:1;background:rgba(10,14,20,.55)}
.bc.f4 .bc-top{margin-bottom:auto}
.bc.f4 .bc-art{background:radial-gradient(circle at 50% 35%,#fff,var(--c3) 45%,var(--c1))}
.bc.f5 .bc-sig{display:block}
.bc-sig b{position:absolute;left:8%;right:4%;top:52%;transform:rotate(-14deg);text-align:center;font:italic 700 2.1em/1 "Brush Script MT","Segoe Script","Snell Roundhand",cursive;
  color:#f5d061;text-shadow:0 0 .06em #5a3a00,0 .04em .05em #3d2600,0 0 .4em rgba(255,210,90,.6);letter-spacing:-.02em}
.bc-anim{display:inline-block;margin-left:.3em;opacity:.9}
.bc-new{position:absolute;right:-.2em;top:.7em;z-index:2;padding:.25em .5em .15em;background:#e4352b;color:#fff;font:700 .6em/1 var(--f-display,system-ui);letter-spacing:.1em;transform:rotate(8deg);box-shadow:0 .1em .2em rgba(0,0,0,.4)}

/* album (inside the phone) */
.ba-sum{padding:8px 10px;background:#1c2418;color:#c6cfb0;display:flex;flex-direction:column;gap:6px}
.ba-sum .l1{display:flex;justify-content:space-between;align-items:baseline;font:700 15px/1.1 var(--f-display);letter-spacing:.03em;text-transform:uppercase}
.ba-sum .l1 b{color:#fff;font-size:20px}
.ba-bar{height:5px;background:rgba(198,207,176,.25)}
.ba-bar i{display:block;height:100%;background:#7fd36d}
.ba-pack{all:unset;box-sizing:border-box;cursor:pointer;display:flex;align-items:center;gap:10px;padding:8px 10px;background:linear-gradient(135deg,#2f7d3b,#5cbf5a 55%,#1d5a2b);color:#fff;box-shadow:inset 0 0 0 2px #e9c46a}
.ba-pack[disabled]{filter:grayscale(1) brightness(.8);cursor:default}
.ba-pack:not([disabled]):hover,.ba-pack:focus-visible{outline:2px solid var(--sign,#ffd21a);outline-offset:1px}
.ba-pack b{font:700 16px/1.05 var(--f-display);letter-spacing:.04em;text-transform:uppercase}
.ba-pack small{display:block;font-size:11px;opacity:.9}
.ba-pk{flex:none;width:26px;height:36px;border-radius:3px;background:linear-gradient(135deg,#1d5a2b,#5cbf5a);box-shadow:0 0 0 2px #e9c46a,2px 3px 0 rgba(0,0,0,.35);position:relative}
.ba-pk::after{content:"";position:absolute;left:5px;right:5px;top:11px;height:12px;border-radius:50%;background:#c6e8a8}
.ba-trade{all:unset;box-sizing:border-box;cursor:pointer;display:flex;align-items:center;min-height:44px;padding:6px 10px;font:600 13px/1.15 var(--f-body);box-shadow:inset 0 0 0 1px rgba(28,36,24,.55)}
.ba-trade:hover,.ba-trade:focus-visible{background:#1c2418;color:#c6cfb0;outline:none}
.ba-trade small{margin-left:auto;padding-left:8px;font-size:11px;opacity:.75}
.ba-trades{display:flex;flex-direction:column;gap:4px}
.ba-luck{font-size:11.5px;opacity:.8;font-style:italic;padding:0 2px}
.ba-set{all:unset;box-sizing:border-box;width:100%;cursor:pointer;display:flex;flex-direction:column;gap:3px;padding:6px 6px 7px;border-bottom:1px solid rgba(28,36,24,.25)}
.ba-set:hover,.ba-set:focus-visible{background:#1c2418;color:#c6cfb0}
.ba-set .t{display:flex;justify-content:space-between;gap:6px;align-items:baseline}
.ba-set b{font:700 15px/1.1 var(--f-display);letter-spacing:.03em;text-transform:uppercase;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ba-set span{flex:none;font:700 13px/1 var(--f-display);font-variant-numeric:tabular-nums;opacity:.85}
.ba-set .ba-bar{background:rgba(28,36,24,.18)}
.ba-set .ba-bar i{background:#2e8b57}
.ba-set.done b::after{content:" ✓";color:#2e8b57}
.ba-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:6px}
.ba-cell{all:unset;cursor:pointer;display:flex;justify-content:center;border-radius:6px;padding:1px}
.ba-cell:focus-visible,.ba-cell:hover{outline:2px solid #1c2418;outline-offset:1px}
.ba-pager{display:flex;align-items:center;justify-content:space-between;gap:6px}
.ba-pager span{font:700 13px/1 var(--f-display);letter-spacing:.05em;text-transform:uppercase}
.ba-pager .ph-btn{padding:7px 12px 5px;min-width:30px}
.ba-pager .ph-btn[disabled]{opacity:.3;cursor:default}
.ba-tabs{display:flex;gap:4px;flex:none}
.ba-tabs button{all:unset;cursor:pointer;flex:1;text-align:center;padding:8px 2px 6px;font:700 13px/1 var(--f-display);letter-spacing:.05em;text-transform:uppercase;color:#1c2418;box-shadow:inset 0 0 0 2px #1c2418}
.ba-tabs button.on{background:#1c2418;color:#c6cfb0}
.ba-tabs button:focus-visible{outline:2px solid var(--sign,#ffd21a);outline-offset:1px}
.ba-det{display:flex;flex-direction:column;align-items:center;gap:8px}
.ba-det .big{all:unset;cursor:zoom-in;display:block}
.ba-info{align-self:stretch;display:flex;flex-direction:column;gap:2px;font-size:12.5px;line-height:1.35}
.ba-info h3{margin:0 0 2px;font:700 17px/1.1 var(--f-display);letter-spacing:.02em;text-transform:uppercase}
.ba-info .k{opacity:.7}
.ba-copies{display:flex;flex-wrap:wrap;gap:4px;margin-top:3px}
.ba-copies button{all:unset;cursor:pointer;padding:4px 6px 3px;font:600 11px/1.1 var(--f-body);box-shadow:inset 0 0 0 1px #1c2418}
.ba-copies button.on{background:#1c2418;color:#c6cfb0}
.ba-in{display:flex;gap:6px}
.ba-in input{flex:1;min-width:0;font:inherit;padding:7px 9px;border-radius:0;border:2px solid #1c2418;background:#d8dfc4;color:#1c2418;outline:none}

/* the pack opening view */
.bco{position:fixed;inset:0;z-index:70;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;background:radial-gradient(ellipse at 50% 40%,rgba(28,52,40,.9),rgba(5,8,12,.94) 70%);
  color:#e8eef0;font:500 14px/1.35 var(--f-body,system-ui);touch-action:manipulation;user-select:none;-webkit-user-select:none;pointer-events:auto;animation:bco-in .25s ease-out}
@keyframes bco-in{from{opacity:0}to{opacity:1}}
.bco-stage{position:relative;display:flex;align-items:center;justify-content:center;min-height:calc(var(--W) * 1.4 + 20px);perspective:1200px}
.bco-hint{font:700 13px/1 var(--f-display,system-ui);letter-spacing:.14em;text-transform:uppercase;opacity:.75;min-height:13px;text-align:center}
.bco-row{display:flex;gap:10px;justify-content:center;flex-wrap:wrap;min-height:20px}
.bco-btns{display:flex;gap:10px}
.bco-btns button{all:unset;box-sizing:border-box;min-height:44px;min-width:44px;display:inline-flex;align-items:center;justify-content:center;cursor:pointer;padding:10px 16px 8px;font:700 16px/1 var(--f-display,system-ui);letter-spacing:.06em;text-transform:uppercase;background:#e8eef0;color:#0d1014}
.bco-btns button.alt{background:none;color:#e8eef0;box-shadow:inset 0 0 0 2px #e8eef0}
.bco-btns button:focus-visible,.bco-btns button:hover{outline:2px solid #ffd21a;outline-offset:2px}
.bco-close{all:unset;cursor:pointer;position:absolute;top:12px;right:14px;width:40px;height:40px;display:grid;place-items:center;font:700 22px/1 var(--f-display,system-ui);color:#e8eef0;opacity:.7}
.bco-close:hover{opacity:1}
.bco-pack{position:relative;width:calc(var(--W) * .86);height:calc(var(--W) * 1.3);border-radius:10px;cursor:pointer;
  background:linear-gradient(135deg,#1d5a2b,#4fae4f 35%,#b9f0a0 48%,#3f9a45 60%,#1d5a2b);box-shadow:0 0 0 4px #e9c46a,0 18px 40px rgba(0,0,0,.6);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;
  animation:bco-bob 2.4s ease-in-out infinite;overflow:hidden}
.bco-pack::before,.bco-pack::after{content:"";position:absolute;left:0;right:0;height:9%;background:repeating-linear-gradient(90deg,#e9c46a 0 6px,#c9a24a 6px 12px)}
.bco-pack::before{top:0}
.bco-pack::after{bottom:0}
.bco-pack img{width:58%;filter:drop-shadow(0 4px 6px rgba(0,0,0,.4))}
.bco-pack b{font:700 calc(var(--W) * .1)/1 var(--f-display,system-ui);letter-spacing:.12em;color:#fff;text-shadow:0 2px 3px rgba(0,0,0,.5)}
.bco-pack small{font:700 calc(var(--W) * .055)/1 var(--f-display,system-ui);letter-spacing:.2em;color:#fff6d0;opacity:.9}
.bco-pack:hover{animation:bco-shake .5s ease-in-out infinite}
@keyframes bco-bob{50%{transform:translateY(-6px) rotate(-1deg)}}
@keyframes bco-shake{25%{transform:rotate(-2.5deg)}75%{transform:rotate(2.5deg)}}
.bco-pack.tear{animation:bco-tear .5s ease-in forwards}
@keyframes bco-tear{0%{transform:scale(1)}40%{transform:scale(1.06) rotate(-2deg)}100%{transform:translateY(40%) scale(.9);opacity:0}}
.bco-flip{position:relative;width:calc(var(--W));height:calc(var(--W) * 1.4);transform-style:preserve-3d;transition:transform .55s cubic-bezier(.3,1.4,.5,1);cursor:pointer;animation:bco-deal .35s ease-out}
@keyframes bco-deal{from{transform:translateY(30px) scale(.9);opacity:0}}
.bco-flip.open{transform:rotateY(180deg)}
.bco-flip>.face{position:absolute;inset:0;backface-visibility:hidden;-webkit-backface-visibility:hidden;display:flex}
.bco-flip>.front{transform:rotateY(180deg)}
.bco-flip .bc{font-size:calc(var(--W) / 10)}
.bco-back{width:100%;height:100%;box-sizing:border-box;border-radius:calc(var(--W) * .055);border:calc(var(--W) * .04) solid #e9c46a;
  background:radial-gradient(circle,#c6e8a8 0 18%,transparent 18.5%),radial-gradient(circle,transparent 0 24%,#e9c46a 24.5% 26%,transparent 26.5%),repeating-conic-gradient(from 0deg,#1d5a2b 0 10deg,#245f30 10deg 20deg);
  box-shadow:0 14px 30px rgba(0,0,0,.55);display:grid;place-items:center;font:700 calc(var(--W) * .1)/1 var(--f-display,system-ui);color:#16301b;letter-spacing:.1em}
.bco-back.g2{box-shadow:0 0 22px 4px rgba(77,147,230,.75),0 14px 30px rgba(0,0,0,.55)}
.bco-back.g3{box-shadow:0 0 34px 8px rgba(176,106,230,.85),0 14px 30px rgba(0,0,0,.55);animation:bco-pulse .9s ease-in-out infinite}
.bco-back.g4{box-shadow:0 0 50px 14px rgba(243,196,73,.95),0 14px 30px rgba(0,0,0,.55);animation:bco-pulse .6s ease-in-out infinite}
@keyframes bco-pulse{50%{filter:brightness(1.25)}}
.bco-burst{position:absolute;left:50%;top:50%;width:calc(var(--W) * 2.6);height:calc(var(--W) * 2.6);margin:calc(var(--W) * -1.3) 0 0 calc(var(--W) * -1.3);border-radius:50%;pointer-events:none;
  background:repeating-conic-gradient(from 0deg,var(--bc) 0 6deg,transparent 6deg 18deg);-webkit-mask:radial-gradient(circle,#000 0 20%,transparent 68%);mask:radial-gradient(circle,#000 0 20%,transparent 68%);
  animation:bco-rays 1.6s ease-out forwards;opacity:0}
@keyframes bco-rays{0%{opacity:0;transform:scale(.4) rotate(0)}25%{opacity:.9}100%{opacity:0;transform:scale(1.15) rotate(40deg)}}
.bco-spark{position:absolute;left:50%;top:50%;width:6px;height:6px;border-radius:50%;background:var(--bc);box-shadow:0 0 8px var(--bc);pointer-events:none;animation:bco-spark 1.1s ease-out forwards}
@keyframes bco-spark{from{transform:translate(0,0) scale(1);opacity:1}to{transform:translate(var(--dx),var(--dy)) scale(.3);opacity:0}}
.bco-tag{font:700 15px/1 var(--f-display,system-ui);letter-spacing:.16em;text-transform:uppercase;min-height:15px;text-align:center}
.bco-tag.r2{color:#8fc2ff}.bco-tag.r3{color:#d9a6ff}.bco-tag.r4{color:#ffd768;text-shadow:0 0 10px rgba(255,200,80,.7)}
.bco-row .bc{font-size:calc(var(--w) / 10);cursor:pointer;animation:bco-deal .3s ease-out}
.bco-big .bc{transition:transform .12s ease-out;transform:perspective(900px) rotateX(var(--rx,0deg)) rotateY(var(--ry,0deg))}
`;

/** name size step by length: the title bar holds two lines, longer names shrink first, then end in "…" */
const nameStep = (n: string) => (n.length <= 22 ? "" : n.length <= 34 ? " n1" : n.length <= 48 ? " n2" : " n3");
/** One card as HTML. mini = album grid thumbnail; own = discovered (else a silhouette). */
function cardHtml(i: number, o: { finish?: number; mini?: boolean; own?: boolean; count?: number; isNew?: boolean } = {}): string {
  const own = o.own !== false;
  const f = own ? (o.finish ?? 0) : 0;
  const name = own ? nameOf(i) : "???";
  const anim = FLAGS[i] & 1 ? `<span class="bc-anim" title="animated">▶</span>` : "";
  return (
    `<div class="bc r${RAR[i]} f${f}${o.mini ? " mini" : ""}${own ? "" : " sil"}" data-i="${i}">` +
    `<div class="bc-top"><span class="bc-name${nameStep(name)}">${esc(name)}</span><span class="bc-gem"></span></div>` +
    `<div class="bc-art">${own ? `<img src="${imgOf(i)}" alt="" loading="lazy" decoding="async" draggable="false">` : ""}</div>` + // unfound: a generic silhouette, no image request +
    `<div class="bc-foot"><span>№ ${numOf(i)}${anim}</span><i>${own && f ? `${FINISHES[f].name} · ` : ""}${RNAME[RAR[i]]}</i></div>` +
    `<i class="bc-fx"></i><i class="bc-sig"><b>B. Bufo</b></i>` +
    (o.mini ? `<span class="bc-n">${numOf(i)}</span>${o.count && o.count > 1 ? `<span class="bc-x">×${o.count}</span>` : ""}` : "") +
    (o.isNew ? `<span class="bc-new">NEW</span>` : "") +
    `</div>`
  );
}

/** pointer tilt + holo sheen that follows the pointer (big cards) */
function tilt(el: HTMLElement): void {
  const card = el.querySelector<HTMLElement>(".bc");
  if (!card || TOUCH) return;
  el.addEventListener("pointermove", (e) => {
    const r = card.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width - 0.5,
      y = (e.clientY - r.top) / r.height - 0.5;
    card.classList.add("tilt");
    card.style.setProperty("--ry", `${(x * 16).toFixed(1)}deg`);
    card.style.setProperty("--rx", `${(-y * 16).toFixed(1)}deg`);
    card.style.setProperty("--hx", `${((x + 0.5) * 100).toFixed(0)}%`);
  });
  el.addEventListener("pointerleave", () => {
    card.classList.remove("tilt");
    card.style.removeProperty("--rx");
    card.style.removeProperty("--ry");
  });
}

// ------------------------------------------------------------------ the album

type View =
  | { k: "home" }
  | { k: "coll" } /* (coll) */
  | { k: "set"; s: number; page: number; tab: 0 | 1 | 2 }
  | { k: "card"; i: number; copy: number; from: View };
const PER_PAGE = 16;
const REPORT_GAP_MS = 0; // the card boards are quiet (no toasts): report on every close of the pack view

export function createAlbum(h: AlbumHost): Album {
  if (!document.getElementById("cards-css")) {
    const st = document.createElement("style");
    st.id = "cards-css";
    st.textContent = CSS;
    document.head.append(st);
  }
  let body: HTMLElement | null = null;
  let foot: HTMLElement | null = null;
  let view: View = { k: "home" };
  let homeScroll = 0;
  let overlay: Overlay | null = null;
  let lastReport = 0;
  /** the trade chooser on the home page is open (only when more than one trade is possible) */
  let tradeOpen = false;
  let pendingReport = true;

  const owned = (c: CharCards, i: number) => c.c[ID[i]]?.length ?? 0;
  // (coll) the Collection view (src/cards/collection.ts): every owned card in one windowed grid
  const coll = createCollection(
    { N, ID, SET, RAR, setNames: CAT.sets.map((x) => x[0]), byRarityId: BY_RARITY_ID, RNAME, nameOf, numOf, esc, cardHtml },
    { data: () => h.data(), open: (i, copy) => go({ k: "card", i, copy, from: view }), trade: (t) => trade(t), foot: (t) => setFoot(t) },
  );
  const report = (force = false) => {
    const c = h.data();
    if (!c || !pendingReport) return;
    if (!force && Date.now() - lastReport < REPORT_GAP_MS) return;
    const s = collectionScore(c);
    if (!s.distinct) return;
    pendingReport = false;
    lastReport = Date.now();
    h.report(s.distinct, s.score);
  };

  const setFoot = (t: string) => foot && (foot.textContent = t);

  function draw(): void {
    if (!body || !body.isConnected) return;
    const c = h.data();
    if (!c) {
      body.innerHTML = `<div class="ph-card">No character, no album.</div>`;
      return;
    }
    if (view.k === "home") drawHome(body, c);
    else if (view.k === "coll")
      coll.draw(body, c); // (coll)
    else if (view.k === "set") drawSet(body, c, view);
    else drawCard(body, c, view);
  }

  function drawHome(b: HTMLElement, c: CharCards): void {
    const s = collectionScore(c);
    const luck = c.pity.e >= PITY.e.soft || c.pity.r >= PITY.r.soft || c.pity.l >= PITY.l.soft;
    let html =
      `<div class="ba-sum"><div class="l1"><span>Collected <b>${s.distinct}</b> / ${N}</span><span>Score <b>${s.score}</b></span></div>` +
      `<div class="ba-bar"><i style="width:${((s.distinct / N) * 100).toFixed(2)}%"></i></div></div>` +
      `<button class="ba-pack" data-a="open"${c.packs ? "" : " disabled"}><span class="ba-pk"></span><span><b>${c.packs ? `Open a pack (${c.packs})` : "No packs to open"}</b>` +
      `<small>${c.packs ? "3 cards each. Rarer cards glow first." : "Events, records, new places, hidden packs, the shop, other people’s pockets."}</small></span></button>` +
      (luck ? `<div class="ba-luck">Luck is building: something good is due.</div>` : "") +
      tradeHtml(tradeOptions(c.c, BY_RARITY_ID)) +
      collButtonHtml(s.distinct, N, Object.values(c.c).filter((x) => x.length > 1).length) + // (coll) one tap to the whole collection
      `<div class="ba-in"><input type="text" placeholder="Search your cards" maxlength="30"></div>` +
      `<div class="ph-sec">Sets</div>`;
    CAT.sets.forEach(([name], si) => {
      const tot = BY_SET[si].length;
      const have = BY_SET[si].reduce((a, i) => a + (owned(c, i) ? 1 : 0), 0);
      html += `<button class="ba-set${have === tot ? " done" : ""}" data-s="${si}"><span class="t"><b>${esc(name)}</b><span>${have}/${tot}</span></span><span class="ba-bar"><i style="width:${((have / tot) * 100).toFixed(1)}%"></i></span></button>`;
    });
    b.innerHTML = html;
    b.querySelector<HTMLButtonElement>("[data-a=open]")!.onclick = () => openPack();
    b.querySelectorAll<HTMLButtonElement>("[data-tr]").forEach((el) => (el.onclick = () => trade(Number(el.dataset.tr))));
    const more = b.querySelector<HTMLButtonElement>("[data-a=trades]");
    if (more)
      more.onclick = () => {
        tradeOpen = !tradeOpen;
        homeScroll = b.scrollTop;
        draw();
        body?.querySelector<HTMLButtonElement>(tradeOpen ? "[data-tr]" : "[data-a=trades]")?.focus({ preventScroll: true });
      };
    b.querySelectorAll<HTMLButtonElement>(".ba-set").forEach(
      (el) =>
        (el.onclick = () => {
          homeScroll = b.scrollTop;
          go({ k: "set", s: Number(el.dataset.s), page: 0, tab: 0 });
        }),
    );
    b.querySelector<HTMLButtonElement>("[data-a=coll]")!.onclick = () => {
      // (coll)
      homeScroll = b.scrollTop;
      coll.enter();
      go({ k: "coll" });
    };
    const input = b.querySelector("input")!;
    guard(input, () => {
      // (coll) search = the Collection, filtered by the query
      if (!input.value.trim()) return;
      homeScroll = b.scrollTop;
      coll.enter(input.value.trim());
      go({ k: "coll" });
    });
    b.scrollTop = homeScroll;
    setFoot(TOUCH ? "Tap a set · tap a card" : "↑/↓ Enter · type to search · Esc back");
  }

  /** one quiet line, only when a trade is possible: one tap for the usual single trade, a short choice otherwise */
  function tradeHtml(opts: TradeOption[]): string {
    if (!opts.length) return "";
    const line = (o: TradeOption) =>
      `<button class="ba-trade" data-tr="${o.t}">Trade ${o.def.need} spare ${RNAME[o.def.from].toLowerCase()}s for a new ${RNAME[o.def.to].toLowerCase()}<small>${o.spare} spare</small></button>`;
    if (opts.length === 1) return line(opts[0]);
    return `<div class="ba-trades"><button class="ba-trade" data-a="trades">${tradeOpen ? "Trade spares: pick one" : `Trade spares (${opts.length} ways)`}<small>${tradeOpen ? "▴" : "▾"}</small></button>${tradeOpen ? opts.map(line).join("") : ""}</div>`;
  }

  function grid(c: CharCards, list: number[], page: number, from: View): string {
    const pages = Math.max(1, Math.ceil(list.length / PER_PAGE));
    const p = Math.min(page, pages - 1);
    const cells = list
      .slice(p * PER_PAGE, (p + 1) * PER_PAGE)
      .map((i) => {
        const copies = c.c[ID[i]];
        const best = bestCopy(copies);
        return `<button class="ba-cell" data-i="${i}" title="${best ? esc(nameOf(i)) : "Not found yet"}" style="font-size:5.9px">${cardHtml(i, { mini: true, own: !!best, finish: best?.[1] ?? 0, count: copies?.length })}</button>`;
      })
      .join("");
    void from;
    return (
      (list.length ? `<div class="ba-grid">${cells}</div>` : `<div class="ph-card">Nothing here yet.</div>`) +
      (pages > 1
        ? `<div class="ba-pager"><button class="ph-btn alt" data-pg="-1"${p ? "" : " disabled"}>‹</button><span>Page ${p + 1} / ${pages}</span><button class="ph-btn alt" data-pg="1"${p < pages - 1 ? "" : " disabled"}>›</button></div>`
        : "")
    );
  }
  function wireGrid(b: HTMLElement, from: View): void {
    b.querySelectorAll<HTMLButtonElement>(".ba-cell").forEach(
      (el) =>
        (el.onclick = () => {
          const i = Number(el.dataset.i);
          const copies = h.data()?.c[ID[i]];
          const best = bestCopy(copies);
          go({ k: "card", i, copy: best && copies ? copies.indexOf(best) : -1, from });
        }),
    );
    b.querySelectorAll<HTMLButtonElement>("[data-pg]").forEach((el) => (el.onclick = () => page(Number(el.dataset.pg))));
  }

  function setList(c: CharCards, v: { s: number; tab: 0 | 1 | 2 }): number[] {
    const all = BY_SET[v.s];
    return v.tab === 0 ? all : all.filter((i) => owned(c, i) > 0 === (v.tab === 1));
  }

  function drawSet(b: HTMLElement, c: CharCards, v: Extract<View, { k: "set" }>): void {
    const [name, blurb] = CAT.sets[v.s];
    const all = BY_SET[v.s];
    const have = all.filter((i) => owned(c, i)).length;
    const list = setList(c, v);
    b.innerHTML =
      `<div class="sc-h" style="display:flex;flex-direction:column;gap:2px"><b style="font:700 19px/1.05 var(--f-display);text-transform:uppercase;letter-spacing:.03em">${esc(name)}</b>` +
      `<small style="font-size:11.5px;opacity:.8">${esc(blurb)} ${have}/${all.length} found.</small></div>` +
      `<div class="ba-tabs">${["All", "Found", "Missing"].map((t, k) => `<button data-t="${k}"${k === v.tab ? ' class="on"' : ""}>${t}</button>`).join("")}</div>` +
      grid(c, list, v.page, v);
    b.querySelectorAll<HTMLButtonElement>(".ba-tabs button").forEach(
      (el) =>
        (el.onclick = () => {
          v.tab = Number(el.dataset.t) as 0 | 1 | 2;
          v.page = 0;
          draw();
        }),
    );
    wireGrid(b, v);
    b.scrollTop = 0;
    setFoot(TOUCH ? "Tap a card · ‹ › pages" : "←/→ page · ↑/↓ Enter · Esc back");
  }

  // (coll) the paged search results are gone: the front page's search box opens the Collection with the query

  function drawCard(b: HTMLElement, c: CharCards, v: Extract<View, { k: "card" }>): void {
    const i = v.i;
    const copies = c.c[ID[i]] ?? [];
    const cp = copies[v.copy] ?? null;
    const own = !!cp;
    const f = cp?.[1] ?? 0;
    const pool = BY_RARITY[RAR[i]].length;
    const cardP = RATE[RAR[i]] / pool;
    const info = own
      ? `<h3>${esc(nameOf(i))}</h3>` +
        `<div><span class="k">Rarity</span> ${RNAME[RAR[i]]} · <span class="k">Set</span> ${esc(CAT.sets[SET[i]][0])}</div>` +
        `<div><span class="k">Card</span> № ${numOf(i)} / ${N}${FLAGS[i] & 1 ? " · animated" : ""}</div>` +
        `<div><span class="k">This copy</span> serial ${String(cp[0]).padStart(5, "0")} · day ${cp[2]}</div>` +
        `<div><span class="k">Finish</span> ${FINISHES[f].name}${f ? ` · ${oneIn(FINISHES[f].p)} pulls` : ` · special finishes ${oneIn(1 - FINISHES[0].p)}`}</div>` +
        `<div><span class="k">This card</span> about ${oneIn(cardP)} pulls</div>` +
        (copies.length > 1
          ? `<div class="ba-copies">${copies.map((x, k) => `<button data-c="${k}"${k === v.copy ? ' class="on"' : ""}>#${String(x[0]).padStart(5, "0")} ${FINISHES[x[1]].name}</button>`).join("")}</div>`
          : "")
      : `<h3>Not found yet</h3><div><span class="k">Rarity</span> ${RNAME[RAR[i]]} · <span class="k">Set</span> ${esc(CAT.sets[SET[i]][0])}</div>` +
        `<div><span class="k">Card</span> № ${numOf(i)} / ${N} · about ${oneIn(cardP)} pulls</div>`;
    b.innerHTML = `<div class="ba-det"><button class="big" style="font-size:20px" title="${own ? "Look closer" : ""}">${cardHtml(i, { finish: f, own })}</button><div class="ba-info">${info}</div></div>`;
    if (v.from.k === "coll") collNav(b, v); // (coll) ‹ › through the collection's current list
    const big = b.querySelector<HTMLButtonElement>(".big")!;
    tilt(big);
    if (own) big.onclick = () => showLarge(i, f);
    b.querySelectorAll<HTMLButtonElement>(".ba-copies button").forEach(
      (el) =>
        (el.onclick = () => {
          v.copy = Number(el.dataset.c);
          draw();
        }),
    );
    b.scrollTop = 0;
    setFoot(TOUCH ? "Tap the card to look closer" : own ? "Enter look closer · Esc back" : "Esc back");
    if (own) big.focus({ preventScroll: true });
  }

  /** (coll) a card opened from the Collection: ‹ n / total › above it, stepping through the same filtered list */
  function collNav(b: HTMLElement, v: Extract<View, { k: "card" }>): void {
    const pos = coll.pos(v.i);
    if (!pos) return;
    const nav = document.createElement("div");
    nav.className = "bk-nav";
    const [at, of] = pos.replace(/,/g, "").split(" / ").map(Number);
    nav.innerHTML = `<button class="ph-btn alt" data-d="-1" title="Previous (←)"${at > 1 ? "" : " disabled"}>‹</button><span>${pos}</span><button class="ph-btn alt" data-d="1" title="Next (→)"${at < of ? "" : " disabled"}>›</button>`;
    b.querySelector(".ba-det")?.prepend(nav);
    nav.querySelectorAll<HTMLButtonElement>("[data-d]").forEach((el) => (el.onclick = () => collStep(Number(el.dataset.d))));
  }
  function collStep(d: number): void {
    const c = h.data();
    if (!c || view.k !== "card" || view.from.k !== "coll") return;
    const n = coll.step(view.i, d);
    if (n === null) return;
    go({ k: "card", i: n, copy: coll.copyFor(c, n), from: view.from });
  }

  function go(v: View): void {
    view = v;
    draw();
  }
  function page(d: number): void {
    if (view.k !== "set") return;
    const c = h.data();
    if (!c) return;
    const list = setList(c, view);
    const pages = Math.max(1, Math.ceil(list.length / PER_PAGE));
    const p = Math.max(0, Math.min(pages - 1, view.page + d));
    if (p === view.page) return;
    view.page = p;
    draw();
    body?.querySelector<HTMLButtonElement>(".ba-cell")?.focus({ preventScroll: true });
  }

  function guard(input: HTMLInputElement, onEnter: () => void): void {
    input.addEventListener("keydown", (e) => {
      if (e.isComposing) return;
      if (e.key === "Escape") return void input.blur();
      if (e.key === "ArrowDown" || e.key === "ArrowUp") return;
      e.stopPropagation(); // typing must not reach the game (O closes the phone)
      if (e.key === "Enter") {
        e.preventDefault();
        onEnter();
      }
    });
  }

  // ------------------------------------------------------------------ opening a pack

  function openPack(): void {
    const c = h.data();
    if (!c || c.packs <= 0 || overlay) return;
    // pull first and save at once: a reload mid-reveal must not re-roll the pack
    const pulls = rollPack(rng, c.pity, BY_RARITY, (i) => owned(c, i));
    const day = h.gameDay();
    const fresh = pulls.map((p) => !owned(c, p.card));
    for (const p of pulls) (c.c[ID[p.card]] ??= []).push([++c.pulls, p.finish, day]);
    c.packs--;
    h.touch();
    h.save();
    pendingReport = true;
    draw(); // the album behind the view shows the new counts at once
    overlay = new Overlay(
      pulls,
      fresh,
      pulls.map((p) => owned(c, p.card)),
      {
        again: () => (h.data()?.packs ?? 0) > 0,
        onAgain: () => {
          closeOverlay(false);
          openPack();
        },
        onClose: () => closeOverlay(true),
      },
    );
  }
  /** a trade-up: done and saved before the reveal (a reload can't re-roll or repeat it), then one face-down card */
  function trade(t: number): void {
    const c = h.data();
    if (!c || overlay) return;
    const r = doTrade(rng, c, t, BY_RARITY_ID, h.gameDay());
    tradeOpen = false;
    if (!r) return draw();
    h.touch();
    h.save();
    pendingReport = true;
    draw();
    const i = INDEX.get(r.id)!;
    overlay = new Overlay(
      [{ card: i, rarity: r.rarity, finish: r.finish }],
      [true],
      [1],
      { again: () => false, onAgain: () => {}, onClose: () => closeOverlay(true) },
      false,
      true,
    );
  }
  function showLarge(i: number, f: number): void {
    if (overlay) return;
    overlay = new Overlay(
      [{ card: i, rarity: RAR[i] as Pull["rarity"], finish: f }],
      [false],
      [0],
      { again: () => false, onAgain: () => {}, onClose: () => closeOverlay(false) },
      true,
    );
  }
  function closeOverlay(redraw: boolean): void {
    overlay?.destroy();
    overlay = null;
    report();
    if (redraw && view.k === "home") draw();
    else if (redraw) draw();
    body?.querySelector<HTMLButtonElement>(".ba-pack:not([disabled]), .big")?.focus({ preventScroll: true });
  }

  return {
    render: (b, f) => {
      body = b;
      foot = f;
      view = { k: "home" };
      homeScroll = 0;
      tradeOpen = false;
      draw();
      report();
    },
    back: () => {
      if (overlay) return (closeOverlay(true), true);
      if (!body?.isConnected || view.k === "home") return false;
      view = view.k === "card" ? view.from : { k: "home" };
      draw();
      return true;
    },
    key: (code) => {
      if (!body?.isConnected) return false;
      if (view.k === "coll") return coll.key(code); // (coll) arrows move through the grid
      if (view.k === "card" && view.from.k === "coll" && (code === "ArrowRight" || code === "ArrowLeft"))
        return (collStep(code === "ArrowRight" ? 1 : -1), true); // (coll)
      if (code === "ArrowRight" || code === "ArrowLeft") {
        if (view.k === "set") page(code === "ArrowRight" ? 1 : -1);
        return true;
      }
      return false;
    },
    overlayKey: (code, e) => {
      if (!overlay) return false;
      if (code === "Space" || code === "Enter" || code === "ArrowRight" || code === "NumpadEnter") {
        e.preventDefault();
        if (!e.repeat) overlay.advance(); // (packrip) holding Space tears once, it doesn't race through the cards
      } else if (code === "Escape" || code === "KeyO") {
        e.preventDefault();
        overlay.escape();
      }
      return true; // the view eats every other key while it is up
    },
    get overlayOpen() {
      return !!overlay;
    },
    openPack: () => {
      // (fix3)
      if (overlay || (h.data()?.packs ?? 0) <= 0) return false;
      openPack();
      return !!overlay;
    },
  };
}

// ------------------------------------------------------------------ the pack opening view

interface OverlayHooks {
  again: () => boolean;
  onAgain: () => void;
  onClose: () => void;
}

const RCOL = ["#cfd6db", "#7fd36d", "#7ab8ff", "#c98bff", "#ffd768"];

/**
 * (packrip) The opening view. Pack: a sealed foil pack you tear open (./rip.ts), the cards come out as a face-down
 * stack and turn one at a time, rarest last. Trade-up: the one new card, face down. single: one card shown large.
 * Everything shown here is already in the album and saved (openPack / trade grant first), so closing at any
 * point loses nothing and never grants twice.
 */
class Overlay {
  private el: HTMLDivElement;
  private stage: HTMLDivElement;
  private row: HTMLDivElement;
  private hint: HTMLDivElement;
  private tag: HTMLDivElement;
  private btns: HTMLDivElement;
  /** pull indices in the order they are turned: commonest first, rarest last */
  private order: number[] = [];
  /** face-down cards by turn position */
  private cards: HTMLElement[] = [];
  private stackEl: HTMLDivElement | null = null;
  private rip: PackRip | null = null;
  private phase: "sealed" | "rising" | "stack" | "done" = "stack";
  /** turn position of the card on top of the stack */
  private d = 0;
  private open = false;
  private done = false;
  private doneAt = 0;
  private rm = reducedMotion();
  private timers: number[] = [];

  constructor(
    private pulls: Pull[],
    private fresh: boolean[],
    private counts: number[],
    private hk: OverlayHooks,
    private single = false,
    trade = false,
  ) {
    this.el = document.createElement("div");
    this.el.className = `bco${this.rm ? " rm" : ""}`;
    const vw = window.innerWidth,
      vh = window.innerHeight;
    const pack = !single && !trade;
    // (packrip) a short landscape screen (phone on its side): the pack / stack on the left, the turned cards beside it,
    // both sized from the height so nothing runs off the bottom
    const wide = !single && vh < 520 && vw > vh * 1.3;
    const W = wide
      ? Math.round(Math.max(90, Math.min(250, (vh - 130) / (pack ? 1.62 : 1.4))))
      : Math.round(Math.max(150, Math.min(single ? 340 : 250, vw * 0.62, (vh - (single ? 120 : 260)) / (pack ? 1.62 : 1.4))));
    const w = wide
      ? Math.round(Math.max(60, Math.min(130, (vh - 150) / 1.4 / 1.15, (vw - W * 1.1 - 100) / 3 - 10)))
      : Math.round(Math.max(84, Math.min(170, (vw - 60) / 3 - 10, (vh - 200) / 1.4)));
    if (wide) this.el.classList.add("bco-wide");
    this.el.style.setProperty("--W", `${W}px`);
    this.el.style.setProperty("--w", `${w}px`);
    this.el.innerHTML = `<button class="bco-close" title="Close (Esc)">✕</button><div class="bco-tag"></div><div class="bco-stage"></div><div class="bco-hint"></div><div class="bco-row"></div><div class="bco-btns"></div>`;
    this.stage = this.el.querySelector(".bco-stage")!;
    this.row = this.el.querySelector(".bco-row")!;
    this.hint = this.el.querySelector(".bco-hint")!;
    this.tag = this.el.querySelector(".bco-tag")!;
    this.btns = this.el.querySelector(".bco-btns")!;
    for (const ev of ["mousedown", "pointerdown", "touchstart", "wheel"]) this.el.addEventListener(ev, (e) => e.stopPropagation(), { passive: true });
    this.el.addEventListener("click", (e) => {
      const t = e.target as HTMLElement;
      if (t.closest(".bco-close")) return this.hk.onClose();
      if (!this.el.contains(t) || t.closest(".bco-btns") || t.closest(".bco-row .bc")) return; // (a button that re-rendered itself away)
      if (this.phase === "sealed") {
        if (!t.closest(".bco-pk")) this.rip?.tap(); // on the pack the rip has its own pointer handling
        return;
      }
      this.advance(false);
    });
    document.body.append(this.el);
    if (single) {
      this.stage.classList.add("bco-big");
      this.stage.innerHTML = `<div style="font-size:${W / 10}px">${cardHtml(pulls[0].card, { finish: pulls[0].finish })}</div>`;
      tilt(this.stage);
      this.hint.textContent = TOUCH ? "Tap to close" : "Esc / click to close";
      this.done = true;
      this.phase = "done";
      return;
    }
    // the card faces start loading now, while the pack is still sealed
    for (const p of pulls) new Image().src = imgOf(p.card);
    this.order = pulls.map((_, i) => i).sort((a, b) => pulls[a].rarity - pulls[b].rarity || (pulls[a].finish ? 1 : 0) - (pulls[b].finish ? 1 : 0) || a - b);
    this.stackEl = document.createElement("div");
    this.stackEl.className = "bco-stack";
    this.stackEl.innerHTML = this.order
      .map((pi, j) => {
        const p = pulls[pi];
        return (
          `<div class="bco-flip" style="--o:${j};--z:${this.order.length - j}"><div class="face back"><div class="bco-back">BUFO</div></div>` +
          `<div class="face front">${cardHtml(p.card, { finish: p.finish, isNew: fresh[pi] })}</div></div>`
        );
      })
      .join("");
    this.cards = [...this.stackEl.children] as HTMLElement[];
    if (trade) {
      // a trade-up: no pack to tear, the one new card waits face down
      this.stage.append(this.stackEl);
      this.tag.textContent = "Trade-up";
      this.top(0);
      return;
    }
    this.phase = "sealed";
    this.rip = new PackRip(this.stage, this.stackEl, imgOf(INDEX.get("all-the-bufo") ?? 0), pulls.length, this.rm, {
      hint: (s) => (this.hint.textContent = s),
      torn: () => {
        this.phase = "rising";
        this.hint.textContent = "";
      },
      opened: () => {
        this.phase = "stack";
        this.top(0);
      },
    });
  }

  /** Space / Enter / → (and a click on the backdrop once the pack is open) */
  advance(key = true): void {
    if (this.single) return this.hk.onClose();
    // keys are taken by the view: Space / Enter press a focused button (Done, Open another, Reveal all)
    const b = document.activeElement;
    if (key && b instanceof HTMLButtonElement && this.btns.contains(b)) {
      if (performance.now() - this.doneAt > 700) b.click(); // not the extra press of someone mashing through the cards
      return;
    }
    if (this.done) return;
    if (this.phase === "sealed") return this.rip?.key();
    if (this.phase !== "stack") return;
    if (!this.open) return this.flip();
    const card = this.cards[this.d];
    card.classList.add("gone");
    this.later(() => card.remove(), 260);
    this.toRow(this.d);
    sfx("cardSlide", 0.5);
    if (this.d + 1 < this.cards.length) this.top(this.d + 1);
    else this.finish();
  }

  escape(): void {
    if (this.single || this.done) return this.hk.onClose();
    // skip the show: everything is already in the album
    this.clearTimers();
    for (let j = 0; j < this.cards.length; j++) if (!this.cards[j].dataset.row) this.toRow(j);
    this.finish();
  }

  /** card j is on top now: the rest shuffle up, a rare one glows a little before it turns */
  private top(j: number): void {
    this.d = j;
    this.open = false;
    for (let i = j; i < this.cards.length; i++) this.cards[i].style.setProperty("--o", String(i - j));
    const p = this.pulls[this.order[j]];
    if (p.rarity >= 2) this.cards[j].querySelector(".bco-back")?.classList.add(`g${p.rarity}`);
    this.tag.textContent = this.tag.textContent === "Trade-up" ? "Trade-up" : "";
    this.tag.className = "bco-tag";
    const n = this.cards.length;
    this.hint.textContent = `${n > 1 ? `${j + 1} / ${n} · ` : ""}${TOUCH ? "tap to turn" : "Space / click to turn"}`;
    const left = n - j;
    this.btns.innerHTML = left >= 2 ? `<button data-a="all" class="alt">Reveal all</button>` : "";
    this.btns.querySelector<HTMLButtonElement>("[data-a=all]")?.addEventListener("click", () => this.revealAll());
  }

  private flip(): void {
    const pi = this.order[this.d];
    const p = this.pulls[pi];
    this.open = true;
    const card = this.cards[this.d];
    card.classList.add("open");
    sfx("cardFlip", 0.9);
    const r = p.rarity;
    if (r >= 2 && !this.rm) this.burst(r);
    const fin = p.finish ? ` · ${FINISHES[p.finish].name}` : "";
    this.tag.textContent = `${RNAME[r]}${fin}${this.fresh[pi] ? " · new" : this.counts[pi] > 1 ? ` · ×${this.counts[pi]}` : ""}`;
    this.tag.className = `bco-tag r${r}`;
    if (r >= 4) audio.play("cheer", null, { bus: "ui", gain: 0.25, delay: 0.1 });
    if (r >= 3) audio.play("jingle", null, { bus: "ui", gain: 0.3, delay: 0.08 });
    else if (r >= 1) audio.play("ding", null, { bus: "ui", gain: 0.2 + r * 0.07, pitch: 1 + r * 0.12, delay: 0.08 });
    if (p.finish) audio.play("ding", null, { bus: "ui", gain: 0.2, pitch: 1.6, delay: 0.22 });
    const n = this.cards.length;
    this.hint.textContent =
      n > 1
        ? `${this.d + 1} / ${n} · ${TOUCH ? "tap" : "Space"} for ${this.d + 1 < n ? "the next card" : "all of them"}`
        : `${TOUCH ? "Tap" : "Space"} to finish`;
  }

  /** for people with a pile of packs: every card still in the stack goes face up to the row at once */
  private revealAll(): void {
    if (this.phase !== "stack" || this.done) return;
    let best = 0;
    let s = 0;
    for (let j = this.d; j < this.cards.length; j++) {
      if (this.cards[j].dataset.row) continue;
      const c = this.toRow(j);
      if (!this.rm) c.style.animationDelay = `${s * 0.12}s`;
      if (s < 4) sfx("cardFlip", 0.6, s * 0.12);
      best = Math.max(best, this.pulls[this.order[j]].rarity);
      s++;
    }
    if (best >= 3) audio.play("jingle", null, { bus: "ui", gain: 0.28, delay: s * 0.12 });
    else if (best >= 2) audio.play("ding", null, { bus: "ui", gain: 0.3, pitch: 1.24, delay: s * 0.12 });
    this.finish();
  }

  private burst(r: number): void {
    const col = RCOL[r];
    const b = document.createElement("div");
    b.className = "bco-burst";
    b.style.setProperty("--bc", col);
    b.style.animationDuration = r >= 4 ? "1.9s" : r >= 3 ? "1.5s" : "1.1s";
    b.style.zIndex = "-1";
    if (r === 2) b.style.opacity = "0";
    this.stage.prepend(b);
    b.addEventListener("animationend", () => b.remove());
    const n = r >= 4 ? 14 : r >= 3 ? 9 : 5;
    for (let j = 0; j < n; j++) {
      const s = document.createElement("i");
      s.className = "bco-spark";
      const a = (j / n) * Math.PI * 2 + Math.random() * 0.4;
      const d = 80 + Math.random() * (r >= 4 ? 120 : 80);
      s.style.setProperty("--bc", col);
      s.style.setProperty("--dx", `${Math.cos(a) * d}px`);
      s.style.setProperty("--dy", `${Math.sin(a) * d}px`);
      s.style.animationDelay = `${0.1 + Math.random() * 0.15}s`;
      s.addEventListener("animationend", () => s.remove());
      this.stage.append(s);
    }
  }

  /** card at turn position j into the row (face up, clickable for a closer look) */
  private toRow(j: number): HTMLElement {
    this.cards[j].dataset.row = "1";
    const p = this.pulls[this.order[j]];
    const wrap = document.createElement("div");
    wrap.innerHTML = cardHtml(p.card, { finish: p.finish, isNew: this.fresh[this.order[j]] });
    const card = wrap.firstElementChild as HTMLElement;
    card.onclick = () => {
      if (!this.done) return; // mid-show the stage holds the stack
      this.el.classList.remove("fin"); // (packrip) wide layout: the closer look sits beside the row
      // look closer at one of them
      this.stage.innerHTML = `<div class="bco-big" style="font-size:calc(var(--W) / 10)">${cardHtml(p.card, { finish: p.finish })}</div>`;
      tilt(this.stage.firstElementChild as HTMLElement);
    };
    this.row.append(card);
    return card;
  }

  private finish(): void {
    this.done = true;
    this.doneAt = performance.now();
    this.phase = "done";
    this.rip?.destroy();
    this.rip = null;
    this.d = this.cards.length;
    this.stage.innerHTML = "";
    this.stage.classList.remove("bco-packmode");
    this.el.classList.add("fin"); // (packrip) the wide layout drops the empty stage column
    this.stage.style.minHeight = "0";
    this.tag.textContent = "In your album";
    this.tag.className = "bco-tag";
    this.hint.textContent = TOUCH ? "Tap a card to look closer" : "Click a card to look closer · Esc close";
    const again = this.hk.again();
    this.btns.innerHTML = `${again ? `<button data-a="again">Open another</button>` : ""}<button data-a="done" class="${again ? "alt" : ""}">Done</button>`;
    this.btns.querySelector<HTMLButtonElement>("[data-a=again]")?.addEventListener("click", () => this.hk.onAgain());
    this.btns.querySelector<HTMLButtonElement>("[data-a=done]")!.addEventListener("click", () => this.hk.onClose());
    this.btns.querySelector<HTMLButtonElement>("button")?.focus({ preventScroll: true });
    // the cards in the row are the main view now: a bit larger
    this.row.querySelectorAll<HTMLElement>(".bc").forEach((c) => (c.style.fontSize = `calc(var(--w) / 10 * 1.15)`));
  }

  private later(fn: () => void, ms: number): void {
    this.timers.push(window.setTimeout(fn, ms));
  }
  private clearTimers(): void {
    for (const t of this.timers) clearTimeout(t);
    this.timers = [];
  }

  destroy(): void {
    this.clearTimers();
    this.rip?.destroy();
    this.rip = null;
    this.el.remove();
  }
}
