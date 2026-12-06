/**
 * (mobile) Touch controls for phones and tablets. Only built when TOUCH (src/ui/device.ts); desktop never sees it.
 *
 * Everything goes through the same paths as the keyboard and mouse, so no game module needs to know about touch:
 *  - left thumb: floating joystick → Controls.stick (analog walk / ski steer / drive, far push = run). While a
 *    minigame owns the keyboard it presses W A S D (arrows in karaoke) instead.
 *  - right thumb: drag to look → Controls.mouseDX/DY (consumeMouse applies lookDelta: invert / sensitivity).
 *    While a minigame runs, the drag is a synthetic mousemove (their aim reads movementX/Y) and a tap is a
 *    left click on the canvas (throw / pull).
 *  - buttons dispatch synthetic KeyboardEvents (keydown on touch, keyup on release), so holds work too:
 *    hold E to brush a car, hold Space on the lift, hold F for a haymaker.
 *  - keycaps in game panels / pickers (<b>1</b> Friendly game, <b>U</b> go…) are tappable: they press that key.
 *  - overlays (menus, map, phone, help): taps are clicks; a close button sends Esc; the map pans / pinches.
 * Other modules can ask for a custom key pad with touchPad.request(owner, keys) while they own the input.
 */
import { PHONE, TOUCH } from "./device";
import { touchFullscreenEntry } from "./pwa"; // (pwa)
import { stripEmoji } from "./theme"; // (touch2)
import type { WheelSlot } from "./radialWheel"; // (touch2)
import type { Controls } from "../player/controls";
import type * as THREE from "three"; // (touch3)
import { TouchModes, DANGER, CONFIRM_MS, type TouchGuns, type TouchTag } from "./touchModes"; // (touch3) per-mode layouts, pads, world tags
import { audio } from "../audio";

export interface TouchCtx {
  /** a trip is running (not the title screen / intro) */
  playing: boolean;
  /** a menu / map / help / phone covers the game */
  overlay: boolean;
  /** the emote / equipment wheel is open */
  wheel: boolean;
  /** a minigame owns the keyboard (darts, arm wrestling, mölkky, ice fishing, karaoke) */
  game: null | "game" | "karaoke";
  /** current E / Q prompt (HTML from promptFor) */
  e: string;
  q: string;
  /** a gun is drawn: show aim */
  gun: boolean;
  /** (throw) holding something throwable: show the Throw button (hold to wind up, release to throw) */
  throw?: boolean;
  /** player mode: walk / ski / lift / drive / inside / crashed */
  mode: string;
  /** holding a shot ski: Space = drink on "now" */
  shotski?: boolean;
  /** (xc) on cross-country skis: the Jump button double-poles */
  xc?: boolean;
  /** (touch3) which minigame owns the input: darts / arm / molkky / ice / karaoke / pick (a bet picker) */
  mg?: string | null;
  /** (touch3) on a reindeer */
  ride?: boolean;
  /** (touch3) on a tour sled: "husky" (you drive it) or "seat" (sleigh / aurora sled, a passenger) */
  tour?: "husky" | "seat" | null;
  /** (touch3) driving a sled in the reindeer derby */
  derby?: boolean;
  /** (touch3) in a conga line */
  conga?: boolean;
  /** (touch3) sitting (bench outdoors, a seat indoors) */
  seated?: boolean;
  /** (touch3) the card pack opening view is up */
  pack?: boolean;
  /** (touch3) a car radio to toggle here (src/radio/api radioAvailable) */
  radio?: boolean;
}

export interface PadKey {
  code: string;
  label: string;
}

/** A module that owns the input can put its own keys on screen (replaces the default minigame pad). */
export const touchPad = {
  reqs: new Map<string, PadKey[]>(),
  rev: 0,
  request(owner: string, keys: PadKey[]): void {
    this.reqs.set(owner, keys);
    this.rev++;
  },
  release(owner: string): void {
    if (this.reqs.delete(owner)) this.rev++;
  },
};

const KEY_OF: Record<string, string> = {
  Space: " ",
  Escape: "Escape",
  Enter: "Enter",
  Tab: "Tab",
  ShiftLeft: "Shift",
  Backspace: "Backspace",
  ArrowUp: "ArrowUp",
  ArrowDown: "ArrowDown",
  ArrowLeft: "ArrowLeft",
  ArrowRight: "ArrowRight",
};
const keyOf = (code: string): string => (/^Key[A-Z]$/.test(code) ? code[3].toLowerCase() : /^Digit\d$/.test(code) ? code[5] : (KEY_OF[code] ?? code));

const held = new Set<string>();
/** Synthetic key (same listeners as a real keyboard: window / document, capture + bubble). */
export function sendKey(code: string, down: boolean): void {
  if (down) held.add(code);
  else if (!held.delete(code)) return;
  document.dispatchEvent(new KeyboardEvent(down ? "keydown" : "keyup", { code, key: keyOf(code), bubbles: true, cancelable: true }));
}
function tapKey(code: string): void {
  sendKey(code, true);
  sendKey(code, false);
}
function releaseAll(): void {
  for (const c of [...held]) sendKey(c, false);
}
function mouse(type: string, target: EventTarget, x: number, y: number, extra: Record<string, number> = {}): void {
  const ev = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0, buttons: type === "mouseup" ? 0 : 1 });
  for (const k in extra) Object.defineProperty(ev, k, { value: extra[k] }); // movementX / Y (not settable via init on Safari)
  target.dispatchEvent(ev);
}

