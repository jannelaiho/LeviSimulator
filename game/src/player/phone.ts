import { escapeHtml as esc } from "../ui/escapeHtml.ts";
import { sceneTaken } from "../cutscene/holdSkip";
import { keyText, withKeyLayout } from "../ui/keyLayout";
import { fmtTemp } from "../weather/events";
import { wx } from "../weather/state";
import { wxPhoneLine } from "../weather/runtime";
import { stripEmojiLive } from "../ui/theme";
import type { Command, SimInput, SimState } from "../sim";
import { clockString, day } from "../sim";
import { driveOf, taxiFee } from "../sim/vehicle";
import { towFee, towTarget } from "../sim/carCrash";
import type { World } from "../types";
import type { Controls } from "./controls";
import type { CameraRig } from "./cameraRig";
import type { Net } from "../net";
import type { EventSystem } from "../events";
import type { InteriorSystem } from "../interiors";
import type { Wheels } from "./wheels";
import { EMOTES } from "./emotes";
import { feedJpeg, FrostaFeed } from "./frostafeed";
import { ICON_CSS, ICONS, iconHtml } from "./phoneIcons";
import { downloadPhoto, keepPhoto } from "./photoFile";
import { phoneTaxiVenues } from "./phoneTaxi";
import { turnWithBody } from "./selfieTurn";
import { namedKeys } from "../ui/wheelKeys";
import { IOS, TOUCH } from "../ui/device";
import { onTouch } from "../ui/touchTexts";
import { drawFiltered } from "../canvasFilter";
import { turnPage } from "./pageTurn";
import { setShown } from "../ui/shown";

export interface PhoneOptions {
  hudRoot: HTMLElement;
  controls: Controls;
  rig: CameraRig;
  world: World;
  net: Net;
  events: EventSystem;
  interiors: InteriorSystem;
  wheels: () => Wheels;
  commands: Command[];
  getState: () => SimState;
  toggleMap: (on: boolean) => void;
  toast: (text: string, kind?: "info" | "good" | "bad") => void;
}

type App = "home" | "taxi" | "friends" | "selfie" | "extra" | "feed" | "ski" | "scores" | "tours" | "achv" | "guide" | "cabins" | "quests";

const KEEP_IOS = "Tap the small postcard to keep it";
/** Long enough for a browser to have saved the photo. */
const DOWNLOAD_MS = 60_000;

