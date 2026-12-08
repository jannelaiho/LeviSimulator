/**
 * The phone (O, or the 📱 slot of the equipment wheel). A "Nokkia" with four apps:
 *
 *   1 Ruber        taxi to your location → ride to a chosen place / venue / friend (sim "callTaxi"); cancel while it comes / waits (taxiphone: the only way to call one, C is gone)
 *   2 WhatsSnow    online friends with distance + direction, chat (the normal net chat), "meet me here" ping
 *   3 Frostagram   (frosta) opens on the shared feed when online (Camera tab / C = selfie), straight into the camera offline;
 *                  selfie mode: the camera swings round in front of you, emotes 1–8, Space = snap a PNG postcard
 *   4 Moogle Maps  the trail map (M)
 *
 * The sim keeps running while the phone is out (the taxi has to drive in); the player just stands still.
 * Keys: 1–4 open an app · ↑/↓ + Enter or the mouse · Esc = back / close · O = close.
 *
 * main.ts wiring: onPress() right after the wheels in controls.onPress, update() before the camera rig,
 * afterRender() right after gfx.render() (the GL canvas can only be copied in the same frame).
 */
import { wx } from "../weather/state"; // (wx) battery + weather line
import { wxPhoneLine } from "../weather/runtime"; // (wx)
const escapeWx = (t: string) => t.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!); // (wx)
import { stripEmojiLive } from "../ui/theme";
import type { Command, SimState } from "../sim";
import { clockString, day } from "../sim";
import { driveOf, taxiFee } from "../sim/vehicle";
import { towFee, towTarget } from "../sim/carCrash"; // (crash) Hinaus button
import type { World } from "../types";
import type { Controls } from "./controls";
import type { CameraRig } from "./cameraRig";
import type { Net } from "../net";
import type { EventSystem } from "../events";
import type { InteriorSystem } from "../interiors";
import type { Wheels } from "./wheels";
import { EMOTES } from "./emotes";
import { feedJpeg, FrostaFeed } from "./frostafeed"; // (feed) Frostagram feed: post sheet + feed screen
import { ICON_CSS, ICONS, iconHtml } from "./phoneIcons"; // (phoneicons) app icons
import { phoneTaxiVenues } from "./phoneTaxi";
import { keysHint, namedKeys } from "../ui/wheelKeys"; // (wheelkeys) tiles 1–9, 0, then a letter from the name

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

type App = "home" | "taxi" | "friends" | "selfie" | "extra" | "feed" | "ski" | "scores" | "tours" | "cards" | "achv" | "guide"; // (guide) guide = Visit Sirkka (src/guide) // (achv) achv = Achievements (src/achievements) // (cards) cards = Bufo Album (src/cards) // (tours) tours = Overpromise Safaris (src/tours) // (scores) scores = Kunniataulu (src/scores) // (skis) ski = SkiBuddy (src/player/skiHire.ts) // (feed) feed = Frostagram's Feed tab // (profiles) extra = an app another module plugs in