const CSS = `
html.touch,html.touch body{overscroll-behavior:none;touch-action:none;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;-webkit-tap-highlight-color:transparent;-webkit-text-size-adjust:100%}
html.touch canvas.gl{touch-action:none}
html.touch .overlay,html.touch .menu-list,html.touch .ph,html.touch .ph *,html.touch .map-side,html.touch .ev-panel,html.touch .snd-panel{touch-action:pan-y}
html.touch button,html.touch .menu-item,html.touch .map-btn{touch-action:manipulation}
html.touch .ui{left:env(safe-area-inset-left);right:env(safe-area-inset-right);top:env(safe-area-inset-top);bottom:env(safe-area-inset-bottom)}
html.touch .hud-lock,html.touch .hud-hint,html.touch .title p[style]{display:none!important}
html.touch .menu-item{min-height:44px}
html.touch .menu-foot span:first-child{display:none}
html.touch .map-zoom button{width:44px;height:44px}
html.touch .map-btn{min-height:44px}
html.touch .snd-btn{display:none}
html.touch .snd-panel{left:50%;bottom:auto;top:calc(62px + env(safe-area-inset-top));transform:translateX(-50%);max-height:calc(100% - 76px);overflow-y:auto;z-index:75}
html.touch .snd-panel input[type=range]{width:150px;height:28px}
html.touch .snd-panel input[type=checkbox]{width:22px;height:22px}
html.touch .vc-dlg .btn{min-height:55px} /* (menuclose) voice opt-in buttons: 44 px under the phone .card zoom (.8) */
html.touch .map .legend>span:last-child{display:none}
html.tc-dup .hud-prompt{visibility:hidden}
html.tc-cov .minimap,html.tc-cov .drv-panel{visibility:hidden}
html.touch:not(.phone) .minimap{bottom:236px} /* (touch2) tablets: above the HANDS / emote buttons; (touch3) above the taller thumb arc */
html.touch:not(.phone) .minimap-zoom{bottom:422px}
html.touch:not(.phone):has(.tc:is([data-m=drive],[data-m=gun])) .minimap{bottom:276px} /* (touch3) above the small USE pill */
html.touch:not(.phone):has(.tc:is([data-m=drive],[data-m=gun])) .minimap-zoom{bottom:462px}
html.touch .bg-hud .opt,html.touch .mg .extra>div{pointer-events:auto;min-height:40px;display:flex;align-items:center;justify-content:center;gap:8px;margin:2px 0;background:rgba(244,241,232,.06)}
html.touch .bg-hud b,html.touch .mg .help b,html.touch .so-line b,html.touch .mg .extra b{pointer-events:auto}
.tc{position:fixed;left:env(safe-area-inset-left);right:env(safe-area-inset-right);top:env(safe-area-inset-top);bottom:env(safe-area-inset-bottom);z-index:70;pointer-events:none;font-family:var(--f-display);color:var(--paper);display:none}
.tc.on{display:block}
.tc .b{position:absolute;pointer-events:auto;box-sizing:border-box;display:flex;align-items:center;justify-content:center;background:var(--plate);color:var(--paper);
  font:700 15px/1 var(--f-display);letter-spacing:.06em;text-transform:uppercase;min-width:44px;height:44px;padding:3px 10px 0;white-space:nowrap;touch-action:none}
.tc .b.dn{background:var(--sign);color:var(--ink)}
.tc .b.round{border-radius:50%;padding:3px 0 0}
.tc .b .k{display:inline-block;min-width:20px;padding:2px 4px 0;margin-right:8px;box-sizing:border-box;background:var(--paper);color:var(--ink);border-radius:2px;font:700 15px/17px var(--f-display);text-align:center}
.tc .b.dn .k{background:var(--ink);color:var(--sign)}
.tc .b .t{overflow:hidden;text-overflow:ellipsis;max-width:34vw;text-transform:none;letter-spacing:0;font:600 14px/1.1 var(--f-body)}
.tc .hide{display:none!important}
.tc-jump{right:16px;bottom:16px;width:68px;height:68px!important}
.tc-f{right:96px;bottom:12px;width:54px;height:54px!important}
.tc-g{right:96px;bottom:74px;width:54px;height:54px!important}
/* (touch2) E: a fixed-size plate (icon · what it does · "hold: …"); Q is the round HANDS button */
.tc .b.tc-e{right:160px;bottom:14px;width:188px;height:54px;padding:0 10px 0 8px;justify-content:flex-start;gap:8px;background:var(--sign);color:var(--ink);border-radius:10px;text-transform:none;letter-spacing:0}
.tc .b.tc-e.dn{background:var(--paper)}
.tc-e .tx{display:flex;flex-direction:column;min-width:0;gap:2px;text-align:left}
.tc .b.tc-e .t{max-width:none;font:700 15px/1.1 var(--f-body);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tc .b.tc-e.long .t{font-size:13px;white-space:normal;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
.tc-e .h{font:500 11px/1.1 var(--f-body);opacity:.75;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tc-e .h:empty{display:none}
.tc .ic{display:grid;place-items:center;flex:none;width:28px;height:28px}
.tc .ic svg{width:100%;height:100%;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.tc .b.tc-h{right:166px;bottom:76px;width:64px;height:64px;flex-direction:column;gap:1px;padding:4px 0 0;border-radius:50%}
.tc-h .ic{width:26px;height:26px}
.tc-h .cap{font:700 10px/1 var(--f-body);text-transform:none;letter-spacing:0;max-width:56px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tc-h .cap:empty{display:none}
.tc .b.tc-emo{right:28px;bottom:98px;width:48px;height:48px;padding:0;border-radius:50%}
.tc-emo .ic{width:26px;height:26px}
.tc .b.tc-ph{right:72px;top:6px;width:48px;height:48px;padding:0;border-radius:50%} /* right: follows the money plate (placePhone) */
.tc-ph .ic{width:24px;height:24px}
/* (touch2) the HANDS / emote fan: slots in two rings up and left of the thumb; a caption says what lifting does */
.tc-fan{position:absolute;inset:0;pointer-events:none;z-index:2}
.tc-fan.tapmode{pointer-events:auto;background:rgba(8,11,15,.25)}
.tc-fan .fs{position:absolute;box-sizing:border-box;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;border-radius:50%;
  background:var(--plate-solid);color:var(--paper);box-shadow:inset 0 0 0 1.5px rgba(244,241,232,.45);transform:translate(-50%,-50%);transition:transform .06s}
.tc-fan .fs .ic{width:22px;height:22px}
.tc-fan .fs b{font:700 10px/1.05 var(--f-body);max-width:92%;text-align:center;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
.tc-fan .fs.off{opacity:.38}
.tc-fan .fs.sel{background:var(--sign);color:var(--ink);transform:translate(-50%,-50%) scale(1.12)}
.tc-fan .fs.tab{border-radius:22px;background:var(--paper);color:var(--ink)}
.tc-fan .fs.tab.sel{background:var(--sign)}
.tc-fan .cap{position:absolute;left:50%;top:10px;transform:translateX(-62%);min-width:220px;max-width:46vw;padding:8px 14px 7px;box-sizing:border-box;background:var(--plate-solid);text-align:center}
.tc-fan .cap b{display:block;font:700 19px/1.1 var(--f-display);text-transform:uppercase;color:var(--sign)}
.tc-fan .cap span{display:block;font:500 12px/1.25 var(--f-body);color:var(--paper);margin-top:3px}
/* (touch2) venue menus: a right-hand sheet, 48 px rows, drinks first and jobs / specials after a divider */
html.touch .overlay.venue-menu{justify-content:flex-end;align-items:stretch}
html.touch .venue-menu .card,html.phone .venue-menu .card{zoom:1;min-width:0;max-width:none;width:min(440px,58vw);height:100%;max-height:none;overflow:hidden;display:flex;flex-direction:column;border-top:0;border-left:6px solid var(--sign);padding:10px 14px 6px 16px}
html.touch .venue-menu h2{font-size:24px;margin:0 0 2px}
html.touch .venue-menu .line{font-size:13px;line-height:1.3;max-height:2.7em;overflow:hidden;margin:4px 0}
html.touch .venue-menu .menu-list{flex:1;min-height:0;max-height:none;overflow-y:auto}
html.touch .venue-menu .menu-item{min-height:48px;flex:none;order:1}
html.touch .venue-menu .menu-item.act{order:3}
html.touch .venue-menu .menu-item .k{display:none}
html.touch .venue-menu .tc-sep{order:2;padding:10px 8px 4px;font:600 11px/1 var(--f-display);letter-spacing:.12em;text-transform:uppercase;color:var(--muted);border-top:1px solid var(--rule)}
html.touch .venue-menu .menu-foot{margin-top:6px}
/* (touch2) phone: full size (no zoom), 44 px back button and rows, the screen scrolls */
html.touch .ph-head button{min-width:44px;min-height:44px;box-sizing:border-box;display:grid;place-items:center;font-size:24px;padding:0}
html.touch .ph-head{padding:4px 10px 4px 4px}
html.touch .ph-row{min-height:44px}
html.touch .ph-scr{overflow-y:auto}
html.touch .ph-sf .bar button{min-width:44px;height:44px}
.tc-jump.drink{background:var(--sign);color:var(--ink)}
.tc-top{position:absolute;top:10px;left:50%;transform:translateX(-50%);display:flex;gap:4px;pointer-events:none}
.tc-top .b{position:static;font-size:13px;padding:3px 9px 0}
/* (declutter) the utility row is folded into one Menu button; E / Q buttons need no keycaps on a touch screen */
.tc-top:not(.open) .b:not(.tc-menu){display:none}
.tc-top .tc-menu{min-width:58px}
.tc .b.tc-e .k,.tc .b.tc-q .k{display:none}
html.phone:not(.tc-menu-open) .net-status{display:none!important}
/* (minhud) phones: no minimap (Menu → Map) */
html.phone .minimap{display:none!important}
.tc-x{left:12px;top:12px;width:48px;height:48px!important;font-size:24px!important;background:var(--plate-solid)!important}
.tc-pad{position:absolute;right:16px;bottom:16px;display:flex;gap:8px;align-items:flex-end;pointer-events:none}
.tc-pad .b{position:static;height:56px;min-width:56px}
.tc-pad .b.big{min-width:96px;height:64px;background:var(--sign);color:var(--ink)}
.tc-pad .b.big.dn{background:var(--paper)}
.tc-stick{position:absolute;width:116px;height:116px;margin:-58px 0 0 -58px;border-radius:50%;background:rgba(17,22,28,.28);box-shadow:inset 0 0 0 2px rgba(244,241,232,.35);pointer-events:none;opacity:.55;transition:opacity .15s}
.tc-stick.act{opacity:1}
.tc-stick i{position:absolute;left:50%;top:50%;width:48px;height:48px;margin:-24px 0 0 -24px;border-radius:50%;background:var(--paper);opacity:.85}
.tc-stick.run i{background:var(--sign)}
.tc-rot{position:fixed;inset:0;z-index:200;display:none;flex-direction:column;align-items:center;justify-content:center;gap:14px;background:var(--ink);color:var(--paper);text-align:center;padding:24px;box-sizing:border-box}
.tc-rot b{font:700 34px/1 var(--f-display);text-transform:uppercase;color:var(--sign)}
.tc-rot span{font:400 15px/1.4 var(--f-body);color:var(--muted);max-width:280px}
@media (orientation:portrait){html.phone .tc-rot{display:flex}}
/* phones: smaller HUD plates (the 3D view needs the room) */
html.phone .hud-tl,html.phone .hud-tr,html.phone .hud-bl,html.phone .toasts,html.phone .minimap,html.phone .minimap-zoom,html.phone .drv-panel,
html.phone .drv-heat,html.phone .wanted,html.phone .net-chat,html.phone .net-status,html.phone .so-line,html.phone .ev-panel:not(.ev-mirror),html.phone .q-tracker,
html.phone .hud-prompt,html.phone .bg-hud,html.phone .mg,html.phone .bg-meter{zoom:.66}
html.phone .minimap{zoom:.5;right:auto;left:16px;bottom:auto;top:150px}
html.phone .net-status{right:auto;left:50%;transform:translateX(-50%);bottom:auto;top:92px}
html.phone .net-chat{bottom:auto;top:calc(100% - 330px);left:160px}
html.phone .hud-prompt{bottom:190px}
html.phone .hud-bl,html.phone .drv-panel{left:250px}
html.phone .minimap-zoom{display:none}
html.phone .rwheel.show{transform:scale(.78)}
html.phone .rwheel{transform:scale(.7)}
html.phone .card{zoom:.8;max-height:118vh;overflow:auto;min-width:0}
html.phone .map.card{zoom:1}
html.phone .title{padding:12px 16px 16px calc(5vw + env(safe-area-inset-left));justify-content:flex-start;overflow-y:auto;flex-wrap:nowrap}
html.phone .title>*{flex:none}
html.phone .pf-chars{zoom:.72}
html.phone .title h1{font-size:clamp(40px,13vh,72px)}
html.phone .title p{margin:10px 0 12px;font-size:14px}
html.phone .title .fine{display:none}
html.phone .ph{top:calc(8px + env(safe-area-inset-top));bottom:calc(8px + env(safe-area-inset-bottom));transform:none;height:auto;max-height:none;right:calc(12px + env(safe-area-inset-right))} /* (touch2) full size, was zoom .75 */
html.phone .ph .ph-top{padding-bottom:4px}
`;