const CSS = `
.ph{position:absolute;right:24px;top:50%;transform:translateY(-50%);width:300px;height:560px;max-height:92vh;display:none;flex-direction:column;box-sizing:border-box;
  border-radius:28px;padding:10px 10px 18px;--pr:12px;--pline:rgba(35,42,51,.09);background:#0c0e11;border:1px solid rgba(255,255,255,.12);box-shadow:0 14px 40px rgba(0,0,0,.4);
  font:500 13px/1.35 var(--f-body);color:#232a33;pointer-events:auto;z-index:30}
.ph.show{display:flex}
/* bigger phone off touch phones: Phone.fit() sets zoom, width and height inline; .short = a squatter phone on low windows (home grid in 4 columns) */
.ph.short .ph-home.many{grid-template-columns:repeat(4,minmax(0,1fr))}
.ph.short .ph-home.many .ph-app b{white-space:normal}
.ph-top{display:flex;justify-content:space-between;align-items:center;padding:2px 8px 8px;font:600 13px/1 var(--f-display);color:var(--muted)}
.ph-top .brand{color:var(--paper)}
.ph-scr{position:relative;flex:1;min-height:0;background:#eef1f4;border-radius:18px;overflow:hidden;display:flex;flex-direction:column}
.ph-was{position:absolute;inset:0;display:flex;flex-direction:column}
.ph-head{display:flex;align-items:center;gap:8px;padding:12px 12px 9px;background:#fff;color:#232a33;border-bottom:1px solid var(--pline);font:600 17px/1 var(--f-display);letter-spacing:-.005em}
.ph-head button{all:unset;cursor:pointer;padding:5px 10px;border-radius:999px;background:rgba(35,42,51,.08);color:#232a33;font:500 13px/1 var(--f-display)}
.ph-head button:focus-visible{outline:2px solid var(--sign)}
.ph-body{flex:1;min-height:0;overflow:auto;padding:10px;display:flex;flex-direction:column;gap:8px}
.ph-body>*{flex-shrink:0}
.ph-foot{padding:6px 12px 8px;font:600 11px/1.3 var(--f-display);color:#646d79;text-align:center}
.ph-home{display:grid;grid-template-columns:1fr 1fr;gap:10px;padding:16px 12px}
.ph-home.many{grid-template-columns:repeat(3,minmax(0,1fr));gap:2px 4px;padding:8px 6px} /* more than 6 apps: three columns, smaller tiles (achv) tighter: four rows + the footer fit the 560 px phone */
.ph-home.many .ph-app{padding:6px 2px;gap:4px}
html:not(.touch) .ph-home.many .ph-k{left:0}
html.touch .ph-k{display:none} /* a finger needs no key number: it only crowded the names */
html.touch .ph-home~.ph-foot{display:none} /* the key hints mean nothing to a finger; the grid gets the room */
.ph-home.many .ph-app i{width:48px;height:48px;font-size:31px}
.ph-home.many .ph-app b{font-size:13px}
.ph-home.many .ph-app small{font-size:10px}
/* must stay below the 48 px rules above: later wins, and the 269 px landscape phone needs the smaller icons */
@media (max-height:640px){.ph-home.many{padding:6px}.ph-home.many .ph-app{padding:4px 1px;gap:3px}.ph-home.many .ph-app small{display:none}.ph-home.many .ph-app b{font-size:12px;white-space:nowrap}.ph-home.many .ph-app i{width:36px;height:36px;font-size:24px;padding-top:4px}}
.ph-app{all:unset;cursor:pointer;display:flex;flex-direction:column;align-items:center;gap:5px;padding:10px 4px;text-align:center}
.ph-app:hover,.ph-app:focus-visible{background:rgba(255,255,255,.85);border-radius:16px;box-shadow:0 1px 3px rgba(35,42,51,.12)}
.ph-app i{font-style:normal;width:56px;height:56px;display:grid;place-items:center;color:#fff;font:600 36px/1 var(--f-display);padding-top:5px;box-sizing:border-box}
.ph-app i::after{content:attr(data-l)}
/* SVG icon tiles (src/player/phoneIcons.ts): no letter, no padding; small in the app header */
.ph-app i.pi{padding:0}.ph-app i.pi::after{content:none}
.ph-head .pi{width:24px;height:24px;margin:-2px 0 -1px}
.ph .ph-home .ph-app>.cn-badge{right:auto;top:1px;left:calc(50% + 19px)}
.ph .ph-home.many .ph-app>.cn-badge{top:-3px;left:calc(50% + 15px)}
@media (max-height:640px){.ph .ph-home.many .ph-app>.cn-badge{top:-5px;left:calc(50% + 9px)}}
.ph-app b{font:600 16px/1.1 var(--f-display);white-space:nowrap}
/* beside the icon, clear of the unread and count badges that sit on its top corners */
.ph-k{position:absolute;top:26px;left:6px;min-width:14px;padding:2px 3px;border-radius:4px;background:rgba(35,42,51,.1);color:#4a5360;font:600 10px/1 var(--f-display);text-align:center;box-sizing:border-box}
.ph .ph-home .ph-app{position:relative}
.ph-app small{font:500 10.5px/1.25 var(--f-body);opacity:.75;text-wrap:balance}
.ph-card{padding:9px 11px;border-radius:var(--pr);background:#fff;border:1px solid var(--pline);line-height:1.35}
.ph-card.hi{background:linear-gradient(160deg,#313b47,#1f252d);border-radius:12px;box-shadow:0 1px 2px rgba(35,42,51,.18);color:#f2f4f6;border-color:transparent}
.ph-row{all:unset;box-sizing:border-box;width:100%;cursor:pointer;display:flex;align-items:center;gap:8px;padding:8px 8px;border-radius:10px;border-bottom:1px solid var(--pline)}
.ph-row:hover,.ph-row:focus-visible{background:rgba(35,42,51,.07)}
.ph-row[disabled]{opacity:.62;cursor:default}
.ph-row>span:first-child:empty{display:none}
.ph-row .n{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ph-row small{font-size:11px}
.ph-row .m{opacity:.75;font-size:11.5px;white-space:nowrap}
.ph-row .ar{display:inline-block;width:16px;text-align:center;font-weight:800}
.ph-sec{font:600 12px/1 var(--f-display);color:#5d6672;margin:8px 2px 0}
.ph-in{display:flex;gap:6px}
.ph-in input{flex:1;min-width:0;font:inherit;padding:8px 11px;border-radius:10px;border:1px solid rgba(35,42,51,.2);background:#fff;color:#232a33;outline:none}
.ph-in input::placeholder{color:#6b7480}
.ph-btn{all:unset;cursor:pointer;padding:10px 14px;border-radius:10px;background:#232a33;color:#f2f4f6;font:500 14px/1 var(--f-display);text-align:center}
.ph-btn:focus-visible,.ph-btn:hover{background:#3a434f}
.ph-btn.alt{background:none;color:#232a33;box-shadow:inset 0 0 0 1px rgba(35,42,51,.25);background:#fff}
.ph-log{display:flex;flex-direction:column;gap:3px;font-size:12px}
.ph-log div{padding:5px 10px;border-radius:10px;background:#fff;border:1px solid var(--pline);word-wrap:break-word}
.ph-log div.sys{background:none;opacity:.65;font-style:italic;padding:1px 4px}
.ph-sf{position:absolute;inset:0;display:none;pointer-events:none;z-index:29}
.ph-sf.show{display:block}
.ph-sf .vf{position:absolute;inset:18px 18px 92px;pointer-events:none;
  --c:rgba(255,255,255,.92);
  background:
    linear-gradient(var(--c),var(--c)) 0 0/28px 2px,linear-gradient(var(--c),var(--c)) 0 0/2px 28px,
    linear-gradient(var(--c),var(--c)) 100% 0/28px 2px,linear-gradient(var(--c),var(--c)) 100% 0/2px 28px,
    linear-gradient(var(--c),var(--c)) 0 100%/28px 2px,linear-gradient(var(--c),var(--c)) 0 100%/2px 28px,
    linear-gradient(var(--c),var(--c)) 100% 100%/28px 2px,linear-gradient(var(--c),var(--c)) 100% 100%/2px 28px;
  background-repeat:no-repeat}
.ph-sf .vf::after{content:"";position:absolute;inset:0;opacity:.28;
  background:linear-gradient(#fff,#fff) 33.3% 0/1px 100% no-repeat,linear-gradient(#fff,#fff) 66.6% 0/1px 100% no-repeat,linear-gradient(#fff,#fff) 0 33.3%/100% 1px no-repeat,linear-gradient(#fff,#fff) 0 66.6%/100% 1px no-repeat}
.ph-sf[data-lens=front] .vf::before{content:"";position:absolute;left:50%;top:50%;width:14px;height:14px;margin:-7px;border-radius:50%;border:2px solid rgba(255,255,255,.5)}
html.touch .ph-sf .hint{display:none}
html.touch .ph-sf .bar .emo:nth-of-type(n+6){display:none} /* four emotes fit a phone's bar; the keys reach all eight */
html.touch .ph-sf[data-lens=back] .bar .emo:nth-of-type(n+5){display:none} /* the zoom button takes the fourth place */
@media (max-width:760px){html.touch .ph-sf .bar .emo:nth-of-type(n+4){display:none}}
@media (max-width:640px){html.touch .ph-sf .bar .emo:nth-of-type(n+3){display:none}}
html.touch:has(.ph-sf.show:not(.sheetonly)) .tc .x3{display:none!important} /* kick / guard / pedals must not fire (or flip the lens) behind the frame */
html:has(.ph-sf.show) :is(.hud-prompt,.hud-equip,.hud-tl,.hud-bl,.drv-heat,.tc-tags){visibility:hidden} /* a clear frame to walk and shoot in */
.ph-sf .bar button.lens{padding:0 10px}
.ph-sf .bar button.zm{min-width:34px;font-variant-numeric:tabular-nums}
.ph-sf[data-lens=front] .bar button.zm{display:none}
.ph-sf.sheetonly>:not(.fg-sheet){display:none}
.ph-sf .rec{position:absolute;left:50%;transform:translateX(-50%);top:28px;padding:5px 10px 3px;background:#c0202c;font:600 15px/1 var(--f-display);color:#fff}
.ph-sf .bar{position:absolute;left:50%;bottom:16px;transform:translateX(-50%);display:flex;gap:4px;align-items:center;padding:8px 10px;background:var(--plate-solid);pointer-events:auto;font:600 12px var(--f-body);color:var(--paper);white-space:nowrap}
.ph-sf .bar button{all:unset;cursor:pointer;min-width:30px;height:34px;padding:0 6px;display:grid;place-items:center;background:rgba(255,255,255,.08);font:600 12px var(--f-body)}
.ph-sf .bar button:hover,.ph-sf .bar button:focus-visible{background:rgba(255,255,255,.22)}
.ph-sf .bar button.snap{background:var(--sign);color:var(--ink);font:600 17px/1 var(--f-display);padding:0 14px}
.ph-sf .bar .sep{width:1px;height:24px;background:var(--rule);margin:0 3px}
.ph-sf .bar img{height:34px;border:1px solid var(--paper);display:none}
html.touch .ph-sf .bar img{height:44px;box-sizing:border-box}
.ph-sf .flash{position:fixed;inset:0;background:#fff;opacity:0;transition:opacity .35s}
.ph-sf .hint{position:absolute;left:50%;bottom:76px;transform:translateX(-50%);font:600 12px/1 var(--f-display);color:var(--paper);background:var(--plate);border-radius:var(--r-sm);padding:6px 10px;white-space:nowrap}
html:not(.touch):has(.ph-sf.show) :is(.hud-tr,.snd-btn){visibility:hidden}
`;

const TAXI_CANCEL = `<button class="ph-btn alt ph-taxi-x" style="margin-top:5px">Cancel the taxi</button>`;
const HEAD_ICON: Partial<Record<App, string>> = {
  taxi: "taxi",
  friends: "friends",
  feed: "selfie",
  extra: "profile",
  ski: "ski",
  tours: "tours",
  achv: "achv",
  scores: "scores",
  guide: "guide",
  cabins: "cabins",
  quests: "quests",
};

const FILTERS: { name: string; css: string; tint: string | null }[] = [
  { name: "Kaamos", css: "saturate(1.15) contrast(1.08) brightness(1.08)", tint: "rgba(70,120,255,0.10)" },
  { name: "Revontuli", css: "saturate(1.45) contrast(1.1) brightness(1.1) hue-rotate(-12deg)", tint: "rgba(60,255,170,0.12)" },
  { name: "Sauna", css: "sepia(0.45) saturate(1.3) contrast(1.05) brightness(1.15)", tint: "rgba(255,120,40,0.12)" },
  { name: "1987", css: "grayscale(1) contrast(1.25) brightness(1.15)", tint: null },
  { name: "Raw", css: "none", tint: null },
];

const ZOOM_STEPS = [2, 4];

const KIND_ICON: Record<string, string> = { bar: "🍺", club: "🪩", restaurant: "🍽️", cafe: "☕", hotel: "🏨", shop: "🛒", rental: "🎿", sauna: "🧖" };
const ARROWS = ["↑", "↗", "→", "↘", "↓", "↙", "←", "↖"];
const COMPASS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];

function selfieMode(interior: unknown, mode: string): boolean {
  return !!interior || mode === "walk" || mode === "ski" || mode === "lift" || mode === "drive";
}

/** the app a notification names, by the home tile that shows its number */
const NEWS_APP: Partial<Record<string, string>> = { friends: "calls", selfie: "feed", scores: "scores", guide: "guide" };

const atEnd = (el: Element | null): boolean => !!el && el.scrollHeight - el.scrollTop - el.clientHeight < 40;