const CSS = `
.ph{position:absolute;right:24px;top:50%;transform:translateY(-50%);width:300px;height:560px;max-height:92vh;display:none;flex-direction:column;box-sizing:border-box;
  border-radius:22px 22px 30px 30px;padding:12px 12px 22px;background:#1b2027;border:2px solid #2c333d;
  font:500 13px/1.35 var(--f-body);color:#1c2418;pointer-events:auto;z-index:30}
.ph.show{display:flex}
/* (phonebig) bigger phone off touch phones: Phone.fit() sets zoom, width and height inline; .short = a squatter phone on low windows (home grid in 4 columns) */
.ph.short .ph-home.many{grid-template-columns:repeat(4,1fr)}
.ph-top{display:flex;justify-content:space-between;align-items:center;padding:2px 8px 8px;font:600 13px/1 var(--f-display);letter-spacing:.06em;color:var(--muted)}
.ph-top .brand{letter-spacing:.3em;color:var(--paper)}
.ph-scr{flex:1;min-height:0;background:#c6cfb0;box-shadow:inset 0 0 0 3px #0d1014;overflow:hidden;display:flex;flex-direction:column}
.ph-head{display:flex;align-items:center;gap:8px;padding:9px 12px 6px;background:#1c2418;color:#c6cfb0;font:700 19px/1 var(--f-display);letter-spacing:.04em;text-transform:uppercase}
.ph-head button{all:unset;cursor:pointer;padding:3px 7px 1px;background:#c6cfb0;color:#1c2418;font:700 16px/1 var(--f-display)}
.ph-head button:focus-visible{outline:2px solid var(--sign)}
.ph-body{flex:1;min-height:0;overflow:auto;padding:10px;display:flex;flex-direction:column;gap:6px}
.ph-foot{padding:6px 12px 8px;font:600 11px/1.3 var(--f-display);letter-spacing:.05em;text-transform:uppercase;color:#4c5640;text-align:center}
.ph-home{display:grid;grid-template-columns:1fr 1fr;gap:10px;padding:16px 12px}
.ph-home.many{grid-template-columns:1fr 1fr 1fr;gap:2px 4px;padding:8px 6px} /* (scores) more than 6 apps: three columns, smaller tiles (achv) tighter: four rows + the footer fit the 560 px phone */
.ph-home.many .ph-app{padding:6px 2px;gap:4px}
html.touch .ph-home+.ph-foot{display:none} /* (achv) the key hints mean nothing to a finger; the grid gets the room */
.ph-home.many .ph-app i{width:48px;height:48px;font-size:31px}
.ph-home.many .ph-app b{font-size:13px;letter-spacing:.01em}
.ph-home.many .ph-app small{font-size:10px}
/* (achv) short screens (landscape phones): name only. (fix3) moved below the 48 px rules: above them the same selectors
   lost (later wins) and the icons stayed 48 px, so on a 269 px phone screen the 4th row was cut; 9-12 apps now fit */
@media (max-height:640px){.ph-home.many{padding:6px}.ph-home.many .ph-app{padding:4px 1px;gap:3px}.ph-home.many .ph-app small{display:none}.ph-home.many .ph-app b{font-size:12px;white-space:nowrap}.ph-home.many .ph-app i{width:36px;height:36px;font-size:24px;padding-top:4px}}
.ph-app{all:unset;cursor:pointer;display:flex;flex-direction:column;align-items:center;gap:5px;padding:10px 4px;text-align:center}
.ph-app:hover,.ph-app:focus-visible{background:#1c2418;color:#c6cfb0}
.ph-app i{font-style:normal;width:56px;height:56px;display:grid;place-items:center;color:#fff;font:700 36px/1 var(--f-display);padding-top:5px;box-sizing:border-box}
.ph-app i::after{content:attr(data-l)}
/* (phoneicons) SVG icon tiles (src/player/phoneIcons.ts): no letter, no padding; small in the app header; the pack badge (src/cards/nudge.ts) sits on the icon's top-right corner */
.ph-app i.pi{padding:0}.ph-app i.pi::after{content:none}
.ph-head .pi{width:24px;height:24px;margin:-2px 0 -1px}
.ph .ph-home .ph-app{position:relative}
.ph .ph-home .ph-app>.cn-badge{right:auto;top:1px;left:calc(50% + 19px)}
.ph .ph-home.many .ph-app>.cn-badge{top:-3px;left:calc(50% + 15px)}
@media (max-height:640px){.ph .ph-home.many .ph-app>.cn-badge{top:-5px;left:calc(50% + 9px)}}
.ph-app b{font:700 16px/1 var(--f-display);letter-spacing:.03em;text-transform:uppercase}
.ph-app small{font:500 10.5px/1.2 var(--f-body);opacity:.75}
.ph-card{padding:8px 10px;border:1px solid rgba(28,36,24,.35);line-height:1.35}
.ph-card.hi{background:#1c2418;color:#c6cfb0;border-color:#1c2418}
.ph-row{all:unset;box-sizing:border-box;width:100%;cursor:pointer;display:flex;align-items:center;gap:8px;padding:6px 6px;border-bottom:1px solid rgba(28,36,24,.25)}
.ph-row:hover,.ph-row:focus-visible{background:#1c2418;color:#c6cfb0}
.ph-row[disabled]{opacity:.4;cursor:default}
.ph-row>span:first-child:empty{display:none}
.ph-row .n{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.ph-row .m{opacity:.75;font-size:11.5px;white-space:nowrap}
.ph-row .ar{display:inline-block;width:16px;text-align:center;font-weight:800}
.ph-sec{font:700 12px/1 var(--f-display);letter-spacing:.12em;text-transform:uppercase;opacity:.6;margin-top:6px}
.ph-in{display:flex;gap:6px}
.ph-in input{flex:1;min-width:0;font:inherit;padding:7px 9px;border-radius:0;border:2px solid #1c2418;background:#d8dfc4;color:#1c2418;outline:none}
.ph-in input::placeholder{color:#5d6851}
.ph-btn{all:unset;cursor:pointer;padding:8px 11px 6px;background:#1c2418;color:#c6cfb0;font:700 15px/1 var(--f-display);letter-spacing:.04em;text-transform:uppercase;text-align:center}
.ph-btn:focus-visible,.ph-btn:hover{background:var(--sign);color:var(--ink)}
.ph-btn.alt{background:none;color:#1c2418;box-shadow:inset 0 0 0 2px #1c2418}
.ph-log{display:flex;flex-direction:column;gap:3px;font-size:12px}
.ph-log div{padding:4px 8px;background:rgba(28,36,24,.1);word-wrap:break-word}
.ph-log div.sys{background:none;opacity:.65;font-style:italic;padding:1px 4px}
.ph-sf{position:absolute;inset:0;display:none;pointer-events:none;z-index:29}
.ph-sf.show{display:block}
.ph-sf .vf{position:absolute;inset:18px 18px 92px;border:2px solid rgba(244,241,232,.8);box-shadow:0 0 0 9999px #0005}
.ph-sf .rec{position:absolute;left:50%;transform:translateX(-50%);top:28px;padding:5px 10px 3px;background:#c0202c;font:700 15px/1 var(--f-display);letter-spacing:.12em;color:#fff}
.ph-sf .bar{position:absolute;left:50%;bottom:16px;transform:translateX(-50%);display:flex;gap:4px;align-items:center;padding:8px 10px;background:var(--plate-solid);pointer-events:auto;font:600 12px var(--f-body);color:var(--paper);white-space:nowrap}
.ph-sf .bar button{all:unset;cursor:pointer;min-width:30px;height:34px;padding:0 6px;display:grid;place-items:center;background:rgba(244,241,232,.08);font:600 12px var(--f-body)}
.ph-sf .bar button:hover,.ph-sf .bar button:focus-visible{background:rgba(244,241,232,.22)}
.ph-sf .bar button.snap{background:var(--sign);color:var(--ink);font:700 17px/1 var(--f-display);letter-spacing:.06em;text-transform:uppercase;padding:0 14px}
.ph-sf .bar .sep{width:1px;height:24px;background:var(--rule);margin:0 3px}
.ph-sf .bar img{height:34px;border:1px solid var(--paper);display:none}
.ph-sf .flash{position:fixed;inset:0;background:#fff;opacity:0;transition:opacity .35s}
.ph-sf .hint{position:absolute;left:50%;bottom:76px;transform:translateX(-50%);font:600 12px/1 var(--f-display);letter-spacing:.08em;text-transform:uppercase;color:var(--paper);text-shadow:var(--outline)}
`;

/** (phoneicons) app -> icon id (src/player/phoneIcons.ts) for the header */
/** (taxiphone) Ruber: cancel a taxi that is coming / waiting */
const TAXI_CANCEL = `<button class="ph-btn alt ph-taxi-x" style="margin-top:5px">Cancel the taxi</button>`;
const HEAD_ICON: Partial<Record<App, string>> = {
  taxi: "taxi",
  friends: "friends",
  feed: "selfie",
  extra: "profile",
  ski: "ski",
  tours: "tours",
  cards: "cards",
  achv: "achv",
  scores: "scores",
  guide: "guide",
}; // (guide)

/** Parody photo filters for Frostagram (CSS canvas filters + a tint). */
const FILTERS: { name: string; css: string; tint: string | null }[] = [
  { name: "Kaamos", css: "saturate(1.15) contrast(1.08) brightness(1.08)", tint: "rgba(70,120,255,0.10)" },
  { name: "Revontuli", css: "saturate(1.45) contrast(1.1) brightness(1.1) hue-rotate(-12deg)", tint: "rgba(60,255,170,0.12)" },
  { name: "Sauna", css: "sepia(0.45) saturate(1.3) contrast(1.05) brightness(1.15)", tint: "rgba(255,120,40,0.12)" },
  { name: "1987", css: "grayscale(1) contrast(1.25) brightness(1.15)", tint: null },
  { name: "Raw", css: "none", tint: null },
];

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const KIND_ICON: Record<string, string> = { bar: "🍺", club: "🪩", restaurant: "🍽️", cafe: "☕", hotel: "🏨", shop: "🛒", rental: "🎿", sauna: "🧖" };
const ARROWS = ["↑", "↗", "→", "↘", "↓", "↙", "←", "↖"];
const COMPASS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];