// (touch2) Phone has its own button; items and emotes are the HANDS / emote fan
/** (menuclose) the Sound & settings panel (src/ui/audioSettings.ts) toggles through its speaker button, hidden on touch */
const sndOpen = (): boolean => !!document.querySelector(".snd-panel.show");
const closeSnd = (): void => document.querySelector<HTMLElement>(".snd-btn")?.click();

const UTIL: [string, string][] = [
  ["KeyM", "Map"],
  ["KeyT", "Chat"],
  ["KeyH", "?"],
  ["", "Options"], // opens the Sound & settings panel (its own button is hidden on touch)
];

/** (touch2) what main.ts hands over for the HANDS / emote fan (src/player/wheels.ts) */
export interface TouchWheels {
  touchSlots(which: "equip" | "emote"): WheelSlot[] | null;
  touchRun(which: "equip" | "emote", i: number): boolean | void; // (wheelkeys) true = a group / back: open the page again
  touchHand(): "drink" | "smoke" | "gun" | "weapon" | "skis" | "none";
  canEmoteNow(): boolean;
}
type FanPage = "equip" | "emote";

export class TouchControls {
  private el: HTMLDivElement;
  private stickEl: HTMLDivElement;
  private knob: HTMLElement;
  private top: HTMLDivElement;
  private act: HTMLDivElement;
  private pad: HTMLDivElement;
  private xBtn: HTMLDivElement;
  private eBtn: HTMLDivElement;
  private hBtn: HTMLDivElement; // (touch2) HANDS (Q): tap = the Q action, hold / slide = the equipment fan
  private emoBtn: HTMLDivElement; // (touch2) emotes (only when you could emote)
  private phBtn: HTMLDivElement; // (touch2) the phone
  private fanEl: HTMLDivElement; // (touch2)
  /** (touch2) the open fan: which page, the anchor (button centre), slots + their centres, the finger driving it */
  private fan: {
    page: FanPage;
    ax: number;
    ay: number;
    slots: WheelSlot[];
    pos: { x: number; y: number; r: number; tab?: FanPage }[];
    sel: number;
    tap: boolean;
    id: number;
    from: HTMLElement;
  } | null = null;
  private press: { id: number; x0: number; y0: number; timer: number; page: FanPage; el: HTMLElement } | null = null;
  private wordsT = 0; // (touch2) keyboard wording sweep
  private jumpLabel = "Jump"; // (touch2)
  private gBtn: HTMLDivElement;
  private tBtn: HTMLDivElement; // (throw)
  private jumpBtn: HTMLDivElement;
  private fBtn: HTMLDivElement; // (declutter) hidden at the wheel
  private menuBtn: HTMLDivElement; // (declutter)
  private menuOpen = false;
  private menuT = 0;
  private stick: { id: number; x0: number; y0: number; keys: Set<string> } | null = null;
  private looks = new Map<number, { x: number; y: number; x0: number; y0: number; t0: number; moved: boolean }>();
  private c: TouchCtx = { playing: false, overlay: false, wheel: false, game: null, e: "", q: "", gun: false, mode: "walk" };
  private padSig = "";
  /** a wheel button is "held" until the wheel closes */
  private wheelKey: string | null = null;
  private home = { x: 0, y: 0 };

  /** (touch3) per-mode layouts (src/ui/touchModes.ts) and the left thumb's own vector (before the mode filters it) */
  private m3: TouchModes;
  private stickV: { x: number; y: number; run: boolean } | null = null;
  private eDanger = false;
  private eConf = 0;

  constructor(
    private o: {
      controls: Controls;
      canvas: HTMLCanvasElement;
      ctx: () => TouchCtx;
      wheels?: TouchWheels;
      /* (touch3) */ guns?: TouchGuns;
      tags?: (n: number) => TouchTag[];
      pickTag?: (t: TouchTag) => boolean;
      indoors?: () => boolean;
      camera?: () => THREE.Camera | null;
      heightAt?: (x: number, z: number) => number;
    },
  ) {
    const st = document.createElement("style");
    st.id = "touch-css";
    st.textContent = CSS;
    document.head.append(st);
    this.el = document.createElement("div");
    this.el.className = "tc";
    this.stickEl = div("tc-stick", this.el);
    this.knob = document.createElement("i");
    this.stickEl.append(this.knob);
    this.top = div("tc-top", this.el);
    // (declutter) one Menu button; the utility row (map, phone, items…) only shows while it is open
    this.menuBtn = div("b tc-menu", this.top);
    this.menuBtn.textContent = "Menu";
    const swallow = (e: TouchEvent) => {
      e.preventDefault();
      e.stopPropagation();
    };
    this.menuBtn.addEventListener("touchstart", swallow, { passive: false });
    this.menuBtn.addEventListener("touchend", (e) => (swallow(e), this.setMenu(!this.menuOpen)), { passive: false });
    for (const [code, label] of UTIL) this.button(this.top, "", label, code, "tap");
    touchFullscreenEntry(this.top, () => this.setMenu(false)); // (pwa) Full screen / Exit full (not on iPhone Safari or the installed app)
    this.act = div("tc-act", this.el);
    this.jumpBtn = this.button(this.act, "tc-jump round", "Jump", "Space", "hold");
    this.fBtn = this.button(this.act, "tc-f round", "Hit", "KeyF", "hold");
    this.gBtn = this.button(this.act, "tc-g round", "Aim", "KeyG", "hold");
    this.tBtn = this.button(this.act, "tc-g round", "Throw", "KeyR", "hold"); // (throw) same spot as Aim (guns are never thrown)
    this.eBtn = this.button(this.act, "tc-e", "", "KeyE", "hold");
    this.eBtn.innerHTML = `<span class="ic"></span><span class="tx"><span class="t"></span><span class="h"></span></span><i class="ring"></i>`; // (touch2) (touch3) ring: hold to confirm
    // (touch2) HANDS, emote and phone buttons (their own touch handling: tap vs hold-and-slide)
    this.hBtn = div("b tc-h round", this.act);
    this.hBtn.innerHTML = `<span class="ic"></span><span class="cap"></span>`;
    this.emoBtn = div("b tc-emo round", this.act);
    this.emoBtn.innerHTML = `<span class="ic">${ICON.smile}</span>`;
    this.phBtn = div("b tc-ph round", this.act);
    this.phBtn.innerHTML = `<span class="ic">${ICON.phone}</span>`;
    this.fanEl = div("tc-fan hide", this.el);
    this.fanButton(this.hBtn, "equip");
    this.fanButton(this.emoBtn, "emote");
    this.phBtn.addEventListener("touchstart", (e) => (e.preventDefault(), e.stopPropagation(), this.phBtn.classList.add("dn")), { passive: false });
    this.phBtn.addEventListener(
      "touchend",
      (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!this.phBtn.classList.contains("dn")) return;
        this.phBtn.classList.remove("dn");
        tapKey("KeyO");
      },
      { passive: false },
    );
    this.phBtn.addEventListener("touchcancel", () => this.phBtn.classList.remove("dn"));
    this.fanEl.addEventListener("touchstart", this.onFanTap, { passive: false });
    this.fanEl.addEventListener("touchend", this.onFanTapEnd, { passive: false });
    this.pad = div("tc-pad", this.el);
    // (touch3) mode layouts: pedals, gun cluster, ride / derby buttons, minigame pads, world tags
    this.m3 = new TouchModes({
      root: this.el,
      send: sendKey,
      tap: tapKey,
      guns: o.guns,
      tags: o.tags,
      pickTag: o.pickTag,
      camera: o.camera,
      heightAt: o.heightAt,
      indoors: o.indoors,
      look: (dx, dy) => {
        const k = LOOK * this.m3.lookScale();
        this.o.controls.mouseDX += dx * k;
        this.o.controls.mouseDY += dy * k;
      },
      restick: () => this.restick(),
    });
    this.xBtn = this.button(this.el, "tc-x", "×", "Escape", "tap");
    const rot = div("tc-rot", document.body);
    rot.innerHTML = "<b>Turn sideways</b><span>Levi Simulator plays in landscape. The fell is wider than it is tall.</span>";
    document.body.append(this.el);