export class Phone {
  private el: HTMLDivElement;
  private scr: HTMLDivElement;
  private clock: HTMLSpanElement;
  private sf: HTMLDivElement;
  private sfShot: HTMLImageElement;
  private sfFilter: HTMLSpanElement;
  private sfLens!: HTMLSpanElement;
  private flash: HTMLDivElement;
  private app: App | null = null;
  extraApp: { name: string; sub: string; color: string; title: string; render: (body: HTMLElement) => void } | null = null;
  skiApp: { name: string; sub: string; color: string; title: string; render: (body: HTMLElement, full: boolean) => void } | null = null;
  scoresApp: ReturnType<import("../scores/app").ScoresApp["phoneApp"]> | null = null;
  achvApp: import("../scores/app").PhoneScoresApp | null = null;
  toursApp: { name: string; sub: string; color: string; title: string; render: (body: HTMLElement, full: boolean) => void } | null = null;
  guideApp: (import("../scores/app").PhoneScoresApp & { focus: (id?: string | number) => void }) | null = null;
  cabinsApp: {
    name: string;
    sub: string;
    color: string;
    title: string;
    render: (body: HTMLElement, full: boolean) => void;
    back: () => boolean;
  } | null = null;
  questsApp: {
    name: string;
    sub: string;
    color: string;
    title: string;
    render: (body: HTMLElement, full: boolean) => void;
    back: () => boolean;
  } | null = null;
  private refreshT = 0;
  private taxiFilter = "";
  private taxiListOf = "";
  private chatLog: { sys: boolean; text: string; nick?: string }[] = [];
  private saved: { pitch: number; dist: number; follow: boolean } | null = null;
  private look = 0;
  private lens: "front" | "back" = "front";
  private lensOff = Math.PI;
  private bodyYaw = 0;
  private zoomK = 1;
  private sideWas = 1;
  camBlocked: (() => string | null) | null = null;
  moveYaw: number | null = null;
  private filter = 0;
  private wantShot = false;
  private wasTaken = false;
  private sceneCap: string | null = null;
  lastShot: string | null = null;
  private photo: Blob | null = null;
  private shots = 0;
  together?: (el: HTMLElement) => void;
  /** true when it was just opened and has something at its top the player has not seen */
  calls?: (el: HTMLElement, opened: boolean) => boolean;
  meetupTaxi?: (id: number, nick: string) => boolean;
  homeExtra?: (scr: HTMLElement) => void;
  notifKey?: () => boolean;
  onShow?: (app: string) => void;
  newsItem?: (app: string) => number | string | undefined;
  inFrame?: () => string | null;
  momentsInFrame?: () => readonly string[];
  /** What the message after a snap says about it, or null for the usual one. */
  aboutShot?: (gl: HTMLCanvasElement) => string | null;
  private shotLine: string | null = null;
  readonly feed: FrostaFeed;
  private opening = false;
  lastFeedShot: string | null = null;