export class Phone {
  private el: HTMLDivElement;
  private scr: HTMLDivElement;
  private clock: HTMLSpanElement;
  private sf: HTMLDivElement;
  private sfShot: HTMLImageElement;
  private sfFilter: HTMLSpanElement;
  private flash: HTMLDivElement;
  private app: App | null = null;
  /** (profiles) a 5th app plugged in from outside (the character sheet, src/profiles) */
  extraApp: { name: string; sub: string; color: string; title: string; foot: string; render: (body: HTMLElement) => void } | null = null;
  /** (skis) SkiBuddy ski delivery, the app after the profile (src/player/skiHire.ts); render runs on open (full) and twice a second */
  skiApp: { name: string; sub: string; color: string; title: string; foot: string; render: (body: HTMLElement, full: boolean) => void } | null = null;
  /** (scores) Kunniataulu leaderboards, the app after SkiBuddy (src/scores/app.ts); back / key let it handle Esc and ←/→ itself */
  scoresApp: import("../scores/app").PhoneScoresApp | null = null;
  /** (cards) Bufo Album: card collection + pack opening (src/cards); sits after Safaris, before Kunniataulu; same shape as scoresApp */
  cardsApp: import("../scores/app").PhoneScoresApp | null = null;
  /** (fix3) O with the phone closed: true = handled (the card pack offer opened the album instead) */
  onOpenKey: (() => boolean) | null = null;
  /** (achv) Achievements (src/achievements): after Bufo Album, before Kunniataulu; same shape as scoresApp */
  achvApp: import("../scores/app").PhoneScoresApp | null = null;
  /** (tours) Overpromise Safaris: book a tour, the shuttle, trip memories (src/tours/index.ts); sits before Kunniataulu; render as skiApp */
  toursApp: { name: string; sub: string; color: string; title: string; foot: string; render: (body: HTMLElement, full: boolean) => void } | null = null;
  /** (guide) Visit Sirkka, the things-to-do app (src/guide): the very last tile (after Kunniataulu); focus(id) opens at an entry */
  guideApp: (import("../scores/app").PhoneScoresApp & { focus: (id?: string | number) => void }) | null = null;
  private refreshT = 0;
  private taxiFilter = "";
  /** mirrored chat lines (from net.chat.log) */
  private chatLog: { sys: boolean; text: string }[] = [];
  // selfie
  private saved: { pitch: number; dist: number } | null = null;
  private angle = 0;
  private filter = 0;
  private wantShot = false;
  /** last snapped postcard (data URL), for tests */
  lastShot: string | null = null;
  /** download the PNG on snap (tests switch it off) */
  download = true;
  /** (social) fills the "Together" section of WhatsSnow (src/social): what everyone is doing, Go / Invite */
  together?: (el: HTMLElement) => void;
  /** (call) the Calls section of WhatsSnow (src/voice/calls.ts fills it: players to call, Do not disturb) */
  calls?: (el: HTMLElement) => void;
  /** (meetup) Ruber → Friends: taxi with a safe drop that follows them (src/social/meetup.ts); true = booked */
  meetupTaxi?: (id: number, nick: string) => boolean;
  /** (notif) src/ui/notif.ts: the home screen's list · O while a banner shows (true = handled) · an app was opened (its notifications are seen) */
  homeExtra?: (scr: HTMLElement) => void;
  notifKey?: () => boolean;
  onShow?: (app: string) => void;
  /** (frosta) what is in frame at a snap (main.ts: the forest's animalInFrame), kept with the post for achievements */
  inFrame?: () => string | null;
  /** (feed) Frostagram feed: post sheet after a snap, the Feed tab (src/player/frostafeed.ts) */
  readonly feed: FrostaFeed;
  /** (feed) last feed JPEG (data URL), for tests */
  lastFeedShot: string | null = null;

  constructor(private o: PhoneOptions) {
    if (!document.getElementById("phone-css")) {
      const st = document.createElement("style");
      st.id = "phone-css";
      st.textContent = CSS + ICON_CSS; // (phoneicons)
      document.head.append(st);
    }
    this.el = document.createElement("div");
    this.el.className = "ph";
    this.el.innerHTML = `<div class="ph-top"><span class="clk">--:--</span><span class="brand">NOKKIA</span><span>📶 ▮▮▯ 🔋 <span class="bat">12</span>%</span></div><div class="ph-scr"></div>`;
    this.clock = this.el.querySelector(".clk")!;
    this.scr = this.el.querySelector(".ph-scr")!;
    stripEmojiLive(this.el); // flat LCD look: no emoji in the phone's own screens (the selfie bar keeps its emote pictographs)
    o.hudRoot.append(this.el);
    addEventListener("resize", () => this.app && this.fit()); // (phonebig)
    // clicks inside the phone must not reach the canvas (which would re-lock the pointer)
    this.el.addEventListener("mousedown", (e) => e.stopPropagation());

    this.sf = document.createElement("div");
    this.sf.className = "ph-sf";
    const emo = EMOTES.map((d) => `<button data-emo="${d.id}" title="${esc(d.name)} (${d.id})">${d.icon}</button>`).join("");
    this.sf.innerHTML =
      `<div class="vf"></div><div class="rec">● FROSTAGRAM · selfie</div>` +
      `<div class="hint">1–8 emote · ←/→ swing · ↑/↓ tilt · wheel zoom · F filter · Space snap · G feed · Esc back</div>` + // (feed) G
      `<div class="bar"><button data-a="back" title="Back (Esc)">✕</button><span class="sep"></span>${emo}<span class="sep"></span>` +
      `<button data-a="left" title="Swing left (←)">◀</button><button data-a="right" title="Swing right (→)">▶</button>` +
      `<button data-a="filter" title="Filter (F)">🎨 <span class="fl"></span></button><span class="sep"></span>` +
      `<button data-a="feed" title="Frostagram feed (G)">Feed</button>` + // (feed)
      `<button data-a="snap" class="snap" title="Snap (Space)">Snap</button><img alt=""></div><div class="flash"></div>`;
    this.sfShot = this.sf.querySelector("img")!;
    this.sfFilter = this.sf.querySelector(".fl")!;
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
    this.sf.addEventListener("wheel", (e) => this.zoom(Math.sign(e.deltaY)), { passive: true });
    o.hudRoot.parentElement?.append(this.sf);
    this.feed = new FrostaFeed({ net: o.net, toast: o.toast, overlay: this.sf }); // (feed)

    // mirror the chat log so the WhatsSnow app shows the conversation
    new MutationObserver((recs) => {
      for (const r of recs)
        for (const n of r.addedNodes) {
          if (!(n instanceof HTMLElement)) continue;
          this.chatLog.push({ sys: !n.classList.contains("chat"), text: n.textContent ?? "" });
        }
      if (this.chatLog.length > 60) this.chatLog.splice(0, this.chatLog.length - 60);
      if (this.app === "friends") this.renderLog();
    }).observe(o.net.chat.log, { childList: true });
  }