    const cv = o.canvas;
    cv.addEventListener("touchstart", this.onStart, { passive: false });
    cv.addEventListener("touchmove", this.onMove, { passive: false });
    cv.addEventListener("touchend", this.onEnd, { passive: false });
    cv.addEventListener("touchcancel", this.onEnd, { passive: false });
    // no page zoom / pull-to-refresh / long-press menus; iOS pinch-zoom gestures
    document.addEventListener("gesturestart", (e) => e.preventDefault());
    document.addEventListener("contextmenu", (e) => e.preventDefault());
    document.addEventListener("dblclick", (e) => e.preventDefault());
    // audio unlock: iOS wants the AudioContext resumed inside a touchend
    document.addEventListener("touchend", () => audio.start(), { capture: true, passive: true });
    document.addEventListener("touchend", this.firstTap, { capture: true, passive: true });
    // tappable keycaps (pickers, "U go · K skip") and the map (drag to pan, pinch to zoom)
    document.addEventListener("touchstart", this.onDocStart, { capture: true, passive: false });
    document.addEventListener("touchmove", this.onDocMove, { capture: true, passive: false });
    document.addEventListener("touchend", this.onDocEnd, { capture: true, passive: false });
    const lose = () => {
      this.endStick();
      this.looks.clear();
      this.m3.reset(); // (touch3) pedals, gallop, breath, pad holds
      this.cancelConfirm();
      if (this.press) clearTimeout(this.press.timer), (this.press = null);
      if (this.fan) this.closeFan();
      for (const b of this.el.querySelectorAll(".dn")) b.classList.remove("dn");
      releaseAll();
    };
    addEventListener("blur", lose);
    document.addEventListener("visibilitychange", () => document.hidden && lose());
    // (touch3) robustness: the page going away / the phone turning lose every touch (iOS sends no touchend then)
    addEventListener("pagehide", lose);
    addEventListener("orientationchange", lose);
    screen.orientation?.addEventListener?.("change", lose);
    patchTexts();
    // "Press T to chat" (net / quests lines) → touch wording
    new MutationObserver((recs) => {
      for (const r of recs)
        for (const n of r.addedNodes) {
          const el = n instanceof HTMLElement ? n : null;
          if (el && /\bT to chat\b/.test(el.textContent ?? ""))
            for (const t of textNodes(el))
              t.textContent = t.textContent!.replace(/Press T to chat/g, "Tap Chat to talk").replace(/\bT to chat\b/g, "Chat button to talk");
        }
    }).observe(document.body, { childList: true, subtree: true });
  }

  /** Once per frame (cheap: DOM only changes when the context does). */
  update(): void {
    const c = this.o.ctx();
    this.c = c;
    const on = c.playing;
    this.el.classList.toggle("on", on);
    if (!on) {
      document.documentElement.classList.remove("tc-cov");
      if (this.stick) this.endStick();
      return;
    }
    // the emote / equipment wheel was closed (slot tapped / Esc): let go of its key, give the game the input back
    if (this.wheelKey && !c.wheel) {
      sendKey(this.wheelKey, false);
      this.wheelKey = null;
    }
    if (!c.wheel && !c.overlay) this.o.controls.lock();
    const game = !!c.game || !!c.mg || touchPad.reqs.size > 0;
    const covered = c.overlay || c.wheel || !!c.pack; // (touch3) the pack opening view covers the game too
    const mode = this.m3.update(c, covered); // (touch3) data-m on .tc drives the layout (src/ui/touchModes.ts)
    show(this.top, !covered && !game);
    show(this.act, !covered && !game);
    show(this.pad, !covered && game && !this.m3.padOwned);
    show(this.xBtn, covered || sndOpen()); // (menuclose) Sound & settings is not an overlay, but × closes it too
    document.documentElement.classList.toggle("tc-cov", covered); // the (small, centred) minimap sits on menus otherwise
    show(this.stickEl, !covered);
    if (covered && this.stick) this.endStick();
    if (this.fan && (covered || game)) this.closeFan(); // (touch2)
    if (!covered && !game) {
      this.setE(c.e); // (touch2)
      this.setHands(c);
      const foot = c.mode === "walk" || c.mode === "inside";
      show(this.emoBtn, foot && !c.gun && !!this.o.wheels?.canEmoteNow()); // (touch2) only when you could emote
      show(this.gBtn, c.gun);
      show(this.tBtn, !!c.throw && !c.gun); // (throw)
      show(this.fBtn, foot || c.gun); // (declutter) nothing to punch at the wheel; (touch2) nor on skis / the lift (a gun still fires)
      // (declutter) the bottom prompt is hidden when it is only keyboard hints for things the buttons already do
      // (E, Q, Space) or that a touch screen has no key for (mouse wheel). Lines with real information stay.
      // (touch2) "Hold <b>Space</b> to …" counts too
      const pr = document.querySelector<HTMLElement>(".hud-prompt");
      const keys = new Set(["e", "q", "space", this.jumpLabel.toLowerCase()]); // (touch2) touchWords() may have renamed Space already
      const dup =
        !!pr &&
        pr.innerHTML.split(" · ").every((h) => {
          const m = /^\s*(?:Hold )?<b>(?:Hold )?([^<]+)<\/b>/i.exec(h);
          return (!!m && keys.has(m[1].trim().toLowerCase())) || /^\s*<strong>Wheel<\/strong>/i.test(h);
        });
      document.documentElement.classList.toggle("tc-dup", dup);
      const jl = c.shotski
        ? "Drink"
        : c.xc
          ? "Pole"
          : c.mode === "lift"
            ? "▶▶"
            : mode === "conga"
              ? "Kick"
              : mode === "husky"
                ? "Brake"
                : c.mode === "drive"
                  ? "Brake"
                  : "Jump"; // (touch3) Kick / Brake
      if (this.jumpBtn.textContent !== jl) this.jumpBtn.textContent = jl;
      this.jumpBtn.classList.toggle("drink", !!c.shotski);
      this.jumpLabel = jl;
    }
    const now = performance.now(); // (touch2) keyboard wording → touch wording, a few times a second
    if (now - this.wordsT > 250) {
      this.wordsT = now;
      touchWords(this.jumpLabel);
      this.venueSep();
      this.placePhone();
    }
    if (game && !this.m3.padOwned) this.buildPad(c);
    if (PHONE) this.placeMinimap();
    if (!this.stick) this.placeHome();
  }

  /** phones: the minimap hangs under the clock plate (which grows with the quest tracker) */
  private placeMinimap(): void {
    const mm = document.querySelector<HTMLElement>(".minimap");
    const tl = document.querySelector<HTMLElement>(".hud-tl");
    if (!mm || !tl) return;
    const zoom = 0.5; // html.phone .minimap{zoom}
    const ui = tl.parentElement!.getBoundingClientRect();
    const top = `${Math.round((tl.getBoundingClientRect().bottom - ui.top + 6) / zoom)}px`;
    if (mm.style.top !== top) mm.style.top = top;
  }

  // ------------------------------------------------------------------ buttons

  private button(parent: HTMLElement, cls: string, label: string, code: string, kind: "tap" | "hold" | "wheel"): HTMLDivElement {
    const b = div(`b ${cls}`, parent);
    b.textContent = label;
    b.dataset.code = code;
    const down = (e: TouchEvent) => {
      e.preventDefault();
      e.stopPropagation();
      b.classList.add("dn");
      if (b === this.eBtn && this.eDanger) return this.startConfirm(); // (touch3) cannot be taken back: hold until the ring is full
      if (kind === "hold") sendKey(code, true);
    };
    const up = (e: TouchEvent) => {
      // a touchcancel cannot be cancelled; trying logs a browser intervention
      if (e.cancelable) e.preventDefault();
      e.stopPropagation();
      if (!b.classList.contains("dn")) return;
      b.classList.remove("dn");
      if (b === this.eBtn && (this.eConf || !held.has(code))) return this.cancelConfirm(); // (touch3)
      if (kind === "hold") sendKey(code, false);
      else if (!code) document.querySelector<HTMLElement>(".snd-btn")?.click();
      else if (b === this.xBtn && !this.c.overlay && sndOpen())
        closeSnd(); // (menuclose)
      else if (kind === "tap")
        tapKey(code === "Escape" && document.querySelector(".ph.show") ? "KeyO" : code); // (touch2) × closes the phone in one tap
      else this.wheel(code);
      if (parent === this.top) this.setMenu(false); // (declutter)
    };
    b.addEventListener("touchstart", down, { passive: false });
    b.addEventListener("touchend", up, { passive: false });
    // a cancelled touch (an edge swipe, a notification) is not a finger lifted: no jump
    b.addEventListener(
      "touchcancel",
      (e) => {
        if (b === this.jumpBtn) this.o.controls.dropCharge();
        up(e);
      },
      { passive: false },
    );
    if (code === "Space" && kind === "hold") b.addEventListener("touchmove", (e) => this.slideOff(b, e), { passive: false });
    return b;
  }

  /** JUMP jumps when the finger lifts; a finger slid off the button lets go without jumping */
  private slideOff(b: HTMLDivElement, e: TouchEvent): void {
    if (b !== this.jumpBtn || !b.classList.contains("dn")) return;
    const r = b.getBoundingClientRect();
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      if (t.target !== b && !b.contains(t.target as Node)) continue;
      if (t.clientX >= r.left && t.clientX <= r.right && t.clientY >= r.top && t.clientY <= r.bottom) continue;
      b.classList.remove("dn");
      this.o.controls.dropCharge();
      sendKey("Space", false);
      return;
    }
  }

  /** (touch3) hold-to-confirm on the USE capsule: the ring fills, then E is tapped once */
  private startConfirm(): void {
    this.cancelConfirm();
    this.eBtn.classList.add("conf");
    this.eConf = window.setTimeout(() => {
      this.eConf = 0;
      this.eBtn.classList.remove("conf");
      if (this.eDanger) tapKey("KeyE");
    }, CONFIRM_MS);
  }
  private cancelConfirm(): void {
    if (this.eConf) clearTimeout(this.eConf);
    this.eConf = 0;
    this.eBtn.classList.remove("conf");
  }

  /** (declutter) open / fold the utility row; it folds itself after a few seconds */
  private setMenu(on: boolean): void {
    this.menuOpen = on;
    this.top.classList.toggle("open", on);
    this.menuBtn.textContent = on ? "×" : "Menu";
    document.documentElement.classList.toggle("tc-menu-open", on);
    clearTimeout(this.menuT);
    if (on) this.menuT = window.setTimeout(() => this.setMenu(false), 6000);
  }

  // ------------------------------------------------------------------ (touch2) E plate, HANDS, fan

  /** E: icon + what it does + the hold variant (from the same prompt HTML the HUD shows, so they never disagree). */
  private eSig = "";
  private setE(html: string): void {
    if (html === this.eSig) return;
    this.eSig = html;
    const { label, hold } = parsePrompt(html);
    show(this.eBtn, !!(label || hold));
    if (!label && !hold) return;
    // a hold-only action ("Hold E: dig out the car"): its name on the plate, "hold" underneath
    this.eBtn.querySelector(".ic")!.innerHTML = ICON[iconFor(label || hold)];
    this.eBtn.querySelector(".t")!.textContent = label || hold.charAt(0).toUpperCase() + hold.slice(1);
    // (touch3) an action that cannot be taken back (jump off, give up, steal…) asks for a hold; long labels get smaller
    // type over two lines instead of being cut off (the capsule keeps its size)
    this.eDanger = !!label && DANGER.test(label);
    if (!this.eDanger) this.cancelConfirm();
    this.eBtn.classList.toggle("danger", this.eDanger);
    this.eBtn.querySelector(".h")!.textContent = this.eDanger ? "hold to confirm" : label ? (hold ? `hold: ${hold}` : "") : "hold the button";
    const len = (label || hold).length;
    this.eBtn.classList.toggle("long", len > 22);
    this.eBtn.classList.toggle("xlong", len > 36);
  }

  /** HANDS: what you hold (icon) + a short word for the tap (the Q action). */
  private hSig = "";
  private setHands(c: TouchCtx): void {
    const { label } = parsePrompt(c.q);
    const drive = c.mode === "drive";
    const hand = drive ? "horn" : (this.o.wheels?.touchHand() ?? "none");
    // at the wheel HANDS is just the horn (hold: wipers); hidden when there is nothing to do with it
    const vis = drive ? !!label : c.mode !== "crashed";
    const sig = `${vis}|${hand}|${label}`;
    if (sig === this.hSig) return;
    this.hSig = sig;
    show(this.hBtn, vis);
    const ic: Record<string, keyof typeof ICON> = { drink: "drink", smoke: "smoke", gun: "gun", weapon: "weapon", skis: "ski", none: "hand", horn: "horn" };
    this.hBtn.querySelector(".ic")!.innerHTML = ICON[ic[hand] ?? "hand"];
    this.hBtn.querySelector(".cap")!.textContent = shortQ(label);
  }

  /** A fan button: tap = its own action, hold (or slide off) = the fan under the thumb, lift on a slot = use it. */
  private fanButton(b: HTMLDivElement, page: FanPage): void {
    b.addEventListener(
      "touchstart",
      (e) => {
        e.preventDefault();
        e.stopPropagation();
        const t = e.changedTouches[0];
        if (this.press || this.fan) return;
        b.classList.add("dn");
        if (page === "equip" && this.c.mode === "drive") return void sendKey("KeyQ", true); // the horn: a plain hold key
        this.press = {
          id: t.identifier,
          x0: t.clientX,
          y0: t.clientY,
          page,
          el: b,
          timer: window.setTimeout(() => this.openFan(page, b, t.identifier, false), HOLD_MS),
        };
      },
      { passive: false },
    );
    b.addEventListener(
      "touchmove",
      (e) => {
        e.preventDefault();
        for (const t of e.changedTouches) {
          const p = this.press;
          if (p && t.identifier === p.id && Math.hypot(t.clientX - p.x0, t.clientY - p.y0) > 14) this.openFan(p.page, b, p.id, false);
          if (this.fan && !this.fan.tap && t.identifier === this.fan.id) this.selectAt(t.clientX, t.clientY);
        }
      },
      { passive: false },
    );
    const up = (e: TouchEvent) => {
      e.preventDefault();
      e.stopPropagation();
      b.classList.remove("dn");
      if (page === "equip" && this.c.mode === "drive") return void sendKey("KeyQ", false);
      const p = this.press;
      if (p) {
        // a tap: the button's own action (HANDS: the Q action; without one, or the emote button: the fan to tap in)
        clearTimeout(p.timer);
        this.press = null;
        if (e.type === "touchcancel") return;
        if (page === "equip" && parsePrompt(this.c.q).label) tapKey("KeyQ");
        else this.openFan(page, b, -1, true);
        return;
      }
      const f = this.fan;
      if (!f || f.tap) return;
      if (e.type === "touchcancel") return this.closeFan();
      const t = e.changedTouches[0];
      this.selectAt(t.clientX, t.clientY);
      if (f.sel >= 0) this.choose(f.sel);
      else if (Math.hypot(t.clientX - f.ax, t.clientY - f.ay) < 40) {
        // held without sliding: leave the fan open to tap a slot
        f.tap = true;
        this.fanEl.classList.add("tapmode");
      } else this.closeFan();
    };
    b.addEventListener("touchend", up, { passive: false });
    b.addEventListener("touchcancel", up, { passive: false });
  }

  private openFan(page: FanPage, from: HTMLElement, id: number, tap: boolean): void {
    if (this.press) {
      clearTimeout(this.press.timer);
      this.press = null;
    }
    const slots = this.o.wheels?.touchSlots(page) ?? null;
    if (!slots) {
      from.classList.remove("dn");
      return;
    }
    const r = from.getBoundingClientRect(),
      root = this.el.getBoundingClientRect();
    const ax = r.left + r.width / 2 - root.left,
      ay = r.top + r.height / 2 - root.top;
    // the other page's tab (emotes from the equipment fan and back), when it can open now
    const other: FanPage = page === "equip" ? "emote" : "equip";
    const tab = !!this.o.wheels?.touchSlots(other) && !(page === "equip" && this.c.mode !== "walk" && this.c.mode !== "inside");
    const pos = fanLayout(slots.length, ax, ay, tab, root.width);
    if (tab) pos[pos.length - 1].tab = other;
    this.fan = { page, ax, ay, slots, pos, sel: -1, tap, id, from };
    this.fanEl.innerHTML = "";
    pos.forEach((q, i) => {
      const d = div(`fs${q.tab ? " tab" : ""}${!q.tab && slots[i]?.disabled ? " off" : ""}`, this.fanEl);
      d.style.left = `${q.x}px`;
      d.style.top = `${q.y}px`;
      d.style.width = `${q.tab ? 84 : q.r * 2}px`;
      d.style.height = `${q.tab ? 40 : q.r * 2}px`;
      if (q.tab) d.innerHTML = `<b>${q.tab === "emote" ? "Emotes ›" : "‹ Items"}</b>`;
      else (d.innerHTML = `<span class="ic">${ICON[slotIcon(slots[i].label)]}</span><b></b>`), (d.querySelector("b")!.textContent = stripEmoji(slots[i].label));
    });
    const cap = div("cap", this.fanEl);
    cap.innerHTML = `<b></b><span></span>`;
    this.fanEl.classList.remove("hide");
    this.fanEl.classList.toggle("tapmode", tap);
    this.paintFan();
  }

  /** The slot under (x, y) (client coords), or the cancel zone around the button. */
  private selectAt(x: number, y: number): void {
    const f = this.fan;
    if (!f) return;
    const root = this.el.getBoundingClientRect();
    x -= root.left;
    y -= root.top;
    let best = -1,
      bd = 1e9;
    f.pos.forEach((q, i) => {
      const d = Math.hypot(q.x - x, q.y - y);
      if (d < q.r + 16 && d < bd) (best = i), (bd = d);
    });
    if (best !== f.sel) {
      f.sel = best;
      this.paintFan();
    }
  }

  private paintFan(): void {
    const f = this.fan;
    if (!f) return;
    const els = this.fanEl.querySelectorAll<HTMLElement>(".fs");
    els.forEach((e, i) => e.classList.toggle("sel", i === f.sel));
    const q = f.sel >= 0 ? f.pos[f.sel] : null;
    const sl = q && !q.tab ? f.slots[f.sel] : null;
    const cap = this.fanEl.querySelector(".cap")!;
    const title = q?.tab ? (q.tab === "emote" ? "Emotes" : "Items") : sl ? stripEmoji(sl.label) : f.page === "emote" ? "Emotes" : "Hands";
    const sub = q?.tab
      ? "lift to switch"
      : sl
        ? sl.disabled
          ? fix(sl.sub || "not now")
          : `${sl.sub ? fix(stripEmoji(sl.sub)) + " · " : ""}${f.tap ? "tap" : "lift"} to ${f.page === "emote" ? "do it" : "use"}`
        : f.tap
          ? "tap one · tap outside to close"
          : "slide onto one · lift here to keep it open";
    cap.querySelector("b")!.textContent = title;
    cap.querySelector("span")!.textContent = sub;
  }

  private choose(i: number): void {
    const f = this.fan;
    if (!f) return;
    const q = f.pos[i];
    if (q.tab) return this.openFan(q.tab, f.from, -1, true); // switch pages, stay open to tap
    if (f.slots[i]?.disabled) {
      if (!f.tap) this.closeFan();
      return;
    }
    this.closeFan();
    if (this.o.wheels?.touchRun(f.page, i)) this.openFan(f.page, f.from, -1, true); // (wheelkeys) a group's things (or back), to tap
  }

  private closeFan(): void {
    this.fan = null;
    this.fanEl.classList.add("hide");
    this.fanEl.classList.remove("tapmode");
    this.fanEl.innerHTML = "";
    this.hBtn.classList.remove("dn");
    this.emoBtn.classList.remove("dn");
  }

  /** tap mode: a touch on a slot picks it (on release), anywhere else closes the fan */
  private fanTouch = -1;
  private onFanTap = (e: TouchEvent): void => {
    e.preventDefault();
    e.stopPropagation();
    const f = this.fan;
    if (!f || !f.tap) return;
    const t = e.changedTouches[0];
    this.selectAt(t.clientX, t.clientY);
    if (f.sel < 0) return this.closeFan();
    this.fanTouch = f.sel;
  };
  private onFanTapEnd = (e: TouchEvent): void => {
    e.preventDefault();
    e.stopPropagation();
    const f = this.fan;
    if (!f || !f.tap || this.fanTouch < 0) return;
    const t = e.changedTouches[0];
    this.selectAt(t.clientX, t.clientY);
    const i = f.sel;
    this.fanTouch = -1;
    if (i >= 0) this.choose(i);
  };

  /** the phone button sits just left of the money plate (top right; the toasts hang below it) */
  private placePhone(): void {
    const tr = document.querySelector<HTMLElement>(".hud-tr");
    const r = tr?.getBoundingClientRect(),
      root = this.el.getBoundingClientRect();
    // (touch3) never off screen: a money plate that is momentarily wide (a long line in it) leaves the button where it was
    const right = r && r.width ? Math.round(root.right - r.left + 8) : 12;
    if (right > Math.min(220, root.width * 0.4)) return;
    const v = `${right}px`;
    if (this.phBtn.style.right !== v) this.phBtn.style.right = v;
  }

  /** venue menus: a divider between the drinks and the jobs / specials (only when there are both) */
  private venueSep(): void {
    const list = document.querySelector<HTMLElement>(".venue-menu.show .menu-list");
    if (!list || list.querySelector(".tc-sep")) return;
    if (!list.querySelector(".menu-item.act") || !list.querySelector(".menu-item:not(.act)")) return;
    const d = document.createElement("div");
    d.className = "tc-sep";
    d.textContent = "More";
    list.append(d);
  }

  /** Y / I: open the wheel and keep it open until a slot is tapped (pointer "unlocked" so taps are clicks). */
  private wheel(code: string): void {
    if (this.c.wheel) return tapKey("Escape");
    this.o.controls.unlock();
    this.wheelKey = code;
    sendKey(code, true);
  }

  private buildPad(c: TouchCtx): void {
    let keys: PadKey[];
    const req = [...touchPad.reqs.values()].pop();
    if (req) keys = req;
    else if (c.game === "karaoke")
      keys = [
        { code: "ArrowLeft", label: "←" },
        { code: "ArrowDown", label: "↓" },
        { code: "ArrowUp", label: "↑" },
        { code: "ArrowRight", label: "→" },
        { code: "Escape", label: "Quit" },
      ];
    else
      keys = [
        { code: "Escape", label: "Quit" },
        { code: "Space", label: "Go" },
      ];
    const sig = `${touchPad.rev}|${keys.map((k) => k.code + k.label).join(",")}`;
    if (sig === this.padSig) return;
    this.padSig = sig;
    this.pad.innerHTML = "";
    for (const k of keys) this.button(this.pad, k.code === "Space" ? "big" : "", k.label, k.code, "hold");
  }

  // ------------------------------------------------------------------ canvas: joystick + look

  private placeHome(): void {
    const r = this.el.getBoundingClientRect();
    const x = Math.max(80, Math.min(140, r.width * 0.13));
    const y = r.height - Math.max(80, Math.min(130, r.height * 0.24));
    if (x !== this.home.x || y !== this.home.y) {
      this.home = { x, y };
      this.stickEl.style.left = `${x}px`;
      this.stickEl.style.top = `${y}px`;
    }
  }

  private onStart = (e: TouchEvent): void => {
    e.preventDefault();
    const c = this.c;
    if (c.playing && c.overlay && document.querySelector(".ph.show") && !document.querySelector(".ph-sf.show")) return void tapKey("KeyO"); // (touch2) tap outside the phone = put it away
    if (c.playing && !c.overlay && sndOpen()) return closeSnd(); // (menuclose) tap outside Sound & settings = close it
    const ae = document.activeElement; // (menuclose) tap on the game while chat has the keyboard = cancel chat (its blur closes it)
    if (c.playing && ae instanceof HTMLInputElement && ae.closest(".net-chat-in")) return void ae.blur();
    if (!c.playing || c.overlay || c.wheel) return;
    this.dropLost(e); // (touch3) touches the browser forgot to end
    const r = this.el.getBoundingClientRect();
    for (const t of e.changedTouches) {
      const x = t.clientX - r.left,
        y = t.clientY - r.top;
      // (touch3) palm rejection: a big contact patch, or a third finger on the view, is a hand resting, not a thumb
      if ((t.radiusX || 0) > PALM_R || (t.radiusY || 0) > PALM_R) continue;
      if (this.looks.size >= 2 && !(x < r.width * 0.42 && !this.stick)) continue;
      if (!this.stick && x < r.width * 0.42) {
        // floating stick: centred where the thumb lands (kept on screen)
        const cx = Math.max(60, Math.min(r.width * 0.42, x)),
          cy = Math.max(60, Math.min(r.height - 60, y));
        this.stick = { id: t.identifier, x0: cx, y0: cy, keys: new Set() };
        this.stickEl.style.left = `${cx}px`;
        this.stickEl.style.top = `${cy}px`;
        this.stickEl.classList.add("act");
        this.moveStick(x, y);
      } else this.looks.set(t.identifier, { x: t.clientX, y: t.clientY, x0: t.clientX, y0: t.clientY, t0: performance.now(), moved: false });
    }
  };

  /** (touch3) drop the stick / look touches that are no longer on the screen (a lost touchend) */
  private dropLost(e: TouchEvent): void {
    const live = new Set<number>();
    for (const t of e.touches) live.add(t.identifier);
    if (this.stick && !live.has(this.stick.id)) this.endStick();
    for (const id of [...this.looks.keys()]) if (!live.has(id)) this.looks.delete(id);
  }

  private onMove = (e: TouchEvent): void => {
    e.preventDefault();
    const r = this.el.getBoundingClientRect();
    let dx = 0,
      dy = 0;
    for (const t of e.changedTouches) {
      if (this.stick && t.identifier === this.stick.id) {
        this.moveStick(t.clientX - r.left, t.clientY - r.top);
        continue;
      }
      const l = this.looks.get(t.identifier);
      if (!l) continue;
      dx += t.clientX - l.x;
      dy += t.clientY - l.y;
      l.x = t.clientX;
      l.y = t.clientY;
      if (Math.abs(l.x - l.x0) + Math.abs(l.y - l.y0) > 10) l.moved = true;
    }
    if (!dx && !dy) return;
    if (this.c.game)
      mouse("mousemove", document, 0, 0, { movementX: dx * GAME_AIM, movementY: dy * GAME_AIM }); // minigame aim (applies lookDelta itself)
    else {
      const k = LOOK * this.m3.lookScale(); // (touch3) slower while aimed / scoped
      this.o.controls.mouseDX += dx * k;
      this.o.controls.mouseDY += dy * k;
    }
  };

  private onEnd = (e: TouchEvent): void => {
    e.preventDefault();
    for (const t of e.changedTouches) {
      if (this.stick && t.identifier === this.stick.id) {
        this.endStick();
        continue;
      }
      const l = this.looks.get(t.identifier);
      if (!l) continue;
      this.looks.delete(t.identifier);
      // a quick tap during a minigame = a left click on the canvas (throw, pull, strike)
      if (e.type === "touchend" && !l.moved && performance.now() - l.t0 < 350 && this.c.game) {
        mouse("mousedown", this.o.canvas, t.clientX, t.clientY);
        mouse("mouseup", this.o.canvas, t.clientX, t.clientY);
      }
    }
  };

  private moveStick(x: number, y: number): void {
    const s = this.stick!;
    let vx = (x - s.x0) / R,
      vy = (y - s.y0) / R;
    const raw = Math.hypot(vx, vy);
    if (raw > 1) {
      vx /= raw;
      vy /= raw;
    }
    const len = Math.min(1, raw);
    this.knob.style.transform = `translate(${vx * R}px,${vy * R}px)`;
    const run = raw > 0.92;
    this.stickEl.classList.toggle("run", run && !this.c.game && (this.m3.mode === "foot" || this.m3.mode === "ski")); // (touch3) only where the rim means "run"
    if (this.c.game || this.m3.stickKeys) {
      // (touch3) the derby sled reads keys too
      this.stickV = null;
      this.restick();
      // minigame: the stick presses direction keys
      const want = new Set<string>();
      const kar = this.c.game === "karaoke";
      if (len > 0.45) {
        if (vy < -0.5) want.add(kar ? "ArrowUp" : "KeyW");
        if (vy > 0.5) want.add(kar ? "ArrowDown" : "KeyS");
        if (vx < -0.5) want.add(kar ? "ArrowLeft" : "KeyA");
        if (vx > 0.5) want.add(kar ? "ArrowRight" : "KeyD");
      }
      for (const k of s.keys) if (!want.has(k)) sendKey(k, false);
      for (const k of want) if (!s.keys.has(k)) sendKey(k, true);
      s.keys = want;
      return;
    }
    const k = len < DEAD ? 0 : (len - DEAD) / (1 - DEAD) / len; // rescale past the dead zone
    this.stickV = { x: vx * k, y: -vy * k, run }; // (touch3) the mode filters it (drive: pedals throttle; mount: no rim gallop)
    this.restick();
  }

  /** (touch3) Controls.stick = the left thumb as the current mode wants it (pedals / gallop work without the stick too) */
  private restick(): void {
    this.o.controls.stick = this.m3.stick(this.stickV);
  }

  private endStick(): void {
    const s = this.stick;
    this.stick = null;
    this.stickV = null; // (touch3)
    this.restick();
    if (s) for (const k of s.keys) sendKey(k, false);
    this.knob.style.transform = "";
    this.stickEl.classList.remove("act", "run");
    this.home = { x: -1, y: -1 };
    this.placeHome();
  }

  // ------------------------------------------------------------------ document: keycaps + map

  private keycap: { el: HTMLElement; code: string } | null = null;
  private mapT = new Map<number, { x: number; y: number }>();
  private pinch = 0;

  private onDocStart = (e: TouchEvent): void => {
    const t = e.target as HTMLElement | null;
    if (!t?.closest) return;
    const map = t.closest(".map canvas") as HTMLCanvasElement | null;
    if (map) {
      e.preventDefault();
      for (const p of e.changedTouches) this.mapT.set(p.identifier, { x: p.clientX, y: p.clientY });
      if (this.mapT.size === 1) mouse("mousedown", map, e.changedTouches[0].clientX, e.changedTouches[0].clientY);
      else {
        mouse("mousemove", map, -9999, -9999); // cancel the drag-as-click
        this.pinch = this.pinchDist();
      }
      return;
    }
    if (t.classList.contains("venue-menu") && t.classList.contains("show")) {
      // (touch2) the dimmed game beside the venue sheet: leave
      e.preventDefault();
      tapKey("Escape");
      return;
    }
    const kc = keycapOf(t);
    if (kc) {
      e.preventDefault();
      this.keycap = kc;
      sendKey(kc.code, true);
    }
  };

  private onDocMove = (e: TouchEvent): void => {
    if (!this.mapT.size) return;
    const map = document.querySelector<HTMLCanvasElement>(".map canvas");
    if (!map) return;
    e.preventDefault();
    for (const p of e.changedTouches) if (this.mapT.has(p.identifier)) this.mapT.set(p.identifier, { x: p.clientX, y: p.clientY });
    if (this.mapT.size === 1) {
      const p = [...this.mapT.values()][0];
      mouse("mousemove", map, p.x, p.y);
    } else if (this.pinch > 0) {
      const d = this.pinchDist();
      const pts = [...this.mapT.values()];
      const cx = (pts[0].x + pts[1].x) / 2,
        cy = (pts[0].y + pts[1].y) / 2;
      const deltaY = Math.max(-200, Math.min(200, -Math.log(d / this.pinch) / 0.0025));
      if (Math.abs(deltaY) > 4) {
        map.closest(".overlay")?.dispatchEvent(new WheelEvent("wheel", { deltaY, clientX: cx, clientY: cy, bubbles: true, cancelable: true }));
        this.pinch = d;
      }
    }
  };

  private onDocEnd = (e: TouchEvent): void => {
    if (this.mapT.size) {
      const map = document.querySelector<HTMLCanvasElement>(".map canvas");
      const wasPinch = this.mapT.size > 1 || this.pinch > 0;
      for (const p of e.changedTouches) {
        const q = this.mapT.get(p.identifier);
        this.mapT.delete(p.identifier);
        if (map && !this.mapT.size && q) {
          if (wasPinch) mouse("mousemove", map, -9999, -9999); // dragged = no click on release
          mouse("mouseup", map, q.x, q.y);
          this.pinch = 0;
        }
      }
      if (e.cancelable) e.preventDefault();
      return;
    }
    if (this.keycap) {
      e.preventDefault();
      sendKey(this.keycap.code, false);
      this.keycap = null;
    }
  };

  private pinchDist(): number {
    const p = [...this.mapT.values()];
    return p.length > 1 ? Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) : 0;
  }

  /** Android: go fullscreen + landscape on the first tap (iOS Safari has no element fullscreen on phones). */
  private firstTap = (): void => {
    document.removeEventListener("touchend", this.firstTap, true);
    const d = document.documentElement as HTMLElement & { requestFullscreen?: (o?: FullscreenOptions) => Promise<void> };
    if (!PHONE || !document.fullscreenEnabled || !d.requestFullscreen || /iP(hone|ad|od)/.test(navigator.userAgent)) return;
    d.requestFullscreen({ navigationUI: "hide" })
      .then(() => (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.("landscape"))
      .catch(() => {});
  };
}