  constructor(private o: PhoneOptions) {
    if (!document.getElementById("phone-css")) {
      const st = document.createElement("style");
      st.id = "phone-css";
      st.textContent = CSS + ICON_CSS;
      document.head.append(st);
    }
    this.el = document.createElement("div");
    this.el.className = "ph";
    this.el.innerHTML = `<div class="ph-top"><span class="clk">--:--</span><span class="brand">NOKKIA</span><span>📶 ▮▮▯ 🔋 <span class="bat">12</span>%</span></div><div class="ph-scr"></div>`;
    this.clock = this.el.querySelector(".clk")!;
    this.scr = this.el.querySelector(".ph-scr")!;
    stripEmojiLive(this.el);
    o.hudRoot.append(this.el);
    addEventListener("resize", () => this.app && this.fit());
    // clicks inside the phone must not reach the canvas (which would re-lock the pointer)
    this.el.addEventListener("mousedown", (e) => e.stopPropagation());

    this.sf = document.createElement("div");
    this.sf.className = "ph-sf";
    const emo = EMOTES.map((d, i) => `<button class="emo" data-emo="${d.id}" title="${esc(d.name)} (${i + 1})">${d.icon}</button>`).join("");
    this.sf.innerHTML =
      `<div class="vf"></div><div class="rec">● FROSTAGRAM · <span class="ln"></span></div>` +
      `<div class="hint"></div>` +
      `<div class="bar"><button data-a="back" title="Back (Esc)">✕</button><span class="sep"></span>${emo}<span class="sep"></span>` +
      `<button data-a="lens" class="lens" title="Flip the camera (V)">⟲ Flip</button>` +
      `<button data-a="zoom" class="zm" title="Zoom (Z or the mouse wheel)">1×</button>` +
      `<button data-a="filter" title="Filter (F)">🎨 <span class="fl"></span></button><span class="sep"></span>` +
      `<button data-a="feed" title="Frostagram feed (G)">Feed</button>` +
      `<button data-a="snap" class="snap" title="Snap (Space)">Snap</button><img alt=""></div><div class="flash"></div>`;
    const hint = this.sf.querySelector(".hint")!;
    const keys = `WASD walk · mouse turn · V flip · Z zoom · 1–${EMOTES.length} emote · F filter · Space snap`;
    const titled = [...this.sf.querySelectorAll<HTMLElement>(".bar [data-a]")].map((b) => [b, b.title] as const);
    withKeyLayout(() => {
      hint.textContent = keyText(keys);
      for (const [b, title] of titled) b.title = keyText(title);
    });
    this.sfShot = this.sf.querySelector("img")!;
    if (IOS) this.sfShot.addEventListener("click", () => this.photo && void keepPhoto(this.photo, this.sfShot.src));
    this.sfFilter = this.sf.querySelector(".fl")!;
    this.sfLens = this.sf.querySelector(".ln")!;
    this.flash = this.sf.querySelector(".flash")!;
    this.sfFilter.textContent = FILTERS[0].name;
    this.sf.addEventListener("mousedown", (e) => e.stopPropagation());
    this.sf.addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest("button");
      if (!b) return;
      if (b.dataset.emo) this.o.wheels().start(Number(b.dataset.emo));
      else this.selfieAct(b.dataset.a ?? "");
      b.blur();
    });
    // the camera's frame lets the mouse through and a locked pointer sends the wheel to the canvas, so the frame itself never gets it
    addEventListener("wheel", (e) => this.zoom(Math.sign(e.deltaY)), { passive: true });
    o.hudRoot.parentElement?.append(this.sf);
    this.feed = new FrostaFeed({
      net: o.net,
      toast: o.toast,
      overlay: this.sf,
      onSheetClosed: () => {
        const told = this.shotLine;
        if (told) this.o.toast(`📸 ${told}`, "good");
        this.shotLine = null;
        if (!this.sf.classList.contains("sheetonly")) return !!told;
        this.sf.classList.remove("sheetonly");
        if (this.app !== "selfie") {
          this.sf.classList.remove("show");
          if (!this.opening) this.o.controls.lock();
        }
        return !!told;
      },
    });

    new MutationObserver((recs) => {
      for (const r of recs)
        for (const n of r.addedNodes) {
          if (!(n instanceof HTMLElement)) continue;
          this.chatLog.push({ sys: !n.classList.contains("chat"), text: n.textContent ?? "", nick: n.dataset.nick });
        }
      if (this.chatLog.length > 60) this.chatLog.splice(0, this.chatLog.length - 60);
      if (this.app === "friends") this.renderLog();
    }).observe(o.net.chat.log, { childList: true });
  }

  openApp(app: "ski" | "taxi"): void {
    if (app === "ski" && !this.skiApp) return;
    this.open(app);
  }

  openAt(app: string, item?: number | string): void {
    if (app === "maps") {
      if (this.app) this.close();
      this.o.toggleMap(true);
      this.onShow?.("maps");
      return;
    }
    if (app === "guide" && this.guideApp) {
      this.guideApp.focus(item);
      return this.app ? this.show("guide") : this.open("guide");
    }
    const more: Partial<Record<string, App>> = { tours: "tours", taxi: "taxi", ski: "ski", achv: "achv", cabins: "cabins" };
    const mo = more[app];
    if (
      mo &&
      (mo === "taxi" ||
        (mo === "tours" && this.toursApp) ||
        (mo === "ski" && this.skiApp) ||
        (mo === "achv" && this.achvApp) ||
        (mo === "cabins" && this.cabinsApp))
    )
      return this.app ? this.show(mo) : this.open(mo);
    if (app === "feed" && typeof item === "number") this.feed.focus(item);
    if (app === "scores") this.scoresApp?.focus(item);
    const to: App =
      app === "feed" ? (this.o.net.client.isOnline ? "feed" : "home") : app === "scores" && this.scoresApp ? "scores" : app === "calls" ? "friends" : "home";
    if (this.app) this.show(to);
    else this.open(to);
  }

  get isOpen(): boolean {
    return this.app !== null;
  }

  get selfie(): boolean {
    return this.app === "selfie";
  }

  get backCamera(): boolean {
    return this.selfie && this.lens === "back";
  }

  get deadReason(): string {
    const s = this.o.getState();
    if (s.blackout) return "Your phone shows 3% battery and a photo you don't remember taking. Later.";
    if (wx.battery <= 0 && !s.interior && s.player.mode !== "inside") return "The phone is frozen solid. Warm it up indoors.";
    return "";
  }

  open(app: App = "home"): void {
    const dead = this.deadReason;
    if (dead) return this.o.toast(dead, "bad");
    // a photo's sheet over the game is dropped when the phone opens, so it never turns up inside the camera
    if (this.sf.classList.contains("sheetonly")) {
      this.opening = true;
      this.feed.closeSheet(true);
      this.opening = false;
    }
    this.o.controls.enabled = false;
    this.o.controls.unlock();
    this.show(app);
  }

  close(): void {
    if (!this.app) return;
    if (this.app === "selfie") this.exitSelfie();
    if (this.app === "feed") this.feed.teardown();
    this.feed.closeSheet(false);
    this.app = null;
    setShown(this.el, false);
    this.sf.classList.remove("show");
    this.o.controls.enabled = true;
    this.o.controls.lock();
  }

  private show(app: App): void {
    if (this.app === "selfie" && app !== "selfie") this.exitSelfie();
    if (this.app === "selfie" && app !== "selfie") this.feed.closeSheet(false);
    if (this.app === "feed") this.feed.teardown();
    if (app === "selfie" && !this.enterSelfie()) app = "home";
    const from = this.app;
    this.app = app;
    setShown(this.el, app !== "selfie");
    this.sf.classList.toggle("show", app === "selfie");
    this.refreshT = 0;
    if (app !== "home") this.onShow?.(app === "selfie" ? "feed" : app === "friends" ? "calls" : app);
    this.fit();
    if (from && from !== "selfie" && from !== app && app !== "selfie") turnPage(this.scr, app === "home" ? -1 : 1, () => this.render(true));
    else this.render(true);
  }

  private fit(): void {
    const st = this.el.style;
    if (document.documentElement.classList.contains("phone")) {
      st.zoom = st.width = st.height = st.maxHeight = "";
      this.el.classList.remove("wide", "short");
      return;
    }
    const vh = innerHeight,
      vw = innerWidth;
    let z = Math.min(1.8, Math.max(1.3, (vh * 0.88) / 560));
    if ((vh * 0.9) / z < 420) z = Math.max(1, (vh * 0.9) / 420);
    const h = Math.min(560, (vh * (z > 1 ? 0.9 : 0.92)) / z);
    const short = h < 540;
    const wide = this.app === "scores";
    let w = wide ? 440 : short ? 380 : 300;
    w = Math.max(300, Math.min(w, (vw * 0.55) / z));
    st.zoom = String(Math.round(z * 1000) / 1000);
    st.width = `${Math.round(w)}px`;
    st.height = `${Math.round(h)}px`;
    st.maxHeight = "none";
    this.el.classList.toggle("wide", wide);
    this.el.classList.toggle("short", short);
  }

  onPress(code: string, e: KeyboardEvent, blocked: boolean): boolean {
    if (!this.app && this.sf.classList.contains("sheetonly") && this.feed.sheetOpen && code === "Escape" && !blocked && !sceneTaken())
      return (this.feed.sheetKey(code), true);
    if (!this.app) {
      if ((code !== "KeyP" && code !== "KeyO") || blocked || this.o.wheels().isOpen) return false;
      if (this.notifKey?.()) return true;
      this.open();
      return true;
    }
    if (this.app === "selfie" && this.feed.sheetOpen) return (this.feed.sheetKey(code), true);
    // in the selfie camera P takes the picture (selfieAct), so only O closes the phone there
    if (code === "KeyO" || (code === "KeyP" && this.app !== "selfie")) return (this.close(), true);
    if (code === "Escape") {
      if (this.app === "selfie" && this.o.net.client.isOnline) return (this.show("feed"), true);
      if (this.app === "scores" && this.scoresApp?.back()) return true;
      if (this.app === "achv" && this.achvApp?.back()) return true;
      if (this.app === "guide" && this.guideApp?.back()) return true;
      if (this.app === "cabins" && this.cabinsApp?.back()) return true;
      if (this.app === "quests" && this.questsApp?.back()) return true;
      if (this.app === "home") this.close();
      else this.show("home");
      return true;
    }
    if (this.app === "selfie") return this.selfieKey(code);
    if (this.app === "feed" && code === "KeyC") return (this.show("selfie"), true);
    if (this.app === "home") {
      const ch = /^(?:Digit|Numpad)([0-9])$/.exec(code)?.[1] ?? /^Key([A-Z])$/.exec(code)?.[1];
      const n = ch ? this.homeKeys.indexOf(ch) + 1 : 0;
      if (n > 0) {
        this.launch(n);
        return true;
      }
    }
    if (this.app === "scores" && this.scoresApp?.key(code)) return (e.preventDefault(), true);
    if (this.app === "achv" && this.achvApp?.key(code)) return (e.preventDefault(), true);
    if (code === "ArrowDown" || code === "ArrowUp") {
      this.moveFocus(code === "ArrowDown" ? 1 : -1);
      e.preventDefault();
    }
    return true;
  }

  private moveFocus(d: number): void {
    const items = [...this.scr.querySelectorAll<HTMLElement>("button:not([disabled]),input")];
    if (!items.length) return;
    const i = items.indexOf(document.activeElement as HTMLElement);
    items[(i + d + items.length) % items.length].focus();
  }

  private launch(n: number): void {
    const app = NEWS_APP[this.homeIds[n - 1]];
    const item = app ? this.newsItem?.(app) : undefined;
    if (app && item !== undefined && (app !== "feed" || this.o.net.client.isOnline)) return this.openAt(app, item);
    if (n === 1) this.show("taxi");
    else if (n === 2) this.show("friends");
    else if (n === 3) this.show(this.o.net.client.isOnline ? "feed" : "selfie");
    else if (n >= 5) {
      // the home grid's own order: an app added later needs no number arithmetic here
      const id = this.homeIds[n - 1];
      if (id === "profile") this.show("extra");
      else if (id === "ski" || id === "tours" || id === "achv" || id === "scores" || id === "guide" || id === "cabins" || id === "quests") this.show(id);
    } else if (n === 4) {
      this.close();
      this.o.toggleMap(true);
    }
  }

  update(dt: number): void {
    const taken = sceneTaken();
    // the dream takes the mouse back, and a photo still waiting then needs it free again
    if (this.wasTaken && !taken && this.feed.sheetOpen && !TOUCH) this.o.controls.unlock();
    this.wasTaken = taken;
    if (!this.app) return;
    const s = this.o.getState();
    if (s.blackout) return this.close();
    if (this.app === "selfie") {
      const m = s.player.mode;
      if (!selfieMode(s.interior, m)) {
        this.o.toast("Selfie over. Both hands needed.", "info");
        return this.show("home");
      }
      const why = this.camBlocked?.();
      if (why) {
        this.o.toast(why, "bad");
        return this.show("home");
      }
      this.driveCamera(dt);
    }
    this.refreshT -= dt;
    if (this.refreshT <= 0) {
      this.refreshT = 0.5;
      this.clock.textContent = clockString(s);
      const bat = this.el.querySelector(".bat");
      if (bat) bat.textContent = String(Math.round(wx.battery));
      if (wx.battery <= 0 && !s.interior && s.player.mode !== "inside") {
        this.o.toast("The cold ate your phone's battery. Warm it up indoors (in a bar, ideally).", "bad");
        return this.close();
      }
      this.render(false);
    }
  }

  private render(full: boolean): void {
    switch (this.app) {
      case "home":
        if (full) this.renderHome();
        break;
      case "taxi":
        this.renderTaxi(full);
        break;
      case "ski":
        if (this.skiApp) {
          if (full) this.skiApp.render(this.frame(this.skiApp.title), true);
          else {
            const b = this.scr.querySelector<HTMLElement>(".ph-body");
            if (b) this.skiApp.render(b, false);
          }
        }
        break;
      case "tours":
        if (this.toursApp) {
          if (full) this.toursApp.render(this.frame(this.toursApp.title), true);
          else {
            const b = this.scr.querySelector<HTMLElement>(".ph-body");
            if (b) this.toursApp.render(b, false);
          }
        }
        break;
      case "achv":
        if (full && this.achvApp) {
          const app = this.achvApp;
          app.render(this.frame(app.title, app.foot));
          this.scr.querySelector<HTMLButtonElement>("[data-back]")!.onclick = () => void (app.back() || this.show("home"));
        }
        break;
      case "guide":
        if (full && this.guideApp) {
          const app = this.guideApp;
          app.render(this.frame(app.title, app.foot));
          this.scr.querySelector<HTMLButtonElement>("[data-back]")!.onclick = () => void (app.back() || this.show("home"));
        }
        break;
      case "cabins":
        if (this.cabinsApp) {
          const app = this.cabinsApp;
          if (full) {
            app.render(this.frame(app.title), true);
            this.scr.querySelector<HTMLButtonElement>("[data-back]")!.onclick = () => void (app.back() || this.show("home"));
          } else {
            // the app redraws only when what it shows changed, so a key held on a button keeps its focus
            const b = this.scr.querySelector<HTMLElement>(".ph-body");
            if (b) app.render(b, false);
          }
        }
        break;
      case "quests":
        if (this.questsApp) {
          const app = this.questsApp;
          if (full) {
            app.render(this.frame(app.title), true);
            this.scr.querySelector<HTMLButtonElement>("[data-back]")!.onclick = () => void (app.back() || this.show("home"));
          } else {
            const b = this.scr.querySelector<HTMLElement>(".ph-body");
            if (b) app.render(b, false);
          }
        }
        break;
      case "scores":
        if (full && this.scoresApp) {
          const app = this.scoresApp;
          app.render(this.frame(app.title, app.foot));
          this.scr.querySelector<HTMLButtonElement>("[data-back]")!.onclick = () => void (app.back() || this.show("home"));
        }
        break;
      case "extra":
        if (full && this.extraApp) this.extraApp.render(this.frame(this.extraApp.title));
        break;
      case "friends":
        this.renderFriends(full);
        break;
      case "feed":
        if (full) this.feed.render(this.frame("Frostagram"), this.scr.querySelector(".ph-head")!, () => this.show("selfie"));
        break;
    }
  }

  private frame(title: string, foot = ""): HTMLDivElement {
    const ic = this.app ? HEAD_ICON[this.app] : undefined;
    this.scr.innerHTML = `<div class="ph-head"><button data-back title="Back (Esc)">‹</button>${ic ? iconHtml(ic) : ""}<span>${title}</span></div><div class="ph-body"></div>${foot ? `<div class="ph-foot">${foot}</div>` : ""}`;
    this.scr.querySelector<HTMLButtonElement>("[data-back]")!.onclick = () => this.show("home");
    return this.scr.querySelector(".ph-body")!;
  }

  private homeKeys: string[] = [];
  private homeIds: string[] = [];

  private renderHome(): void {
    const apps: [string, string, string, string][] = [
      ["taxi", "Ruber", "taxi · tow", "#d9a400"],
      ["friends", "WhatsSnow", "friends · chat", "#2e8b57"],
      ["selfie", "Frostagram", "feed · camera", "#d6336c"],
      ["maps", "Moogle Maps", "map · events", "#3b72c4"],
    ];
    if (this.extraApp) apps.push(["profile", this.extraApp.name, this.extraApp.sub, this.extraApp.color]);
    if (this.skiApp) apps.push(["ski", this.skiApp.name, this.skiApp.sub, this.skiApp.color]);
    if (this.toursApp) apps.push(["tours", this.toursApp.name, this.toursApp.sub, this.toursApp.color]);
    if (this.achvApp) apps.push(["achv", this.achvApp.name, this.achvApp.sub, this.achvApp.color]);
    if (this.scoresApp) apps.push(["scores", this.scoresApp.name, this.scoresApp.sub, this.scoresApp.color]);
    if (this.guideApp) apps.push(["guide", this.guideApp.name, this.guideApp.sub, this.guideApp.color]);
    if (this.questsApp) apps.push(["quests", this.questsApp.name, this.questsApp.sub, this.questsApp.color]);
    if (this.cabinsApp) apps.push(["cabins", this.cabinsApp.name, this.cabinsApp.sub, this.cabinsApp.color]);
    this.homeIds = apps.map((a) => a[0]);
    const keys = (this.homeKeys = namedKeys(
      apps.map((a) => a[1]),
      "OPEWSAD",
    ));
    this.scr.innerHTML =
      `<div class="ph-home${apps.length > 6 ? " many" : ""}">${apps.map(([i, n, sub, bg], k) => `<button class="ph-app" data-n="${k + 1}">${iconHtml(i, "", ICONS[i] ? undefined : bg)}<b>${keys[k] ? `<span class="ph-k">${keyText(keys[k])}</span>` : ""}${n}</b><small>${sub}</small></button>`).join("")}</div>` +
      `<div class="ph-foot" style="margin-top:auto">${esc(wxPhoneLine())}<br>${keyText("Esc / P")} close${wx.battery < 15 ? "<br>LOW BATTERY. It's the cold. Go inside." : ""}</div>`;
    this.scr.querySelectorAll<HTMLButtonElement>(".ph-app").forEach((b) => (b.onclick = () => this.launch(Number(b.dataset.n))));
    this.homeExtra?.(this.scr);
  }

  private renderTaxi(full: boolean): void {
    const s = this.o.getState();
    const p = s.player;
    const t = driveOf(s).taxi;
    const status =
      !t || t.phase === "leaving"
        ? `<div class="ph-card">Picks you up where you stand. You have <b>€${Math.floor(s.stats.money)}</b>.</div>`
        : t.phase === "coming"
          ? `<div class="ph-card hi">🚕 Driver on the way · <b>${Math.round(Math.hypot(t.x - p.x, t.z - p.z))} m</b><br>${esc(t.dest.name)} · €${t.fee}</div>${TAXI_CANCEL}`
          : t.phase === "waiting"
            ? `<div class="ph-card hi">🚕 <b>Your taxi is here!</b> ${keyText(onTouch("Walk up and press <b>E</b>."))}<br>${esc(t.dest.name)} · €${t.fee} · leaves in ${Math.max(0, Math.ceil(45 - t.t))} s</div>${TAXI_CANCEL}`
            : `<div class="ph-card hi">🚕 Riding to <b>${esc(t.dest.name)}</b>. Rate your driver: ★★★★★ (mandatory)</div>`;
    if (!full) {
      const st = this.scr.querySelector(".ph-status");
      if (st && st.innerHTML !== status) st.innerHTML = status;
      const list = this.scr.querySelector<HTMLElement>(".ph-list");
      if (list && this.taxiListOf !== this.taxiState()) this.fillTaxiList(list);
      return;
    }
    const body = this.frame("🚕 Ruber", "Night surcharge after 22:00.");
    const tv = towTarget(s);
    const towing = driveOf(s).tow;
    const tow = towing
      ? `<div class="ph-card">🛻 Hinaus-Pertti is on his way (${Math.max(0, Math.ceil(towing.t))} s).</div>`
      : tv
        ? `<button class="ph-row ph-tow"><span>🛻</span><span class="n">Tow &amp; fix the ${esc(tv.name)}${tv.flip ? " (on its roof)" : ""}</span><span class="m">€${towFee(tv)}</span></button>`
        : "";
    const statusClick = (e: Event) => {
      if (!(e.target as HTMLElement).closest?.(".ph-taxi-x")) return;
      this.o.commands.push({ type: "drive", cmd: { a: "cancelTaxi" } });
      window.setTimeout(() => this.app === "taxi" && this.renderTaxi(true), 200);
    };
    body.innerHTML = `${tow}<div class="ph-status">${status}</div><div class="ph-in"><input type="text" placeholder="Where to?" maxlength="30"></div><div class="ph-list" style="display:flex;flex-direction:column;gap:5px"></div>`;
    body.querySelector(".ph-status")!.addEventListener("click", statusClick);
    const input = body.querySelector<HTMLInputElement>(".ph-in input")!;
    input.value = this.taxiFilter;
    this.guardInput(input, () => {
      const first = body.querySelector<HTMLButtonElement>(".ph-list button:not([disabled])");
      first?.click();
    });
    input.addEventListener("input", () => {
      this.taxiFilter = input.value;
      this.fillTaxiList(body.querySelector(".ph-list")!);
    });
    this.fillTaxiList(body.querySelector(".ph-list")!);
    const tb = body.querySelector<HTMLButtonElement>(".ph-tow");
    if (tb)
      tb.onclick = () => {
        this.o.commands.push({ type: "drive", cmd: { a: "tow" } });
        window.setTimeout(() => this.app === "taxi" && this.renderTaxi(true), 200);
      };
  }

  private taxiState(): string {
    const s = this.o.getState();
    return `${s.player.mode}|${!!s.interior}|${driveOf(s).taxi?.phase ?? ""}`;
  }

  private fillTaxiList(list: HTMLElement): void {
    this.taxiListOf = this.taxiState();
    const s = this.o.getState();
    const p = s.player;
    const f = this.o.world.features;
    const q = this.taxiFilter.trim().toLowerCase();
    const canRide = (p.mode === "walk" || p.mode === "ski") && !s.interior;
    const taxi = driveOf(s).taxi;
    const booked = !!taxi;
    type D = { icon: string; name: string; x: number; z: number; sec: string; destinationId: string; friendId?: number };
    const dests: D[] = [];
    for (const f2 of this.friends())
      dests.push({ icon: "👤", name: f2.nick, x: f2.x, z: f2.z, sec: "Friends", destinationId: `friend:${f2.id}`, friendId: f2.id });
    for (const sp of f.spawns) dests.push({ icon: "📍", name: sp.name, x: sp.x, z: sp.z, sec: "Places", destinationId: `spawn:${sp.id}` });
    for (const v of phoneTaxiVenues(f.venues))
      dests.push({
        icon: KIND_ICON[v.kind] ?? "🏠",
        name: v.name,
        x: v.door[0],
        z: v.door[1],
        sec: "Venues",
        destinationId: `venue:${v.id}`,
      });
    const shown = dests.filter((d) => Math.hypot(d.x - p.x, d.z - p.z) > 120 && (!q || d.name.toLowerCase().includes(q))).slice(0, 40);
    let sec = "";
    let html = "";
    const why = !canRide ? (s.interior ? "go outside first" : "get off first") : taxi?.phase === "leaving" ? "wait a moment" : booked ? "one at a time" : "";
    shown.forEach((d, i) => {
      if (d.sec !== sec) {
        sec = d.sec;
        html += `<div class="ph-sec">${sec}</div>`;
      }
      const km = Math.hypot(d.x - p.x, d.z - p.z) / 1000;
      html += `<button class="ph-row" data-i="${i}" data-destination-id="${esc(d.destinationId)}" ${why ? "disabled" : ""}><span>${d.icon}</span><span class="n">${esc(d.name)}</span><span class="m">${why || `${km.toFixed(1)} km · €${taxiFee(s, p.x, p.z, d.x, d.z)}`}</span></button>`;
    });
    if (!shown.length) html += `<div class="ph-card">Nothing called "${esc(this.taxiFilter.trim())}" more than 120 m away. Try walking?</div>`;
    list.innerHTML = html;
    list.querySelectorAll<HTMLButtonElement>("button[data-i]").forEach((b) => {
      b.onclick = () => {
        const d = shown[Number(b.dataset.i)];
        if (d.friendId !== undefined && this.meetupTaxi) {
          if (!this.meetupTaxi(d.friendId, d.name)) return;
        } else this.o.commands.push({ type: "drive", cmd: { a: "callTaxi", name: d.name, x: d.x, z: d.z } });
        this.refreshT = 0.15;
        window.setTimeout(() => this.app === "taxi" && this.renderTaxi(true), 200);
      };
    });
  }

  private friends(): { id: number; nick: string; x: number; z: number; where: string }[] {
    const out: { id: number; nick: string; x: number; z: number; where: string }[] = [];
    const net = this.o.net;
    if (!net.client.isOnline) return out;
    for (const r of net.remotes.map.values()) {
      const c = r.cur;
      if (!c) continue;
      let x = c.x,
        z = c.z,
        where = c.mode === "drive" ? "driving" : c.mode === "lift" ? "on a lift" : c.mode === "ski" ? "skiing" : "";
      if (c.interior) {
        const door = this.o.interiors.interiorWorld(c.interior)?.door;
        if (door) {
          x = door.x;
          z = door.z;
        }
        const v = this.o.world.features.venues.find((q) => q.id === c.interior.split(":")[0]);
        where = `inside ${v?.name ?? "somewhere warm"}`;
      } else if (c.mode === "inside") where = "inside";
      out.push({ id: r.id, nick: r.nick, x, z, where });
    }
    return out;
  }

  private renderFriends(full: boolean): void {
    const s = this.o.getState();
    const p = s.player;
    const online = this.o.net.client.isOnline;
    const fr = this.friends();
    const face = s.interior ? s.interior.yaw : p.yaw;
    let rows = fr.length
      ? fr
          .map((f, i) => {
            const dx = f.x - p.x,
              dz = f.z - p.z;
            const d = Math.hypot(dx, dz);
            const brg = Math.atan2(dx, -dz);
            const oct = (a: number) => ((Math.round(a / (Math.PI / 4)) % 8) + 8) % 8;
            const rel = ARROWS[oct(brg + face)];
            const dist = d < 1000 ? `${Math.round(d)} m` : `${(d / 1000).toFixed(1)} km`;
            return `<button class="ph-row" data-f="${i}" title="Call a taxi to ${esc(f.nick)}"><span class="ar">${rel}</span><span class="n"><b>${esc(f.nick)}</b>${f.where ? ` <span class="m">· ${esc(f.where)}</span>` : ""}</span><span class="m">${dist} ${COMPASS[oct(brg)]} 🚕</span></button>`;
          })
          .join("")
      : `<div class="ph-card">${online ? "Nobody else online. Forever alone, but with reindeer." : this.o.net.client.trying ? "No connection to the others. Trying again." : this.o.net.client.outdated ? "The game was updated. Reload the page." : "Offline. Turn on “Play online” on the title screen."}</div>`;
    rows = `<div class="ph-sec">Online · ${online ? fr.length + 1 : 0}</div>` + rows;
    if (!full) {
      const list = this.scr.querySelector(".ph-body");
      const follow = atEnd(list);
      const height = list?.scrollHeight ?? 0;
      const tg = this.scr.querySelector<HTMLElement>(".ph-together");
      if (tg) this.together?.(tg);
      const cl = this.scr.querySelector<HTMLElement>(".ph-calls");
      if (cl) this.calls?.(cl, false);
      const el = this.scr.querySelector(".ph-friends");
      if (el && el.innerHTML !== rows) {
        el.innerHTML = rows;
        this.wireFriendRows(fr);
      }
      if (list && follow && list.scrollHeight > height) list.scrollTop = list.scrollHeight;
      return;
    }
    const body = this.frame("💬 WhatsSnow");
    body.innerHTML =
      `<div class="ph-calls" style="display:flex;flex-direction:column;gap:5px"></div>` +
      `<div class="ph-together" style="display:flex;flex-direction:column;gap:5px"></div>` +
      `<div class="ph-friends" style="display:flex;flex-direction:column;gap:5px">${rows}</div>` +
      `<button class="ph-btn" data-ping>📍 Ping my location</button>` +
      `<div class="ph-sec">Chat</div><div class="ph-log"></div>` +
      `<div class="ph-in"><input type="text" placeholder="${online ? "Message everyone…" : "Offline (reindeer only)"}" maxlength="140"><button class="ph-btn" data-send>Send</button></div>`;
    this.wireFriendRows(fr);
    const tg = body.querySelector<HTMLElement>(".ph-together");
    if (tg) this.together?.(tg);
    const cl = body.querySelector<HTMLElement>(".ph-calls");
    const callNews = !!cl && !!this.calls?.(cl, true);
    body.querySelector<HTMLButtonElement>("[data-ping]")!.onclick = () => this.ping();
    // the calls list above has its own inputs (Do not disturb)
    const input = body.querySelector<HTMLInputElement>(".ph-in input")!;
    const send = () => {
      const t = input.value.trim();
      input.value = "";
      if (!t) return;
      if (this.o.net.client.isOnline) this.o.net.client.send(["c", t]);
      else this.o.net.chat.line("err", "You're offline: only the reindeer can hear you.");
    };
    this.guardInput(input, send);
    body.querySelector<HTMLButtonElement>("[data-send]")!.onclick = send;
    this.renderLog();
    body.scrollTop = callNews ? 0 : body.scrollHeight;
  }

  private wireFriendRows(fr: ReturnType<Phone["friends"]>): void {
    this.scr.querySelectorAll<HTMLButtonElement>("[data-f]").forEach((b) => {
      b.onclick = () => {
        const f = fr[Number(b.dataset.f)];
        if (!f) return;
        this.taxiFilter = f.nick;
        this.show("taxi");
      };
    });
  }

  private renderLog(): void {
    const log = this.scr.querySelector(".ph-log");
    if (!log) return;
    const body = log.closest(".ph-body");
    const follow = atEnd(body);
    log.innerHTML =
      this.chatLog
        .filter((l) => !l.nick || !this.o.net.mutes.hasName(l.nick))
        .slice(-14)
        .map((l) => `<div class="${l.sys ? "sys" : ""}">${esc(l.text)}</div>`)
        .join("") || `<div class="sys">No messages yet. Say "moi".</div>`;
    if (body && follow) body.scrollTop = body.scrollHeight;
  }

  private ping(): void {
    const s = this.o.getState();
    this.o.events.dropPing(s);
  }

  private guardInput(input: HTMLInputElement, onEnter: () => void): void {
    input.addEventListener("keydown", (e) => {
      if (e.isComposing) return;
      if (e.key === "Escape") {
        input.blur();
        return;
      }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") return;
      e.stopPropagation();
      if (e.key === "Enter") {
        e.preventDefault();
        onEnter();
      }
    });
  }

  private enterSelfie(): boolean {
    const s = this.o.getState();
    const m = s.player.mode;
    if (!selfieMode(s.interior, m)) {
      this.o.toast("Not now. Hands are busy.", "bad");
      return false;
    }
    const why = this.camBlocked?.();
    if (why) {
      this.o.toast(why, "bad");
      return false;
    }
    const r = this.o.rig;
    if (!this.saved) this.saved = { pitch: r.pitch, dist: r.dist, follow: r.autoFollow };
    this.look = s.interior ? s.interior.yaw : s.player.yaw;
    this.bodyYaw = s.player.yaw;
    r.autoFollow = false;
    this.setLens(this.lens);
    this.lastShot = null;
    this.photo = null;
    this.sfShot.style.display = "none";
    return true;
  }

  private exitSelfie(): void {
    const s = this.o.getState();
    const r = this.o.rig;
    r.yaw = s.interior ? s.interior.yaw : s.player.yaw;
    this.leaveBack();
    if (this.saved) {
      r.pitch = this.saved.pitch;
      r.dist = this.saved.dist;
      r.autoFollow = this.saved.follow;
    }
    this.saved = null;
    this.moveYaw = null;
    const c = this.o.controls;
    c.arrowLook = false;
    c.enabled = false;
    c.unlock();
    this.wantShot = false;
  }

  private setLens(lens: "front" | "back"): void {
    const r = this.o.rig;
    if (lens === "front") this.leaveBack();
    this.lens = lens;
    this.lensOff = lens === "front" ? Math.PI : 0;
    r.yaw = this.look + this.lensOff;
    if (lens === "front") {
      r.pitch = 0.08;
      r.dist = 2.6;
    } else r.pitch = 0;
    this.sfLens.textContent = lens === "front" ? "front camera" : "back camera";
    this.sf.dataset.lens = lens;
  }

  private leaveBack(): void {
    if (this.lens !== "back") return;
    const r = this.o.rig;
    r.aim = r.scope = 0;
    r.side = this.sideWas;
  }

  private driveCamera(dt: number): void {
    const s = this.o.getState();
    const r = this.o.rig;
    const c = this.o.controls;
    this.look = r.yaw - this.lensOff + turnWithBody(s.player.mode, !!s.interior, this.bodyYaw, s.player.yaw);
    this.bodyYaw = s.player.yaw;
    c.arrowLook = true;
    if (!this.o.wheels().isOpen) c.enabled = true;
    if (c.enabled) {
      this.look += ((c.held("ArrowLeft") ? 1 : 0) - (c.held("ArrowRight") ? 1 : 0)) * 1.9 * dt;
      const tilt = ((c.held("ArrowUp") ? 1 : 0) - (c.held("ArrowDown") ? 1 : 0)) * 0.9 * dt;
      r.pitch += this.lens === "back" ? -tilt : tilt;
    }
    r.pitch = Math.max(this.lens === "back" ? -0.7 : -0.2, Math.min(this.lens === "back" ? 1.2 : 0.9, r.pitch));
    r.yaw = this.look + this.lensOff;
    r.selfie = this.lens === "front";
    if (this.lens === "back") {
      r.aim = 1;
      r.scope = 1;
      r.scopeMag = this.zoomK;
      r.aimFov = 1;
      if (r.side !== 0) (this.sideWas = r.side), (r.side = 0);
    }
    this.moveYaw = this.look;
    if (!s.interior && s.player.mode === "walk") {
      const p = s.player;
      p.yaw += Math.atan2(Math.sin(this.look - p.yaw), Math.cos(this.look - p.yaw)) * (1 - Math.exp(-dt / 0.1));
    }
  }

  steer(inp: SimInput): void {
    if (this.app === "selfie" && this.moveYaw !== null && !this.o.getState().interior) inp.aim = true;
  }

  private selfieKey(code: string): boolean {
    const m = /^(Digit|Numpad)([1-9])$/.exec(code);
    if (m) {
      const e = EMOTES[Number(m[2]) - 1];
      if (e) this.o.wheels().start(e.id);
      return true;
    }
    if (code === "KeyY" || code === "Tab") return false;
    if (code === "KeyV") this.selfieAct("lens");
    else if (code === "KeyZ") this.selfieAct("zoom");
    else if (code === "KeyF") this.selfieAct("filter");
    else if (code === "KeyG") this.selfieAct("feed");
    else if (code === "Space" || code === "Enter" || code === "NumpadEnter" || code === "KeyP") this.selfieAct("snap");
    return true;
  }

  private selfieAct(a: string): void {
    if (a === "back") this.show(this.o.net.client.isOnline ? "feed" : "home");
    else if (a === "lens") this.setLens(this.lens === "front" ? "back" : "front");
    else if (a === "zoom") {
      if (this.lens === "back") this.setZoom(ZOOM_STEPS.find((z) => z > this.zoomK + 0.05) ?? 1);
    } else if (a === "filter") {
      this.filter = (this.filter + 1) % FILTERS.length;
      this.sfFilter.textContent = FILTERS[this.filter].name;
    } else if (a === "snap") {
      if (this.lens === "front" && !this.o.getState().interior && this.o.rig.overHead)
        return this.o.toast("Too close to the wall for a selfie. Take a step out.", "bad");
      this.wantShot = !this.feed.sheetOpen;
      this.o.controls.cancelJump();
    } else if (a === "feed") this.show("feed");
  }

  private zoom(dir: number): void {
    if (this.app !== "selfie" || this.feed.sheetOpen) return;
    if (this.lens === "back") this.setZoom(Math.max(1, Math.min(4, this.zoomK * (1 - dir * 0.12))));
  }

  private setZoom(k: number): void {
    this.zoomK = k;
    this.sf.querySelector(".zm")!.textContent = `${k < 1.05 ? 1 : +k.toFixed(1)}×`;
  }

  /** Shows the offered post sheet over the game: it lives in the camera overlay, which may be closed. */
  revealSheet(): void {
    if (this.app === "selfie") return;
    this.sf.classList.add("show", "sheetonly");
    this.o.controls.unlock();
  }

  sceneShot(cap: string): void {
    this.sceneCap = cap;
  }

  afterRender(gl: HTMLCanvasElement): void {
    if (this.sceneCap !== null) {
      const cap = this.sceneCap;
      this.sceneCap = null;
      if (this.feed.prompts && this.o.net.client.isOnline) {
        const F = FILTERS[0];
        const s = this.o.getState();
        const shown = this.feed.offer(
          feedJpeg(gl, F.css, F.tint),
          { nick: this.o.net.id.nick, col: this.o.net.id.look[0], filter: F.name, place: this.where(), gtime: `Day ${day(s)} · ${clockString(s)}` },
          null,
          [],
          cap,
          this.app === "selfie",
        );
        if (shown) this.revealSheet();
      }
    }
    if (!this.wantShot || this.app !== "selfie") return;
    this.wantShot = false;
    const shot = `photo ${++this.shots}`;
    this.lastShot = shot;
    this.photo = null;
    this.postcard(gl).toBlob((photo) => {
      if (photo) this.developed(shot, photo);
    }, "image/png");
    this.flash.style.transition = "none";
    this.flash.style.opacity = "0.85";
    requestAnimationFrame(() => {
      this.flash.style.transition = "opacity .45s";
      this.flash.style.opacity = "0";
    });
    const F = FILTERS[this.filter];
    const jpeg = this.feed.prompts && this.o.net.client.isOnline ? feedJpeg(gl, F.css, F.tint) : null;
    this.lastFeedShot = jpeg;
    if (jpeg) {
      const s = this.o.getState();
      let subject: string | null = null;
      try {
        subject = this.inFrame?.() ?? null;
      } catch {
        subject = null;
      }
      this.feed.offer(
        jpeg,
        { nick: this.o.net.id.nick, col: this.o.net.id.look[0], filter: F.name, place: this.where(), gtime: `Day ${day(s)} · ${clockString(s)}` },
        subject,
        this.momentsInFrame?.() ?? [],
      );
    }
    const worth = this.aboutShot?.(gl);
    const about = worth && IOS ? `${worth} ${KEEP_IOS}.` : worth;
    // the post sheet covers the message line, so what the picture is worth waits until it closes
    if (about && this.feed.sheetOpen) this.shotLine = about;
    else {
      const keep = IOS ? KEEP_IOS : "Saved as a postcard";
      this.o.toast(`📸 ${about ?? `${keep}. 47 photos of a snowman and now this.`}`, "good");
    }
  }

  private developed(shot: string, photo: Blob): void {
    const newest = this.lastShot === shot;
    if (IOS && !newest) return;
    const url = URL.createObjectURL(photo);
    if (newest) {
      URL.revokeObjectURL(this.sfShot.src);
      this.photo = photo;
      this.sfShot.src = url;
      this.sfShot.style.display = "block";
    } else setTimeout(() => URL.revokeObjectURL(url), DOWNLOAD_MS);
    if (!IOS) downloadPhoto(url);
  }

  private where(): string {
    const s = this.o.getState();
    const p = s.player;
    return s.interior
      ? (this.o.world.features.venues.find((v) => v.id === s.interior!.id.split(":")[0])?.name ?? "somewhere warm")
      : (this.o.world.venueNear(p.x, p.z, 50)?.name ?? this.o.world.pisteAt(p.x, p.z)?.name ?? "Levi fell, Lapland");
  }

  private postcard(gl: HTMLCanvasElement): HTMLCanvasElement {
    const s = this.o.getState();
    const W = 1280;
    const pad = 36;
    const pw = W - pad * 2;
    const ph = Math.round((pw * gl.height) / gl.width);
    const band = 150;
    const H = pad + ph + band;
    const c = document.createElement("canvas");
    c.width = W;
    c.height = H;
    const g = c.getContext("2d")!;
    const paper = g.createLinearGradient(0, 0, W, H);
    paper.addColorStop(0, "#fbf3e1");
    paper.addColorStop(1, "#efe0c0");
    g.fillStyle = paper;
    g.fillRect(0, 0, W, H);
    const F = FILTERS[this.filter];
    drawFiltered(g, F.css, gl, [0, 0, gl.width, gl.height], [pad, pad, pw, ph]);
    if (F.tint) {
      g.fillStyle = F.tint;
      g.fillRect(pad, pad, pw, ph);
    }
    const vg = g.createRadialGradient(W / 2, pad + ph / 2, ph * 0.35, W / 2, pad + ph / 2, ph * 0.85);
    vg.addColorStop(0, "rgba(0,0,0,0)");
    vg.addColorStop(1, "rgba(0,0,0,0.45)");
    g.fillStyle = vg;
    g.fillRect(pad, pad, pw, ph);
    g.strokeStyle = "#fff";
    g.lineWidth = 6;
    g.strokeRect(pad, pad, pw, ph);
    const y0 = pad + ph;
    g.textBaseline = "alphabetic";
    g.fillStyle = "#7a2a1a";
    g.font = "italic 600 30px Georgia, 'Times New Roman', serif";
    g.fillText("Greetings from", pad + 4, y0 + 46);
    g.font = "900 86px Impact, 'Arial Black', system-ui, sans-serif";
    const tx = pad + 2;
    const ty = y0 + 132;
    const grad = g.createLinearGradient(0, ty - 72, 0, ty);
    grad.addColorStop(0, "#1e5fbf");
    grad.addColorStop(0.5, "#46b6ff");
    grad.addColorStop(1, "#ff7a3d");
    g.lineJoin = "round";
    g.lineWidth = 9;
    g.strokeStyle = "#1b1206";
    g.strokeText("LEVI", tx, ty);
    g.fillStyle = grad;
    g.fillText("LEVI", tx, ty);
    const p = s.player;
    const where = s.interior
      ? (this.o.world.features.venues.find((v) => v.id === s.interior!.id.split(":")[0])?.name ?? "somewhere warm")
      : (this.o.world.venueNear(p.x, p.z, 50)?.name ?? this.o.world.pisteAt(p.x, p.z)?.name ?? "Levi fell, Lapland");
    const col = pad + 340;
    g.font = "600 20px system-ui, sans-serif";
    g.fillStyle = "#3d2f1c";
    g.fillText(`${this.o.net.id.nick || "A tourist"} was here. Wish you were too. (No you don't.)`, col, y0 + 50);
    g.font = "500 17px system-ui, sans-serif";
    g.fillStyle = "#5b4a33";
    g.fillText(`📍 ${where} · Day ${day(s)} · ${clockString(s)} · ${fmtTemp(wx.hereC)}`, col, y0 + 84);
    g.fillText(`Filter: ${F.name} · shot on a Nokkia with Frostagram`, col, y0 + 112);
    g.save();
    g.translate(W - pad - 82, y0 + 78);
    g.rotate(0.08);
    g.fillStyle = "#fff";
    g.fillRect(-62, -52, 124, 104);
    g.setLineDash([6, 5]);
    g.strokeStyle = "#b33";
    g.lineWidth = 3;
    g.strokeRect(-56, -46, 112, 92);
    g.setLineDash([]);
    g.font = "48px system-ui";
    g.textAlign = "center";
    g.fillText("🦌", 0, 14);
    g.font = "800 12px system-ui";
    g.fillStyle = "#b33";
    g.fillText("SUOMI · 0,95 €", 0, 38);
    g.fillText("FROSTAGRAM", 0, -30);
    g.restore();
    g.save();
    g.translate(pad + pw - 120, pad + 70);
    g.rotate(-0.18);
    g.fillStyle = "#ffd36b";
    g.beginPath();
    g.arc(0, 0, 56, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = "#1b1206";
    g.font = "900 17px system-ui";
    g.textAlign = "center";
    g.fillText("I SURVIVED", 0, -6);
    g.fillText("KAAMOS", 0, 16);
    g.restore();
    return c;
  }
}