  /** (skis) apps on the home screen */
  private appCount(): number {
    return (
      4 +
      (this.extraApp ? 1 : 0) +
      (this.skiApp ? 1 : 0) +
      (this.toursApp ? 1 : 0) +
      (this.scoresApp ? 1 : 0) +
      (this.cardsApp ? 1 : 0) +
      (this.achvApp ? 1 : 0) +
      (this.guideApp ? 1 : 0)
    ); // (scores) (tours) (cards) (achv) (guide)
  }

  /** (skis) open straight into an app (e.g. SkiBuddy from a hint) */
  openApp(app: "ski" | "taxi" | "cards"): void {
    // (fix3) cards: the pack offer opens straight into the Bufo Album
    if (app === "ski" && !this.skiApp) return;
    if (app === "cards" && !this.cardsApp) return;
    this.open(app);
  }

  /** (notif) open the phone at an app (and item) from a notification: feed (post id), scores, cards, calls (WhatsSnow) */
  openAt(app: string, item?: number | string): void {
    if (app === "guide" && this.guideApp) {
      // (guide) Visit Sirkka at an entry; the other apps it links to (tours, taxi …)
      this.guideApp.focus(item);
      return this.app ? this.show("guide") : this.open("guide");
    }
    const more: Partial<Record<string, App>> = { tours: "tours", taxi: "taxi", ski: "ski", achv: "achv" }; // (guide)
    const mo = more[app];
    if (mo && (mo === "taxi" || (mo === "tours" && this.toursApp) || (mo === "ski" && this.skiApp) || (mo === "achv" && this.achvApp)))
      return this.app ? this.show(mo) : this.open(mo); // (guide)
    if (app === "feed" && typeof item === "number") this.feed.focus(item);
    const to: App =
      app === "feed"
        ? this.o.net.client.isOnline
          ? "feed"
          : "home"
        : app === "scores" && this.scoresApp
          ? "scores"
          : app === "cards" && this.cardsApp
            ? "cards"
            : app === "calls"
              ? "friends"
              : "home";
    if (this.app) this.show(to);
    else this.open(to);
  }

  get isOpen(): boolean {
    return this.app !== null;
  }

  get selfie(): boolean {
    return this.app === "selfie";
  }

  // ------------------------------------------------------------------ open / close

  open(app: App = "home"): void {
    const s = this.o.getState();
    if (s.blackout) return this.o.toast("Your phone shows 3 % battery and a photo you don't remember taking. Later.", "bad");
    if (wx.battery <= 0 && !s.interior && s.player.mode !== "inside")
      return this.o.toast("Black screen. The phone is frozen solid. Warm it up indoors.", "bad"); // (wx)
    this.o.controls.enabled = false;
    this.o.controls.unlock();
    this.show(app);
  }

  close(): void {
    if (!this.app) return;
    if (this.app === "selfie") this.exitSelfie();
    if (this.app === "feed") this.feed.teardown(); // (feed)
    this.feed.closeSheet(false); // (feed)
    this.app = null;
    this.el.classList.remove("show");
    this.sf.classList.remove("show");
    this.o.controls.enabled = true;
    this.o.controls.lock();
  }

  private show(app: App): void {
    if (this.app === "selfie" && app !== "selfie") this.exitSelfie();
    if (this.app === "selfie" && app !== "selfie") this.feed.closeSheet(false); // (feed) leaving the camera: the snap stays private
    if (this.app === "feed") this.feed.teardown(); // (feed)
    if (app === "selfie" && !this.enterSelfie()) app = "home";
    this.app = app;
    this.el.classList.toggle("show", app !== "selfie");
    this.sf.classList.toggle("show", app === "selfie");
    this.refreshT = 0;
    if (app !== "home") this.onShow?.(app === "selfie" ? "feed" : app === "friends" ? "calls" : app); // (notif)
    this.fit(); // (phonebig)
    this.render(true);
  }