/** look: px of finger travel → "mouse" px (the rig turns 0.0025 rad per px; a thumb swipe should turn ~100°) */
const LOOK = 2.4;
const GAME_AIM = 1.2;
const R = 46;
const DEAD = 0.14;
/** (touch3) a contact patch wider than this (px radius) is a palm / the side of a hand */
const PALM_R = 38;

function textNodes(el: Node): Text[] {
  const out: Text[] = [];
  const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  for (let n = w.nextNode(); n; n = w.nextNode()) out.push(n as Text);
  return out;
}
function div(cls: string, parent: HTMLElement): HTMLDivElement {
  const d = document.createElement("div");
  d.className = cls;
  parent.append(d);
  return d;
}
function show(el: HTMLElement, on: boolean): void {
  if (el.classList.contains("hide") === on) el.classList.toggle("hide", !on);
}

// ------------------------------------------------------------------ (touch2) helpers

/** hold this long on HANDS / emote before the fan opens (sliding off the button opens it at once) */
const HOLD_MS = 260;

/** "<b>E</b>: Enter Hotel · <b>Hold E</b>: knock" → { label: "Enter Hotel", hold: "knock" } (raw labels as they are) */
function parsePrompt(html: string): { label: string; hold: string } {
  let label = "",
    hold = "";
  if (!html) return { label, hold };
  for (const part of html.split(" · ")) {
    const t = stripEmoji(part.replace(/<[^>]*>/g, ""))
      .replace(/\s+/g, " ")
      .trim();
    const m = /^Hold\s+[EQ]\s*:\s*(.*)$/i.exec(t);
    if (m) hold ||= m[1];
    else if (!label) label = t.replace(/^[EQ]\s*:\s*/, "");
  }
  return { label, hold };
}

/** the HANDS caption: one short word or two for the Q action */
function shortQ(label: string): string {
  if (!label) return "";
  if (/^put\b/i.test(label)) return "Put down";
  if (/^sip\b/i.test(label)) return "Sip";
  if (/^sling\b/i.test(label)) return "Sling";
  if (/^drag\b/i.test(label)) return "Drag";
  return label.length <= 9 ? label : label.split(" ")[0];
}

/** line icons (the HUD is emoji-free, src/ui/theme.ts stripEmoji) */
const svg = (d: string) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
const ICON = {
  door: svg('<path d="M6 21V3h12v18M3 21h18M14.5 12h.5"/>'),
  car: svg('<path d="M3 16v-4l2.2-5h13.6L21 12v4zM3 12h18"/><circle cx="7" cy="16.5" r="1.8"/><circle cx="17" cy="16.5" r="1.8"/>'),
  lift: svg('<path d="M2 4l20 3M12 5.6V11M7 11h10v4H7zM8.5 15v4M15.5 15v4"/>'),
  talk: svg('<path d="M4 5h16v11H9.5L5 20v-4H4z"/>'),
  buy: svg('<circle cx="12" cy="12" r="9"/><path d="M15.5 8.6a4.2 4.2 0 1 0 0 6.8M7 11h6.5M7 13.5h6.5"/>'),
  seat: svg('<path d="M7 3v9h10V3M5 12h14M7 12v9M17 12v9"/>'),
  hand: svg(
    '<path d="M8 13V6a1.5 1.5 0 0 1 3 0v5V4.5a1.5 1.5 0 0 1 3 0V11V6a1.5 1.5 0 0 1 3 0v8.5c0 3.8-2.4 6.5-5.8 6.5-2.4 0-3.8-1.2-5-3.2L4.3 14a1.5 1.5 0 0 1 2.6-1.5z"/>',
  ),
  drink: svg('<path d="M6 3h12l-1.6 17.5H7.6zM6.5 8.5h11"/>'),
  smoke: svg('<path d="M2.5 15h15v3h-15zM20 15v3M19.5 12c0-2-2-2-2-4s2-2 2-4"/>'),
  ski: svg('<path d="M5 21L18 3M10 21L21 6"/><path d="M3.5 18.5l3 1M8.5 18.5l3 1"/>'),
  gun: svg('<circle cx="12" cy="12" r="7"/><path d="M12 2v5M12 17v5M2 12h5M17 12h5"/>'),
  weapon: svg('<path d="M4.5 19.5l9.5-9.5M14 10l4.5-6.5 2 2L14 10M3 21l2-2"/>'),
  phone: svg('<rect x="7" y="2.5" width="10" height="19" rx="2"/><path d="M11 18h2"/>'),
  smile: svg('<circle cx="12" cy="12" r="9"/><path d="M8 14c1 2 2.4 3 4 3s3-1 4-3M9 9.5h.01M15 9.5h.01"/>'),
  fish: svg('<path d="M14 2v12a4.5 4.5 0 1 1-9 0V12M14 2l3 2.5"/>'),
  game: svg('<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1"/>'),
  down: svg('<path d="M12 3v13M6.5 10.5L12 16l5.5-5.5M4 21h16"/>'),
  sled: svg('<path d="M3 15h14a4 4 0 0 0 4-4M6.5 15v3M14 15v3M2.5 18h16.5"/>'),
  ball: svg('<circle cx="12" cy="13" r="7"/><path d="M8 11c1-1.5 2.5-2 4-2"/>'),
  horn: svg('<path d="M3 10v4h3l7 4.5v-13L6 10zM16.5 9a4 4 0 0 1 0 6M19 6.5a7.5 7.5 0 0 1 0 11"/>'),
  dot: svg('<circle cx="12" cy="12" r="4"/>'),
};
type IconName = keyof typeof ICON;
const E_ICONS: [RegExp, IconName][] = [
  [/\b(jump off|let go|get off|stand up|bail out|step down)\b/, "down"], // (touch3) get off / stand up too
  [/\b(get in|get out|drive|hop in|steal|ride along|taxi|take the wheel|bonnet|brush)\b/, "car"],
  [/\b(ride|lift|gondola|chairlift|board)\b/, "lift"],
  [/\b(enter|go in|go inside|walk in|knock|leave|exit|go out|head out|door)\b/, "door"],
  [/\b(order|buy|rent|pay|book|sell|tip|hire)\b/, "buy"],
  [/\b(talk|chat|ask|greet|say|join)\b/, "talk"],
  [/\b(sit|seat|bench|stool|sauna)\b/, "seat"],
  [/\b(drill|fish|jig|pilkki|hole)\b/, "fish"],
  [/\b(dart|darts|play|game|bet|race|wrestle|karaoke|sing|mölkky|slalom)\b/, "game"],
  [/\b(drink|sip|kippis|shot|beer)\b/, "drink"],
  [/\b(ski|skis)\b/, "ski"],
  [/\b(pick up|take|grab|scoop|collect|carry)\b/, "hand"],
];
function iconFor(label: string): IconName {
  const l = label.toLowerCase();
  for (const [re, n] of E_ICONS) if (re.test(l)) return n;
  return "dot";
}
function slotIcon(label: string): IconName {
  const l = label.toLowerCase();
  if (/snowball/.test(l)) return "ball";
  if (/phone/.test(l)) return "phone";
  if (/butt|get up/.test(l)) return "sled";
  if (/skis in the snow|pick up skis/.test(l)) return "down";
  if (/skis?/.test(l)) return "ski";
  if (/hands free/.test(l)) return "hand";
  if (/smoke|light up|drag/.test(l)) return "smoke";
  if (/drink|sip|glass/.test(l)) return "drink";
  if (/rifle|shotgun|pistol|flare|gun/.test(l)) return "gun";
  if (/weapon|throw|put the/.test(l)) return "weapon";
  return "smile";
}