  /**
   * (phonebig) Size the phone for the window (not on touch phones: touch.ts makes it full height there). The
   * layout keeps its 300 x 560 base px and the whole device is zoomed, so text, rows and tap targets grow with it:
   * zoom = 88 % of the window height / 560, at least 1.3 (body text ~17 px on screen) and at most 1.8. On low windows
   * the height gives way (the phone gets shorter in base px, down to 420) before the zoom does. Kunniataulu and the
   * Bufo Album are "wide" (440 base px, a phablet); a short phone is 380 wide so the home grid has 4 columns.
   */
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
    const wide = this.app === "scores" || this.app === "cards";
    let w = wide ? 440 : short ? 380 : 300;
    w = Math.max(300, Math.min(w, (vw * 0.55) / z)); // the game stays visible beside it
    st.zoom = String(Math.round(z * 1000) / 1000);
    st.width = `${Math.round(w)}px`;
    st.height = `${Math.round(h)}px`;
    st.maxHeight = "none";
    this.el.classList.toggle("wide", wide);
    this.el.classList.toggle("short", short);
  }

  // ------------------------------------------------------------------ input

  /** Key down (controls.onPress). True = consumed. blocked = another overlay is open (don't open the phone). */
  onPress(code: string, e: KeyboardEvent, blocked: boolean): boolean {
    if (!this.app) {
      if (code !== "KeyO" || blocked || this.o.wheels().isOpen) return false;
      if (this.notifKey?.()) return true; // (notif) a notification banner on screen: O opens it
      if (this.onOpenKey?.()) return true; // (fix3) a pack offer on screen: O opens straight into it
      this.open();
      return true;
    }
    if (this.app === "selfie" && this.feed.sheetOpen) return (this.feed.sheetKey(code), true); // (feed) Enter post · Esc keep private
    if (code === "KeyO") return (this.close(), true);
    if (code === "Escape") {
      if (this.app === "selfie" && this.o.net.client.isOnline) return (this.show("feed"), true); // (frosta) camera → back to the feed
      if (this.app === "scores" && this.scoresApp?.back()) return true; // (scores) a board: back to the list
      if (this.app === "cards" && this.cardsApp?.back()) return true; // (cards) a set / a card: back
      if (this.app === "achv" && this.achvApp?.back()) return true; // (achv) a group: back to the list
      if (this.app === "guide" && this.guideApp?.back()) return true; // (guide) an entry: back to the list
      if (this.app === "home") this.close();
      else this.show("home");
      return true;
    }
    if (this.app === "selfie") return this.selfieKey(code);
    if (this.app === "feed" && code === "KeyC") return (this.show("selfie"), true); // (frosta) feed → camera
    if (this.app === "home") {
      // (wheelkeys) the key on each tile (renderHome): 1–9, 0 = the 10th, past that a letter (Visit Sirkka: V) (achv) (cards) (profiles) (skis) (tours) (scores)
      const ch = /^(?:Digit|Numpad)([0-9])$/.exec(code)?.[1] ?? /^Key([A-Z])$/.exec(code)?.[1];
      const n = ch ? this.homeKeys.indexOf(ch) + 1 : 0;
      if (n > 0) {
        this.launch(n);
        return true;
      }
    }
    if (this.app === "scores" && this.scoresApp?.key(code)) return (e.preventDefault(), true); // (scores) ←/→ period
    if (this.app === "cards" && this.cardsApp?.key(code)) return (e.preventDefault(), true); // (cards) ←/→ page
    if (this.app === "achv" && this.achvApp?.key(code)) return (e.preventDefault(), true); // (achv) ←/→ group
    if (code === "ArrowDown" || code === "ArrowUp") {
      this.moveFocus(code === "ArrowDown" ? 1 : -1);
      e.preventDefault();
    }
    return true; // the phone eats every other key while it's out
  }

  private moveFocus(d: number): void {
    const items = [...this.scr.querySelectorAll<HTMLElement>("button:not([disabled]),input")];
    if (!items.length) return;
    const i = items.indexOf(document.activeElement as HTMLElement);
    items[(i + d + items.length) % items.length].focus();
  }

  private launch(n: number): void {
    if (n === 1) this.show("taxi");
    else if (n === 2) this.show("friends");
    else if (n === 3)
      this.show(this.o.net.client.isOnline ? "feed" : "selfie"); // (frosta) the feed first (it needs a connection); was: always the camera
    else if (n === 5 && this.extraApp)
      this.show("extra"); // (profiles)
    else if (n === (this.extraApp ? 6 : 5) && this.skiApp)
      this.show("ski"); // (skis)
    else if (n === 5 + (this.extraApp ? 1 : 0) + (this.skiApp ? 1 : 0) && this.toursApp)
      this.show("tours"); // (tours) after SkiBuddy
    else if (n === this.appCount() && this.guideApp)
      this.show("guide"); // (guide) Visit Sirkka: the very last tile
    else if (n === this.appCount() - (this.guideApp ? 1 : 0) && this.scoresApp)
      this.show("scores"); // (scores) always the last app (guide: before Visit Sirkka)
    else if (n === 5 + (this.extraApp ? 1 : 0) + (this.skiApp ? 1 : 0) + (this.toursApp ? 1 : 0) && this.cardsApp)
      this.show("cards"); // (cards) after Safaris
    else if (n === 5 + (this.extraApp ? 1 : 0) + (this.skiApp ? 1 : 0) + (this.toursApp ? 1 : 0) + (this.cardsApp ? 1 : 0) && this.achvApp)
      this.show("achv"); // (achv) after Bufo Album
    else if (n === 4) {
      this.close();
      this.o.toggleMap(true);
    }
  }

  // ------------------------------------------------------------------ rendering

  /** Every frame, before the camera rig update. */
  update(dt: number): void {
    if (!this.app) return;
    const s = this.o.getState();
    if (s.blackout) return this.close();
    if (this.app === "selfie") {
      const m = s.player.mode;
      if (!s.interior && m !== "walk" && m !== "ski" && m !== "lift") {
        this.o.toast("Selfie over. Both hands needed for whatever this is.", "info");
        return this.show("home");
      }
      // camera in front of the face, looking back at you (the rig orbits at its yaw: player yaw + π = in front)
      const face = s.interior ? s.interior.yaw : s.player.yaw;
      this.o.rig.yaw = face + Math.PI + this.angle;
      if (!this.o.wheels().isOpen) this.o.controls.enabled = false; // the emote wheel re-enables on close
    }
    this.refreshT -= dt;
    if (this.refreshT <= 0) {
      this.refreshT = 0.5;
      this.clock.textContent = clockString(s);
      const bat = this.el.querySelector(".bat"); // (wx) the battery drains at −30 outdoors, recharges indoors
      if (bat) bat.textContent = String(Math.round(wx.battery));
      if (wx.battery <= 0 && !s.interior && s.player.mode !== "inside") {
        this.o.toast("Your phone died. −30 °C ate the battery. Warm it up indoors (in a bar, ideally).", "bad");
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
      case "ski": // (skis)
        if (this.skiApp) {
          if (full) this.skiApp.render(this.frame(this.skiApp.title, this.skiApp.foot), true);
          else {
            const b = this.scr.querySelector<HTMLElement>(".ph-body");
            if (b) this.skiApp.render(b, false);
          }
        }
        break;
      case "tours": // (tours) like SkiBuddy: full on open, refreshed twice a second
        if (this.toursApp) {
          if (full) this.toursApp.render(this.frame(this.toursApp.title, this.toursApp.foot), true);
          else {
            const b = this.scr.querySelector<HTMLElement>(".ph-body");
            if (b) this.toursApp.render(b, false);
          }
        }
        break;
      case "cards": // (cards) built once per visit, like Kunniataulu
        if (full && this.cardsApp) {
          const app = this.cardsApp;
          app.render(this.frame(app.title, app.foot));
          this.scr.querySelector<HTMLButtonElement>("[data-back]")!.onclick = () => void (app.back() || this.show("home"));
        }
        break;
      case "achv": // (achv) built once per visit, like Kunniataulu
        if (full && this.achvApp) {
          const app = this.achvApp;
          app.render(this.frame(app.title, app.foot));
          this.scr.querySelector<HTMLButtonElement>("[data-back]")!.onclick = () => void (app.back() || this.show("home"));
        }
        break;
      case "guide": // (guide) built once per visit, like Kunniataulu; the app redraws itself (an entry, back to the list)
        if (full && this.guideApp) {
          const app = this.guideApp;
          app.render(this.frame(app.title, app.foot));
          this.scr.querySelector<HTMLButtonElement>("[data-back]")!.onclick = () => void (app.back() || this.show("home"));
        }
        break;
      case "scores": // (scores) built once per visit; the app redraws itself (period tabs, a board, data arriving)
        if (full && this.scoresApp) {
          const app = this.scoresApp;
          app.render(this.frame(app.title, app.foot));
          this.scr.querySelector<HTMLButtonElement>("[data-back]")!.onclick = () => void (app.back() || this.show("home"));
        }
        break;
      case "extra": // (profiles)
        if (full && this.extraApp) this.extraApp.render(this.frame(this.extraApp.title, this.extraApp.foot));
        break;
      case "friends":
        this.renderFriends(full);
        break;
      case "feed": // (feed) built once per visit; live updates come as pushes
        if (full)
          this.feed.render(this.frame("Frostagram", "C camera · tap the heart to like · ⋯ report / hide · Esc back"), this.scr.querySelector(".ph-head")!, () =>
            this.show("selfie"),
          );
        break;
    }
  }

  private frame(title: string, foot: string): HTMLDivElement {
    const ic = this.app ? HEAD_ICON[this.app] : undefined; // (phoneicons) the app's icon next to its title
    this.scr.innerHTML = `<div class="ph-head"><button data-back title="Back (Esc)">‹</button>${ic ? iconHtml(ic) : ""}<span>${title}</span></div><div class="ph-body"></div><div class="ph-foot">${foot}</div>`;
    this.scr.querySelector<HTMLButtonElement>("[data-back]")!.onclick = () => this.show("home");
    return this.scr.querySelector(".ph-body")!;
  }

  /** (wheelkeys) the key on each home tile, in tile order */
  private homeKeys: string[] = [];

  private renderHome(): void {
    const apps: [string, string, string, string][] = [
      ["taxi", "Ruber", "taxi · Hinaus tow", "#d9a400"], // (phoneicons) first field = icon id (src/player/phoneIcons.ts)
      ["friends", "WhatsSnow", "friends · chat · ping", "#2e8b57"],
      ["selfie", "Frostagram", "feed · camera", "#d6336c"], // (feed) (frosta) feed first
      ["maps", "Moogle Maps", "map · events", "#1f5fae"],
    ];
    if (this.extraApp) apps.push(["profile", this.extraApp.name, this.extraApp.sub, this.extraApp.color]); // (profiles)
    if (this.skiApp) apps.push(["ski", this.skiApp.name, this.skiApp.sub, this.skiApp.color]); // (skis)
    if (this.toursApp) apps.push(["tours", this.toursApp.name, this.toursApp.sub, this.toursApp.color]); // (tours)
    if (this.cardsApp) apps.push(["cards", this.cardsApp.name, this.cardsApp.sub, this.cardsApp.color]); // (cards)
    if (this.achvApp) apps.push(["achv", this.achvApp.name, this.achvApp.sub, this.achvApp.color]); // (achv)
    if (this.scoresApp) apps.push(["scores", this.scoresApp.name, this.scoresApp.sub, this.scoresApp.color]); // (scores)
    if (this.guideApp) apps.push(["guide", this.guideApp.name, this.guideApp.sub, this.guideApp.color]); // (guide) last
    const keys = (this.homeKeys = namedKeys(
      apps.map((a) => a[1]),
      "OEWSAD",
    )); // (wheelkeys) O closes; E / WASD stay free
    this.scr.innerHTML =
      `<div class="ph-home${apps.length > 6 ? " many" : ""}">${apps.map(([i, n, sub, bg], k) => `<button class="ph-app" data-n="${k + 1}">${iconHtml(i, "", ICONS[i] ? undefined : bg)}<b>${keys[k] ? `${keys[k]} · ` : ""}${n}</b><small>${sub}</small></button>`).join("")}</div>` +
      `<div class="ph-foot" style="margin-top:auto">${escapeWx(wxPhoneLine())}<br>${[keysHint(Math.min(apps.length, 10)), ...keys.slice(10).filter(Boolean)].join(" · ")} open · ↑/↓ Enter · Esc / O close${wx.battery < 15 ? "<br>LOW BATTERY. It's the cold. Go inside." : ""}</div>`; // (wx) weather + tomorrow's forecast
    this.scr.querySelectorAll<HTMLButtonElement>(".ph-app").forEach((b) => (b.onclick = () => this.launch(Number(b.dataset.n))));
    this.homeExtra?.(this.scr); // (notif) the notification list under the tiles (src/ui/notif.ts)
  }

  // ---- Ruber (taxi)

  private renderTaxi(full: boolean): void {
    const s = this.o.getState();
    const p = s.player;
    const t = driveOf(s).taxi;
    const status =
      !t || t.phase === "leaving"
        ? `<div class="ph-card">📍 Pick-up: <b>right where you stand</b>.<br>Choose a drop-off below. You have <b>€${Math.round(s.stats.money)}</b>.</div>`
        : t.phase === "coming"
          ? `<div class="ph-card hi">🚕 Driver on the way to you · <b>${Math.round(Math.hypot(t.x - p.x, t.z - p.z))} m</b><br>Destination: ${esc(t.dest.name)} · €${t.fee}</div>${TAXI_CANCEL}` // (taxiphone) cancel
          : t.phase === "waiting"
            ? `<div class="ph-card hi">🚕 <b>Your taxi is here!</b> Walk up and press <b>E</b>.<br>${esc(t.dest.name)} · €${t.fee} · leaves in ${Math.max(0, Math.ceil(45 - t.t))} s</div>${TAXI_CANCEL}` // (taxiphone) cancel
            : `<div class="ph-card hi">🚕 Riding to <b>${esc(t.dest.name)}</b>. Rate your driver: ★★★★★ (mandatory)</div>`;
    if (!full) {
      const st = this.scr.querySelector(".ph-status");
      if (st && st.innerHTML !== status) st.innerHTML = status;
      return;
    }
    const body = this.frame("🚕 Ruber", "Sober, legal, boring and correct. Night surcharge after 22.");
    // (crash) Hinaus: tow + repair your damaged / overturned vehicle for a fee
    const tv = towTarget(s);
    const towing = driveOf(s).tow;
    const tow = towing
      ? `<div class="ph-card">🛻 Hinaus-Pertti is on his way (${Math.max(0, Math.ceil(towing.t))} s).</div>`
      : tv
        ? `<button class="ph-row ph-tow"><span>🛻</span><span class="n">Hinaus: tow &amp; fix the ${esc(tv.name)}${tv.flip ? " (on its roof)" : ""}</span><span class="m">€${towFee(tv)}</span></button>`
        : "";
    // (taxiphone) cancel button lives in the status block (re-rendered every refresh): one delegated listener
    const statusClick = (e: Event) => {
      if (!(e.target as HTMLElement).closest?.(".ph-taxi-x")) return;
      this.o.commands.push({ type: "drive", cmd: { a: "cancelTaxi" } });
      window.setTimeout(() => this.app === "taxi" && this.renderTaxi(true), 200);
    };
    body.innerHTML = `${tow}<div class="ph-status">${status}</div><div class="ph-in"><input type="text" placeholder="Where to? (type to filter)" maxlength="30"></div><div class="ph-list" style="display:flex;flex-direction:column;gap:5px"></div>`;
    body.querySelector(".ph-status")!.addEventListener("click", statusClick); // (taxiphone)
    const input = body.querySelector("input")!;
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

  private fillTaxiList(list: HTMLElement): void {
    const s = this.o.getState();
    const p = s.player;
    const f = this.o.world.features;
    const q = this.taxiFilter.trim().toLowerCase();
    const canRide = (p.mode === "walk" || p.mode === "ski") && !s.interior;
    const booked = !!driveOf(s).taxi;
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
    let html = canRide
      ? ""
      : `<div class="ph-card">${s.interior ? "Go outside first. Taxis don't do indoor pick-ups." : "Get out of the vehicle / off the lift first."}</div>`;
    if (booked) html += `<div class="ph-card">One taxi at a time. Patience is a Finnish virtue.</div>`;
    shown.forEach((d, i) => {
      if (d.sec !== sec) {
        sec = d.sec;
        html += `<div class="ph-sec">${sec}</div>`;
      }
      const km = Math.hypot(d.x - p.x, d.z - p.z) / 1000;
      html += `<button class="ph-row" data-i="${i}" data-destination-id="${esc(d.destinationId)}" ${canRide && !booked ? "" : "disabled"}><span>${d.icon}</span><span class="n">${esc(d.name)}</span><span class="m">${km.toFixed(1)} km · €${taxiFee(s, p.x, p.z, d.x, d.z)}</span></button>`;
    });
    if (!shown.length) html += `<div class="ph-card">Nothing called "${esc(q)}" more than 120 m away. Try walking?</div>`;
    list.innerHTML = html;
    list.querySelectorAll<HTMLButtonElement>("button[data-i]").forEach((b) => {
      b.onclick = () => {
        const d = shown[Number(b.dataset.i)];
        if (d.friendId !== undefined && this.meetupTaxi) {
          if (!this.meetupTaxi(d.friendId, d.name)) return;
        } // (meetup)
        else this.o.commands.push({ type: "drive", cmd: { a: "callTaxi", name: d.name, x: d.x, z: d.z } });
        this.refreshT = 0.15; // show "on the way" quickly
        window.setTimeout(() => this.app === "taxi" && this.renderTaxi(true), 200);
      };
    });
  }

  // ---- WhatsSnow (friends + chat + ping)

  /** Online players with a position (indoors: their venue door). */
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
    // facing bearing (0 = north = −z): forward is (−sin yaw, −cos yaw) → bearing = −yaw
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
      : `<div class="ph-card">${online ? "Nobody else online in this room. Forever alone, but with reindeer." : "Offline. Turn on “Play online” on the title screen to see friends."}</div>`;
    rows = `<div class="ph-sec">Online · ${online ? fr.length + 1 : 0}</div>` + rows;
    if (!full) {
      const tg = this.scr.querySelector<HTMLElement>(".ph-together"); // (social)
      if (tg) this.together?.(tg);
      const cl = this.scr.querySelector<HTMLElement>(".ph-calls"); // (call)
      if (cl) this.calls?.(cl);
      const el = this.scr.querySelector(".ph-friends");
      if (el && el.innerHTML !== rows) {
        el.innerHTML = rows;
        this.wireFriendRows(fr);
      }
      return;
    }
    const body = this.frame("💬 WhatsSnow", "Click a friend: taxi to them · arrow = direction from where you face");
    body.innerHTML =
      `<div class="ph-calls" style="display:flex;flex-direction:column;gap:5px"></div>` + // (call)
      `<div class="ph-together" style="display:flex;flex-direction:column;gap:5px"></div>` + // (social)
      `<div class="ph-friends" style="display:flex;flex-direction:column;gap:5px">${rows}</div>` +
      `<button class="ph-btn" data-ping>📍 Ping my location ("meet me here")</button>` +
      `<div class="ph-sec">Chat</div><div class="ph-log"></div>` +
      `<div class="ph-in"><input type="text" placeholder="${online ? "Message everyone…" : "Offline (reindeer only)"}" maxlength="140"><button class="ph-btn" data-send>Send</button></div>`;
    this.wireFriendRows(fr);
    const tg = body.querySelector<HTMLElement>(".ph-together"); // (social)
    if (tg) this.together?.(tg);
    const cl = body.querySelector<HTMLElement>(".ph-calls"); // (call)
    if (cl) this.calls?.(cl);
    body.querySelector<HTMLButtonElement>("[data-ping]")!.onclick = () => this.ping();
    const input = body.querySelector("input")!;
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
    log.innerHTML =
      this.chatLog
        .slice(-14)
        .map((l) => `<div class="${l.sys ? "sys" : ""}">${esc(l.text)}</div>`)
        .join("") || `<div class="sys">No messages yet. Say "moi".</div>`;
    const body = log.closest(".ph-body");
    if (body) body.scrollTop = body.scrollHeight;
  }

  /** "Meet me here" (the events module's ping: beacon + chat line for everyone online). */
  private ping(): void {
    const s = this.o.getState();
    this.o.events.onKey("KeyL", { shiftKey: false } as KeyboardEvent, s, this.o.commands);
  }

  /** Text inputs: keep keys away from the game; Enter = action, Esc = blur (then Esc again goes back). */
  private guardInput(input: HTMLInputElement, onEnter: () => void): void {
    input.addEventListener("keydown", (e) => {
      if (e.isComposing) return;
      if (e.key === "Escape") {
        input.blur();
        return; // let it reach the game: back / close
      }
      if (e.key === "ArrowDown" || e.key === "ArrowUp") return; // focus moves through the list
      e.stopPropagation();
      if (e.key === "Enter") {
        e.preventDefault();
        onEnter();
      }
    });
  }

  // ------------------------------------------------------------------ Frostagram (selfie)

  private enterSelfie(): boolean {
    const s = this.o.getState();
    const m = s.player.mode;
    if (!s.interior && m !== "walk" && m !== "ski" && m !== "lift") {
      this.o.toast("Not now. Selfies at the wheel are how you end up on the news.", "bad");
      return false;
    }
    if (!this.saved) this.saved = { pitch: this.o.rig.pitch, dist: this.o.rig.dist };
    this.angle = 0;
    this.o.rig.pitch = 0.08;
    this.o.rig.dist = 2.6; // selfie stick
    this.lastShot = null;
    this.sfShot.style.display = "none";
    return true;
  }

  private exitSelfie(): void {
    const s = this.o.getState();
    const r = this.o.rig;
    r.yaw = s.interior ? s.interior.yaw : s.player.yaw;
    if (this.saved) {
      r.pitch = this.saved.pitch;
      r.dist = this.saved.dist;
    }
    this.saved = null;
    this.wantShot = false;
  }

  private selfieKey(code: string): boolean {
    const m = /^(Digit|Numpad)([1-8])$/.exec(code);
    if (m) {
      this.o.wheels().start(Number(m[2]));
      return true;
    }
    if (code === "KeyY" || code === "Tab") return false; // the emote wheel still works
    if (code === "ArrowLeft" || code === "KeyA") this.selfieAct("left");
    else if (code === "ArrowRight" || code === "KeyD") this.selfieAct("right");
    else if (code === "ArrowUp" || code === "KeyW") this.o.rig.pitch = Math.min(0.9, this.o.rig.pitch + 0.08);
    else if (code === "ArrowDown" || code === "KeyS") this.o.rig.pitch = Math.max(-0.2, this.o.rig.pitch - 0.08);
    else if (code === "KeyF") this.selfieAct("filter");
    else if (code === "KeyG")
      this.selfieAct("feed"); // (feed)
    else if (code === "Space" || code === "Enter" || code === "NumpadEnter" || code === "KeyP") this.selfieAct("snap");
    return true;
  }

  private selfieAct(a: string): void {
    if (a === "back")
      this.show(this.o.net.client.isOnline ? "feed" : "home"); // (frosta) back to the feed online
    else if (a === "left") this.angle = Math.max(-1.3, this.angle - 0.2);
    else if (a === "right") this.angle = Math.min(1.3, this.angle + 0.2);
    else if (a === "filter") {
      this.filter = (this.filter + 1) % FILTERS.length;
      this.sfFilter.textContent = FILTERS[this.filter].name;
    } else if (a === "snap")
      this.wantShot = !this.feed.sheetOpen; // (feed) one pending post at a time
    else if (a === "feed") this.show("feed"); // (feed)
  }

  private zoom(dir: number): void {
    if (this.app !== "selfie") return;
    this.o.rig.dist = Math.max(2.5, Math.min(8, this.o.rig.dist * (1 + dir * 0.12)));
  }

  /** Right after the frame was rendered: copy the GL canvas into a postcard if a snap is pending. */
  afterRender(gl: HTMLCanvasElement): void {
    if (!this.wantShot || this.app !== "selfie") return;
    this.wantShot = false;
    const url = this.postcard(gl);
    this.lastShot = url;
    this.sfShot.src = url;
    this.sfShot.style.display = "block";
    this.flash.style.transition = "none";
    this.flash.style.opacity = "0.85";
    requestAnimationFrame(() => {
      this.flash.style.transition = "opacity .45s";
      this.flash.style.opacity = "0";
    });
    if (this.download) {
      const a = document.createElement("a");
      a.href = url;
      a.download = `greetings-from-levi-${Date.now()}.png`;
      a.click();
    }
    // (feed) a square JPEG of the same frame for the feed, then "Post to Frostagram / Keep private"
    const F = FILTERS[this.filter];
    const jpeg = this.feed.prompts && this.o.net.client.isOnline ? feedJpeg(gl, F.css, F.tint) : null;
    this.lastFeedShot = jpeg;
    if (jpeg) {
      const s = this.o.getState();
      let subject: string | null = null; // (frosta) what is in frame (existing detector only)
      try {
        subject = this.inFrame?.() ?? null;
      } catch {
        subject = null;
      }
      this.feed.offer(
        jpeg,
        { nick: this.o.net.id.nick, col: this.o.net.id.look[0], filter: F.name, place: this.where(), gtime: `Day ${day(s)} · ${clockString(s)}` },
        subject,
      );
    }
    this.o.toast("📸 Snapped! Saved as a postcard. 47 photos of a snowman and now this.", "good");
  }

  /** (feed) where the player is, for the feed post (same rule as the postcard's small print) */
  private where(): string {
    const s = this.o.getState();
    const p = s.player;
    return s.interior
      ? (this.o.world.features.venues.find((v) => v.id === s.interior!.id.split(":")[0])?.name ?? "somewhere warm")
      : (this.o.world.venueNear(p.x, p.z, 50)?.name ?? this.o.world.pisteAt(p.x, p.z)?.name ?? "Levi fell, Lapland");
  }

  private postcard(gl: HTMLCanvasElement): string {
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
    // card stock
    const paper = g.createLinearGradient(0, 0, W, H);
    paper.addColorStop(0, "#fbf3e1");
    paper.addColorStop(1, "#efe0c0");
    g.fillStyle = paper;
    g.fillRect(0, 0, W, H);
    // the photo, filtered
    const F = FILTERS[this.filter];
    g.save();
    g.filter = F.css;
    g.drawImage(gl, pad, pad, pw, ph);
    g.restore();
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
    // "Greetings from / LEVI" on the left, the small print in a column next to it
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
    g.fillText(`📍 ${where} · Day ${day(s)} · ${clockString(s)} · −22 °C`, col, y0 + 84);
    g.fillText(`Filter: ${F.name} · shot on a Nokkia with Frostagram`, col, y0 + 112);
    // postage stamp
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
    // a corner sticker on the photo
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
    return c.toDataURL("image/png");
  }
}