/**
 * Fan slot centres (inside the .tc layer): up to 4 slots in one ring, more in two (inner / outer), from just left of
 * the anchor round to just right of straight up; the optional page tab goes last, past the outer ring's end.
 */
function fanLayout(n: number, ax: number, ay: number, tab: boolean, w: number): { x: number; y: number; r: number; tab?: FanPage }[] {
  const out: { x: number; y: number; r: number; tab?: FanPage }[] = [];
  const inner = n <= 4 ? n : Math.ceil(n / 2),
    outer = n - inner;
  // (touch3) down-left … up-left (screen y grows down): was 0.98π … 1.52π, whose top slot sat by the phone button now
  // that HANDS is further right; the same spread, turned down a little
  const a0 = Math.PI * 0.86,
    a1 = Math.PI * 1.4;
  const ring = (k: number, R: number, r: number) => {
    for (let i = 0; i < k; i++) {
      const a = k === 1 ? (a0 + a1) / 2 : a0 + ((a1 - a0) * i) / (k - 1);
      out.push({ x: ax + Math.cos(a) * R, y: Math.max(r + 58, ay + Math.sin(a) * R), r }); // (touch3) below the top row
    }
  };
  const Ri = inner > 4 ? 124 : 108;
  ring(inner, Ri, inner > 4 ? 25 : 27);
  if (outer) ring(outer, Ri + 78, 30);
  if (tab) {
    // (touch3) the page tab just above the button, right of the rings' top (was further up, by the phone button)
    out.push({ x: Math.min(w - 48, ax + 40), y: Math.max(84, ay - Ri - 10), r: 24 });
  }
  return out;
}

/**
 * Keyboard words → touch words in the HUD (toasts, the bottom prompt, phone footers). Pure key-hint toasts
 * ("W pole · A/D carve · S plough · Space jump") are hidden; key-hint parts of footers are dropped.
 */
const KEYTOK = String.raw`(?:[A-Z]|[A-Z]\/[A-Z]|Space|SPACE|Shift|SHIFT|Esc|ESC|Enter|ENTER|Tab|TAB|LMB|RMB|Click|CLICK|\d+(?:[–-]\d+)?|[←→↑↓]|↑\/↓|←\/→)`;
const KEYHINT = new RegExp(String.raw`^(?:Hold |HOLD )?${KEYTOK}(?:\s*(?:\/|or)\s*${KEYTOK})*:?\s+\S`);
function fix(t: string): string {
  return t
    .replace(/Shift\+LMB: throw/g, "THROW: throw")
    .replace(/\bLMB: throw/g, "THROW: throw")
    .replace(/with LMB\b/g, "with the HIT button")
    .replace(/\bLMB\b/g, "HIT")
    .replace(/\bRMB aim\b/g, "AIM to aim")
    .replace(/\bRMB\b/g, "AIM")
    .replace(/\bClick\b/g, "Tap")
    .replace(/\bclick\b/g, "tap");
}
function touchWords(jump: string): void {
  for (const el of document.querySelectorAll<HTMLElement>(".toast, .hud-prompt, .ph-foot, .so-line")) {
    const txt = el.textContent ?? "";
    if (el.classList.contains("toast")) {
      const segs = txt.split(" · ");
      if (segs.length > 1 && segs.every((x) => KEYHINT.test(x.trim()))) {
        el.style.display = "none";
        continue;
      }
    }
    if (!/LMB|RMB|[Cc]lick|Space|SPACE|·/.test(txt)) continue;
    for (const b of el.querySelectorAll("b")) if (/^space$/i.test(b.textContent ?? "") && b.textContent !== jump) b.textContent = jump;
    for (const n of textNodes(el)) {
      let v = n.nodeValue ?? "";
      if (el.classList.contains("ph-foot") && v.includes(" · ")) {
        const keep = v.split(" · ").filter((x) => !KEYHINT.test(x.trim()));
        v = keep.join(" · ");
      } else if (el.classList.contains("ph-foot") && KEYHINT.test(v.trim()) && v.length < 24) v = "";
      v = fix(v);
      if (v !== n.nodeValue) n.nodeValue = v;
    }
  }
}

/** a tapped keycap in a game panel / picker / suggestion line → its key code */
function keycapOf(t: HTMLElement): { el: HTMLElement; code: string } | null {
  const row = t.closest<HTMLElement>(".bg-hud .opt, .mg .extra > div");
  const cap = row ? row.querySelector("b") : t.closest<HTMLElement>(".bg-hud b, .mg .help b, .mg .extra b, .so-line b");
  if (!cap) return null;
  const k = (cap.textContent ?? "").trim();
  let code: string | null = null;
  if (/^[1-9]$/.test(k)) code = `Digit${k}`;
  else if (/^[A-Z]$/i.test(k)) code = `Key${k.toUpperCase()}`;
  else if (/^space$/i.test(k)) code = "Space";
  else if (/^esc$/i.test(k)) code = "Escape";
  else if (/^enter$/i.test(k)) code = "Enter";
  return code ? { el: row ?? cap, code } : null;
}

/** Touch wording for the title and the help card. */
function patchTexts(): void {
  const b = document.querySelector<HTMLElement>(".title [data-a=new]:only-child");
  if (b && /click/i.test(b.textContent ?? "")) b.textContent = "Tap to start";
  const tbl = document.querySelector<HTMLElement>(".overlay.help table");
  if (tbl) {
    // (helptrim) controls only; anything situational is on the buttons themselves
    const rows: [string, string][] = [
      ["Left thumb", "Move · push to the rim to run"],
      ["Right thumb", "Drag to look around"],
      ["Jump", "Jump (Pole / Kick / Brake when that is what it does)"],
      ["Yellow button", 'Says what it does right now · "hold:" for the second action · a red ring = hold to confirm'],
      ["Hands", "Tap: use what you hold · hold and slide: items and emotes"],
      ["Labels in the world", "Tap one to use that thing"],
      ["Car / snowmobile", "Stick steers · Gas and Brake pedals (hold Brake to reverse)"],
      ["Gun", "Aim toggles · Fire shoots, drag from it to aim · Reload, scope, hold breath"],
      ["Menu", "Map, chat, help, options · the phone has its own button"],
    ];
    tbl.innerHTML = rows.map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join("");
  }
  const foot = document.querySelector<HTMLElement>(".overlay.help .menu-foot span:last-child");
  if (foot) foot.textContent = "Tap to close";
  // settings: "mouse" rows steer the touch look too
  for (const l of document.querySelectorAll<HTMLElement>(".snd-panel label"))
    for (const n of l.childNodes) if (n.nodeType === 3 && /mouse/i.test(n.textContent ?? "")) n.textContent = n.textContent!.replace(/mouse/i, "look");
}

export { TOUCH };
