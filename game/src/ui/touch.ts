import { keyCodeOf } from "../social/keyHint";
import { ARC_CSS, MENU_ICON } from "./touchArc";
import { SKIS_OFF, skisPillLabel, skisPillShown } from "./skisPill";
import { equipShown } from "../equip/slot";
import { PromptHider } from "./promptDup";
import { PHONE, TOUCH } from "./device";
import { MENU } from "../menu/names";
import { radioVolume, toggleRadio } from "../radio/api";
import { QUIET_CSS, QUIET_MODES, TaskFold } from "./hudQuiet";
import { closePopCard } from "./popCard";
import { touchFullscreenEntry } from "./pwa";
import { buttonNote, parsePrompt } from "./parsePrompt";
import { TouchWords } from "./touchWords";
import type { Controls } from "../player/controls";
import type * as THREE from "three";
import { TouchModes, DANGER, driveActionOf, CONFIRM_MS, type TouchGuns, type TouchTag } from "./touchModes";
import { audio } from "../audio";
import type { TouchCtx } from "./touchTypes";
export type { TouchCtx } from "./touchTypes";

export interface PadKey {
  code: string;
  label: string;
}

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
  for (const k in extra) Object.defineProperty(ev, k, { value: extra[k] });
  target.dispatchEvent(ev);
}

const CSS = `
html.touch,html.touch body{overscroll-behavior:none;touch-action:none;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none;-webkit-tap-highlight-color:transparent;-webkit-text-size-adjust:100%}
html.touch canvas.gl{touch-action:none}
html.touch .overlay,html.touch .ph,html.touch .ph *,html.touch .map-side,html.touch .ev-panel,html.touch .snd-panel,html.touch .snd-body{touch-action:pan-y}
html.touch button,html.touch .map-btn{touch-action:manipulation}
html.touch .ui{left:env(safe-area-inset-left);right:env(safe-area-inset-right);top:env(safe-area-inset-top);bottom:env(safe-area-inset-bottom)}
html.touch .hud-lock,html.touch .hud-hint{display:none!important}
html.touch .menu-foot span:first-child{display:none}
html.touch .map-zoom button{width:44px;height:44px}
html.touch .map-btn{min-height:44px}
html.touch .snd-btn{display:none}
html.phone:has(.today.show) .tc-e .tx{visibility:hidden}
html.touch .snd-panel{left:50%;top:calc(8px + env(safe-area-inset-top));transform:translateX(-50%);width:min(420px,calc(100% - 24px));max-height:min(460px,calc(100% - 16px - env(safe-area-inset-top) - env(safe-area-inset-bottom)));z-index:75}
html.touch .snd-panel .snd-x{min-width:44px;height:44px;margin:-12px -14px -10px auto;font-size:26px}
html.touch .snd-panel .snd-tabs button{min-height:44px;font-size:15px}
html.phone:has(.snd-panel.show) .minimap{visibility:hidden}
html.touch .snd-panel input[type=range]{width:150px;height:28px}
html.touch .snd-panel input[type=checkbox]{width:22px;height:22px}
html.touch .snd-panel label{min-height:40px;margin:0}
html.touch .snd-panel select{min-height:36px;width:190px;font-size:14px}
html.touch .vc-dlg .btn{min-height:55px} /* voice opt-in buttons: 44 px under the phone .card zoom (.8) */
html.touch .map .legend>span:last-child{display:none}
html.tc-dup .hud-prompt{visibility:hidden}
html.tc-cov .minimap,html.tc-cov .drv-panel{visibility:hidden}
html.touch:not(.phone) .minimap{bottom:236px} /* tablets: above the HANDS / emote buttons; (touch3) above the taller thumb arc */
html.touch:not(.phone) .minimap-zoom{bottom:422px}
html.touch:not(.phone):has(.tc:is([data-m=drive],[data-m=gun])) .minimap{bottom:276px} /* above the small USE pill */
html.touch:not(.phone):has(.tc:is([data-m=drive],[data-m=gun])) .minimap-zoom{bottom:462px}
html.touch .bg-hud .opt,html.touch .mg .extra>div{pointer-events:auto;min-height:40px;display:flex;align-items:center;justify-content:center;gap:8px;margin:2px 0;background:rgba(255,255,255,.06)}
html.touch .bg-hud b,html.touch .mg .help b,html.touch .so-line b,html.touch .mg .extra b{pointer-events:auto}
.tc{position:fixed;left:env(safe-area-inset-left);right:env(safe-area-inset-right);top:env(safe-area-inset-top);bottom:env(safe-area-inset-bottom);z-index:70;pointer-events:none;font-family:var(--f-display);color:var(--paper);display:none}
.tc.on{display:block}
.tc .b{position:absolute;pointer-events:auto;box-sizing:border-box;display:flex;align-items:center;justify-content:center;background:var(--plate);color:var(--paper);
  font:600 15px/1 var(--f-display);letter-spacing:.06em;text-transform:uppercase;min-width:44px;height:44px;padding:3px 10px 0;border-radius:var(--r);white-space:nowrap;touch-action:none}
.tc .b *{pointer-events:none} /* a finger on an icon that is swapped mid-press would never send its touchend to the button */
.tc .b.dn{background:var(--sign);color:var(--ink)}
.tc .b.round{border-radius:50%;padding:3px 0 0}
.tc .b .k{display:inline-block;min-width:20px;padding:2px 4px 0;margin-right:8px;box-sizing:border-box;background:var(--paper);color:var(--ink);border-radius:2px;font:600 15px/17px var(--f-display);text-align:center}
.tc .b.dn .k{background:var(--ink);color:var(--sign)}
.tc .b .t{overflow:hidden;padding-bottom:.1em;margin-bottom:-.1em;text-overflow:ellipsis;max-width:34vw;text-transform:none;letter-spacing:0;font:600 14px/1.1 var(--f-body)}
.tc .hide{display:none!important}
.tc-g{right:96px;bottom:74px;width:54px;height:54px!important}
.tc-c{right:356px;bottom:14px;height:44px!important;font-size:13px!important} /* skis pill, left of the USE plate */
/* E: a fixed-size plate (icon · what it does · "hold: …"); Q is the round HANDS button */
.tc .b.tc-e{justify-content:flex-start;gap:8px;background:var(--sign);color:var(--ink);border-radius:10px;text-transform:none;letter-spacing:0}
.tc .b.tc-e.dn{background:var(--paper)}
.tc-e .tx{display:flex;flex-direction:column;min-width:0;gap:2px;text-align:left}
.tc .b.tc-e .t{max-width:none;font:700 15px/1.1 var(--f-body);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tc .b.tc-e.long .t{font-size:13px;white-space:normal;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
.tc-e .h{font:500 11px/1.1 var(--f-body);opacity:.75;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tc-e .h:empty{display:none}
.tc .ic{display:grid;place-items:center;flex:none;width:28px;height:28px}
.tc .ic svg{width:100%;height:100%;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.tc .b.tc-h{flex-direction:column;gap:1px;padding:4px 0 0;border-radius:50%}
.tc-h .ic{width:26px;height:26px}
.tc-h .cap{font:700 11px/1 var(--f-body);padding-bottom:.15em;margin-bottom:-.15em;text-transform:none;letter-spacing:0;max-width:56px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tc-h .cap:empty{display:none}
.tc .b.tc-emo{width:48px;height:48px;padding:0;border-radius:50%}
.tc-emo .ic{width:26px;height:26px}
.tc .b.tc-ph{right:72px;top:6px;width:48px;height:48px;padding:0;border-radius:50%} /* right: follows the money plate (placePhone) */
.tc-ph .ic{width:24px;height:24px}
.tc .b.tc-items{right:160px;top:6px;width:48px;height:48px;padding:0;border-radius:50%} /* right: placePhone */
.tc-items .ic{width:24px;height:24px}
.tc:is([data-m=derby],[data-m=conga]) .tc-items{display:none!important}
/* phone: full size (no zoom), 44 px back button and rows, the screen scrolls */
html.touch .ph-head button{min-width:44px;min-height:44px;box-sizing:border-box;display:grid;place-items:center;font-size:24px;padding:0}
html.touch .ph-head{padding:4px 10px 4px 4px}
html.touch .ph .ph-in :is(input,button){min-height:40px;box-sizing:border-box}
html.touch .ph :is(.pf-sheet .rw :is(button,input),.nt-list button,.ph-tg .ph-btn){box-sizing:border-box;min-width:44px;min-height:40px}
html.touch .ph :is(.pf-sheet .rw button,.ph-tg .ph-btn){display:inline-flex;align-items:center;justify-content:center;padding:0 11px}
html.touch .ph .ph-row input[type=checkbox]{width:22px;height:22px}
html.touch .ph-row{min-height:44px}
html.touch .vc-pip .ln button{width:40px;height:40px;border-radius:50%;font-size:16px}
html.phone .vc-pip{transform:none}
html.touch .ph-scr{overflow-y:auto}
html.touch .ph-sf .bar button{min-width:44px;height:44px}
.tc-jump.drink{background:var(--sign);color:var(--ink)}
.tc-top{position:absolute;top:10px;left:50%;transform:translateX(-50%);display:flex;gap:4px;pointer-events:none}
.tc-top .b{position:static;font-size:13px;padding:3px 9px 0}
/* the utility row is folded into one Menu button; E / Q buttons need no keycaps on a touch screen */
.tc-top:not(.open) .b:not(.tc-menu){display:none}
.tc-top .tc-menu{min-width:58px}
.tc .b.tc-e .k,.tc .b.tc-q .k{display:none}
html.touch:not(.tc-menu-open) .net-status{display:none!important}
/* phones: no minimap (Menu → Map) */
html.phone .minimap{display:none!important}
/* phones: the close X takes the top-left corner while a screen covers the game, so the clock and quest card step aside;
   an open Menu list sits where toasts appear; the gun plates move off the top-right buttons to above the aim buttons */
html.tc-cov .hud-tl,html.phone.tc-cov :is(.drv-heat,.hud-bl){visibility:hidden}
html.phone:has(.ph-sf.show:not(.sheetonly)) :is(.hud-tr,.tc-stick:not(.act)){visibility:hidden}
html.tc-menu-open .ui .toasts,html.tc-menu-open .nt-ban{visibility:hidden}
html.phone.touch .gun-ammo{right:calc(240px + env(safe-area-inset-right));bottom:96px}
html.phone.touch .hunt-lic{right:calc(240px + env(safe-area-inset-right));bottom:132px}
.tc[data-m=gun] .tc-h .cap{display:none} /* the caption would read "Fire", a second FIRE next to the real one */
.tc-x{left:12px;top:12px;width:48px;height:48px!important;font-size:24px!important;background:var(--plate-solid)!important}
.tc-pad{position:absolute;right:16px;bottom:16px;display:flex;gap:8px;align-items:flex-end;pointer-events:none}
.tc-pad .b{position:static;height:56px;min-width:56px}
.tc-pad .b.big{min-width:96px;height:64px;background:var(--sign);color:var(--ink)}
.tc-pad .b.big.dn{background:var(--paper)}
.tc-stick{position:absolute;width:116px;height:116px;margin:-58px 0 0 -58px;border-radius:50%;background:rgba(35,42,51,.28);box-shadow:inset 0 0 0 2px rgba(255,255,255,.35);pointer-events:none;opacity:.55;transition:opacity .15s}
.tc-stick.act{opacity:1}
.tc-stick i{position:absolute;left:50%;top:50%;width:48px;height:48px;margin:-24px 0 0 -24px;border-radius:50%;background:var(--paper);opacity:.85}
.tc-stick.run i{background:var(--sign)}
.tc-rot{position:fixed;inset:0;z-index:200;display:none;flex-direction:column;align-items:center;justify-content:center;gap:14px;background:var(--ink);color:var(--paper);text-align:center;padding:24px;box-sizing:border-box}
.tc-rot b{font:600 34px/1 var(--f-display);color:var(--sign)}
.tc-rot span{font:400 15px/1.4 var(--f-body);color:var(--muted);max-width:280px}
@media (orientation:portrait){html.phone .tc-rot{display:flex}}
/* phones: smaller HUD plates (the 3D view needs the room) */
html.phone .hud-tl,html.phone .hud-tr,html.phone .hud-bl,html.phone .toasts,html.phone .minimap,html.phone .minimap-zoom,html.phone .drv-panel,
html.phone .wanted,html.phone .net-chat,html.phone .net-status,html.phone .so-line,html.phone .ev-panel:not(.ev-mirror),html.phone .q-tracker,
html.phone .hud-prompt,html.phone .bg-hud,html.phone .mg,html.phone .bg-meter{zoom:.66}
/* minigame panels: top left beside Quit, clear of the left stick */
html.phone .mg{left:200px;top:10px;max-width:440px}
html.phone .drv-heat{top:8px;font-size:12px;padding:6px 8px 4px;white-space:nowrap}
html.phone .drv-police{left:210px;top:134px;transform:none;font-size:14px;padding:8px 9px 6px;white-space:nowrap}
html.phone .wanted{left:473px;transform:none}
/* text inside the plates above: 17 px is 11 px on the glass after the .66 zoom */
html.phone .hud-tl{max-width:290px}
html.phone :is(.hud-tl,.hud-bl,.hud-tr) :is(.bar,small,.hud-cash,.hud-piste),html.phone .drv-panel :is(.drv-name,.drv-tag,.drv-speed small),
html.phone :is(.enc-line,.hud-prompt,.hud-prompt b,.wanted .state,.net-chat,.net-chat .ln .ts,.net-status,.so-line,.so-line .k,.so-line .k b),
html.phone .ev-panel:not(.ev-mirror),html.phone .ev-panel:not(.ev-mirror) .row :is(.t,small),html.phone .ev-panel:not(.ev-mirror) .foot,
html.phone :is(.bg-hud,.bg-hud .h,.bg-hud .opt b,.bg-meter .lab,.mg,.mg .msg,.mg .help,.mg table){font-size:17px}
html.phone .hud-tl .bar{width:auto}
html.phone .ui:has(.net-chat-in.show) .drv-heat{visibility:hidden}
html.phone .enc-line{position:relative;width:fit-content;max-width:100%;padding:5px 7px}
html.phone .enc-line>:first-child{white-space:normal}
html.phone .enc-line::after{content:"";position:absolute;inset:-26px 0 -6px}
html.phone .qt.show~.enc-line{margin-top:16px}
html.phone .qt.show~.enc-line::after{inset:-14px 0}
html.phone .hud-coat{font-size:17px!important;white-space:normal!important}
html.phone .qt{margin-top:8px;padding-top:8px}
html.phone .qt :is(.qt-h,.qt-s,.qt-p){font-size:17px;line-height:1.25}
html.phone .qt .qt-h :is(span,.qt-x){color:var(--paper)!important}
html.phone .qt .qt-x{position:relative}
html.phone .qt .qt-x::after{content:"";position:absolute;inset:-18px -14px -22px -34px}
html.phone .qt .qt-w,html.phone .qt.show~.arr .qt-s{display:none}
html.touch .net-status{right:auto;left:50%;transform:translateX(-50%);bottom:auto;top:16px}
html.phone .net-chat{bottom:auto;top:calc(var(--chat-y,calc(100vh - 217px)) / .66);left:calc(var(--chat-x,105px) / .66)}
html.phone .hud-prompt{bottom:190px}
html.phone .hud-bl,html.phone .drv-panel{left:250px}
html.phone .minimap-zoom{display:none}
html.phone .card{zoom:.8;max-height:118vh;overflow:auto;min-width:0}
html.phone :is(.map.card,.air-invite .card){zoom:1}
html.phone .title-menu{padding:8px 0 8px calc(16px + env(safe-area-inset-left));width:min(440px,58vw)}
html.phone .pf-chars{zoom:.72}
/* 56 px is 40 px on the glass after the .72 zoom */
html.phone .pf-acts{gap:0 22px}
html.phone .pf-chars :is(.pf-link,.pf-play,.net-title label){display:inline-flex;align-items:center;box-sizing:border-box;min-height:56px}
html.phone .pf-chars :is(.pf-link,.net-title label){font-size:16px!important}
html.phone .pf-chars .pf-side{flex:1 1 200px;flex-flow:row wrap;justify-content:flex-start;gap:0 22px}
html.phone .pf-chars .pf-side .pf-hotel{flex-direction:column;align-items:flex-start;justify-content:center;text-align:left}
html.phone .pf-side .pf-hotel small{margin-left:0}
html.phone .pf-chars .net-title{gap:0 22px}
html.phone .pf-chars .net-title input:is([type=checkbox],[type=radio]){width:20px!important;height:20px!important}
html.phone .pf-chars :is(.pf-card .sub,.pf-first,.pf-play){font-size:16px}
html.phone .pf-more::after{content:"";position:absolute;inset:-14px -13px}
html.phone .title-styles button{padding:12px 4px}
html.phone .title h1{font-size:24px}
html.phone .title p{margin:4px 0 10px;font-size:13px}
html.phone .title .fine{display:none}
html.phone .ph{top:calc(8px + env(safe-area-inset-top));bottom:calc(8px + env(safe-area-inset-bottom));transform:none;height:auto;max-height:none;right:calc(12px + env(safe-area-inset-right))} /* full size, was zoom .75 */
html.phone .ph .ph-top{padding-bottom:4px}
html.touch:has(.gm.show) .tc{visibility:hidden}
html.touch .gm{max-height:calc(100% - 16px);overflow-y:auto;touch-action:pan-y}
html.touch .pf-sw{gap:6px}
html.touch .pf-sw button:not(.rw){width:32px;height:32px}
html.touch :is(.pf-seg button,.pf-sw button.rw){display:inline-flex;align-items:center;min-height:36px;padding:0 11px;box-sizing:border-box}
/* tablets: the speed plates stand clear of the stick, and the line under the clock takes a finger */
html.touch:not(.phone) :is(.hud-bl,.drv-panel){left:220px}
html.touch:not(.phone) .enc-line{position:relative}
html.touch:not(.phone) .enc-line::after{content:"";position:absolute;inset:-10px 0 -9px}
@media (max-width:900px){html.touch:not(.phone) .hud-bl{bottom:110px}}
html.touch:not(.phone) .tc[data-m=drive][data-drive-action=exit] .b.tc-e .t{font-size:14px}
html.touch:not(.phone) .net-chat{bottom:200px}
html.touch:not(.phone) .net-chat-in{left:27%;width:46%;top:56px;bottom:auto;z-index:5}
html.touch:not(.phone) .net-chat-in input{font-size:16px}
html.touch:not(.phone) .net-chat.open{left:27%;width:46%;top:106px;bottom:auto;max-height:36vh;z-index:5}
/* between the stick and the handbrake, above the horn: its answers are buttons too */
html.phone:has(.tc[data-m=drive]:not(.tc-passenger)) .so-line{left:calc(156px/.66);right:calc(170px/.66);width:fit-content;max-width:none;margin:0 auto;transform:none;box-sizing:border-box}
html.phone:has(.tc[data-m=drive][data-drive-action=context]:not(.tc-passenger)) .so-line{right:calc(204px/.66)}
html.phone:has(.tc[data-m=drive]:not(.tc-passenger)) .so-line .t{white-space:normal}
/* 667 and 568 px wide phones */
@media (max-width:720px){
html.phone .hud-bl{bottom:136px}
html.phone:has(.tc[data-m=gun]) .hud-bl,html.phone.tc-menu-open :is(.minimap,.drv-heat,.hud-bl){visibility:hidden}
html.phone:has(.tc[data-m=drive]) .ui .toast{-webkit-line-clamp:5;line-clamp:5}
html.phone .overlay.help h2{margin-left:62px}
html.phone .net-chat:not(.open) .ln:nth-last-child(n+4){display:none}
}
@media (max-width:620px){
html.phone.tc-menu-open .hud-tl{visibility:hidden}
html.phone .ui .toasts{width:190px}
html.phone:has(.clock-plate.on:not(.off)) .ui .toasts{width:236px}
html.phone .ui .toast{font-size:12px;line-height:1.25}
html.phone:has(.tc[data-m=drive]) .ui .toast{-webkit-line-clamp:4;line-clamp:4}
html.phone .net-chat:not(.open){width:380px}
html.phone:has(.tc[data-m=drive]) .net-chat:not(.open){width:236px}
html.phone .net-chat:not(.open) .ln:nth-last-child(n+3){display:none}
html.phone .drv-panel{left:215px;max-width:236px;box-sizing:border-box}
html.phone .drv-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
html.phone .ph-sf .bar{gap:3px;padding:8px 6px}
html.phone .ph-sf .bar .sep{display:none}
html.phone .title-menu{width:94vw}
html.phone .pf-foot{padding:8px 10px;gap:5px}
html.phone .pf-foot .grow{display:none}
html.phone .pf-foot .btn{font-size:14px;padding:9px 8px 7px}
}
`;

const sndOpen = (): boolean => !!document.querySelector(".snd-panel.show");
const closeSnd = (): void => document.querySelector<HTMLElement>(".snd-btn")?.click();

export interface TouchWheels {
  touchHand(): "drink" | "smoke" | "gun" | "weapon" | "skis" | "none";
  canEmoteNow(): boolean;
  touchOne?(page: WheelPage): boolean;
  touchSlide?(x: number, y: number): void;
  touchLift?(x: number, y: number): boolean;
}
type WheelPage = "equip" | "emote";

export class TouchControls {
  private el: HTMLDivElement;
  private stickEl: HTMLDivElement;
  private knob: HTMLElement;
  private top: HTMLDivElement;
  private act: HTMLDivElement;
  private pad: HTMLDivElement;
  private xBtn: HTMLDivElement;
  private eBtn: HTMLDivElement;
  private hBtn: HTMLDivElement;
  private emoBtn: HTMLDivElement;
  private phBtn: HTMLDivElement;
  private itemsBtn: HTMLDivElement;
  private press: { id: number; x0: number; y0: number; timer: number; page: WheelPage; el: HTMLElement } | null = null;
  private oneId = -1;
  private qHeld = -1;
  private wordsT = 0;
  private readonly words = new TouchWords(() => this.jumpLabel);
  private jumpLabel = "Jump";
  private gBtn: HTMLDivElement;
  private jumpBtn: HTMLDivElement;
  private fBtn: HTMLDivElement;
  private cBtn: HTMLDivElement;
  private menuBtn: HTMLDivElement;
  private bailEntry: HTMLDivElement;
  private radioEntry: HTMLDivElement;
  private menuOpen = false;
  private menuT = 0;
  private stick: { id: number; x0: number; y0: number; keys: Set<string> } | null = null;
  private looks = new Map<number, { x: number; y: number; x0: number; y0: number; t0: number; moved: boolean }>();
  private c: TouchCtx = { playing: false, overlay: false, wheel: false, game: null, e: "", q: "", gun: false, mode: "walk" };
  private padSig = "";
  private wheelKey: string | null = null;
  private home = { x: 0, y: 0 };

  private m3: TouchModes;
  private stickV: { x: number; y: number; run: boolean } | null = null;
  private hider = new PromptHider();
  private eDanger = false;
  private eTap = false;
  private eHeld = false;
  private eStop = false;
  private eHold = "";
  private eConf = 0;

  constructor(
    private o: {
      controls: Controls;
      canvas: HTMLCanvasElement;
      ctx: () => TouchCtx;
      wheels?: TouchWheels;
      guns?: TouchGuns;
      tags?: (n: number) => TouchTag[];
      pickTag?: (t: TouchTag) => boolean;
      indoors?: () => boolean;
      camera?: () => THREE.Camera | null;
      heightAt?: (x: number, z: number) => number;
      cards?: [string, () => void][];
      toTitle?: () => void;
      qIdle?: () => boolean;
      holdOnly?: (send: () => void) => boolean;
    },
  ) {
    const st = document.createElement("style");
    st.id = "touch-css";
    st.textContent = CSS + QUIET_CSS;
    document.head.append(st);
    this.el = document.createElement("div");
    this.el.className = "tc";
    this.stickEl = div("tc-stick", this.el);
    this.knob = document.createElement("i");
    this.stickEl.append(this.knob);
    this.top = div("tc-top", this.el);
    this.menuBtn = div("b tc-menu", this.top);
    this.menuBtn.innerHTML = MENU_ICON;
    const swallow = (e: TouchEvent) => {
      e.preventDefault();
      e.stopPropagation();
    };
    this.menuBtn.addEventListener("touchstart", swallow, { passive: false });
    this.menuBtn.addEventListener("touchend", (e) => (swallow(e), this.setMenu(!this.menuOpen)), { passive: false });
    this.radioEntry = this.menuEntry(
      MENU.radio,
      () => {
        toggleRadio();
        this.nameRadio();
      },
      true,
    );
    this.menuEntry(MENU.map, () => tapKey("KeyM"));
    this.menuEntry(MENU.chat, () => tapKey("KeyT"));
    for (const [label, open] of o.cards ?? []) this.menuEntry(label, open);
    this.menuEntry(MENU.controls, () => tapKey("KeyH"));
    this.menuEntry(MENU.settings, () => document.querySelector<HTMLElement>(".snd-btn")?.click());
    touchFullscreenEntry(this.top, () => this.setMenu(false));
    if (o.toTitle) this.menuEntry(MENU.title, o.toTitle);
    this.bailEntry = this.menuEntry("Bail out", () => {
      if (driveActionOf(this.c.e) === "bail" || driveActionOf(this.c.e) === "exit") tapKey("KeyE");
    });
    this.act = div("tc-act", this.el);
    this.jumpBtn = this.button(this.act, "tc-jump round", "Jump", "Space", "hold");
    this.fBtn = this.button(this.act, "tc-f round", "Hit", "KeyF", "hold");
    this.cBtn = this.button(this.act, "tc-c", "Skis", "KeyC", "hold");
    this.gBtn = this.button(this.act, "tc-g round", "Aim", "KeyG", "hold");
    this.eBtn = this.button(this.act, "tc-e", "", "KeyE", "hold");
    this.eBtn.innerHTML = `<span class="ic"></span><span class="tx"><span class="t"></span><span class="h"></span></span><i class="ring"></i>`;
    this.hBtn = div("b tc-h round", this.act);
    this.hBtn.innerHTML = `<span class="ic"></span><span class="cap"></span>`;
    this.emoBtn = div("b tc-emo round", this.act);
    this.emoBtn.innerHTML = `<span class="ic">${ICON.smile}</span>`;
    this.phBtn = div("b tc-ph round", this.act);
    this.phBtn.innerHTML = `<span class="ic">${ICON.phone}</span>`;
    this.itemsBtn = div("b tc-items round", this.act);
    this.itemsBtn.setAttribute("aria-label", "Items");
    this.itemsBtn.innerHTML = `<span class="ic">${ICON.bag}</span>`;
    this.wheelButton(this.hBtn, "equip");
    this.itemsBtn.addEventListener("touchstart", (e) => (e.preventDefault(), e.stopPropagation(), this.itemsBtn.classList.add("dn")), { passive: false });
    this.itemsBtn.addEventListener(
      "touchend",
      (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!this.itemsBtn.classList.contains("dn")) return;
        this.itemsBtn.classList.remove("dn");
        if (this.hBtn.offsetParent) this.openOne("equip", this.hBtn, -1, true);
      },
      { passive: false },
    );
    this.itemsBtn.addEventListener("touchcancel", () => this.itemsBtn.classList.remove("dn"));
    this.wheelButton(this.emoBtn, "emote");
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
    this.pad = div("tc-pad", this.el);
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
    const arc = document.createElement("style");
    arc.id = "touch-arc-css";
    arc.textContent = ARC_CSS;
    document.head.append(arc);
    this.el.classList.add("arc");
    this.xBtn = this.button(this.el, "tc-x", "×", "Escape", "tap");
    const rot = div("tc-rot", document.body);
    rot.innerHTML = "<b>Turn sideways</b><span>Levi Simulator plays in landscape. The fell is wider than it is tall.</span>";
    document.body.append(this.el);

    const cv = o.canvas;
    cv.addEventListener("touchstart", this.onStart, { passive: false });
    cv.addEventListener("touchmove", this.onMove, { passive: false });
    cv.addEventListener("touchend", this.onEnd, { passive: false });
    cv.addEventListener("touchcancel", this.onEnd, { passive: false });
    document.addEventListener("gesturestart", (e) => e.preventDefault());
    document.addEventListener("contextmenu", (e) => e.preventDefault());
    document.addEventListener("dblclick", (e) => e.preventDefault());
    document.addEventListener("touchend", () => audio.start(), { capture: true, passive: true });
    document.addEventListener("touchend", this.firstTap, { capture: true, passive: true });
    document.addEventListener("touchstart", this.onDocStart, { capture: true, passive: false });
    document.addEventListener("touchmove", this.onDocMove, { capture: true, passive: false });
    document.addEventListener("touchend", this.onDocEnd, { capture: true, passive: false });
    const lose = () => {
      this.endStick();
      this.looks.clear();
      this.m3.reset();
      this.cancelConfirm();
      if (this.press) clearTimeout(this.press.timer), (this.press = null);
      this.qHeld = -1;
      for (const b of this.el.querySelectorAll(".dn")) b.classList.remove("dn");
      releaseAll();
    };
    addEventListener("blur", lose);
    document.addEventListener("visibilitychange", () => document.hidden && lose());
    addEventListener("pagehide", lose);
    addEventListener("orientationchange", lose);
    screen.orientation?.addEventListener?.("change", lose);
    document.addEventListener("click", this.onTask, true);
    patchTexts();
  }

  update(): void {
    const c = this.o.ctx();
    this.c = c;
    const on = c.playing;
    this.el.classList.toggle("on", on);
    if (!on) {
      document.documentElement.classList.remove("tc-cov", "hud-quiet", "drive-moving", "task-open");
      if (this.stick) this.endStick();
      return;
    }
    if (this.wheelKey && !c.wheel) {
      sendKey(this.wheelKey, false);
      this.wheelKey = null;
    }
    if (!c.wheel && !c.overlay) this.o.controls.lock();
    const game = !!c.game || !!c.mg || touchPad.reqs.size > 0;
    const card = PHONE && (!!c.card || sndOpen());
    const covered = c.overlay || c.wheel || card;
    const mode = this.m3.update(c, covered);
    this.quietHud(c, mode);
    show(this.top, !covered && !game && !c.camera);
    show(this.act, !covered && !game && !c.camera);
    show(this.pad, !covered && game && !this.m3.padOwned);
    show(this.xBtn, covered && !card);
    document.documentElement.classList.toggle("tc-cov", covered); // the (small, centred) minimap sits on menus otherwise
    show(this.stickEl, !covered);
    if (covered && this.stick) this.endStick();
    // a minigame pad hides the E / Q / JUMP buttons, so the prompt line no longer repeats them and must show
    if (game) document.documentElement.classList.remove("tc-dup");
    if (!covered && !game) {
      this.setE(c.e);
      this.setHands(c);
      const foot = c.mode === "walk" || c.mode === "inside";
      show(this.emoBtn, foot && !c.gun && !!this.o.wheels?.canEmoteNow());
      show(this.gBtn, c.gun);
      show(this.fBtn, foot && !!c.fighting && !c.gun && equipShown.icon !== "hand");
      const cp = c.c ?? "";
      if (cp !== this.cSig) {
        const { label, hold } = parsePrompt(cp);
        this.cSig = cp;
        this.cLabel = label;
        this.cLower = label.toLowerCase();
        this.cHold = hold;
        if (SKIS_OFF.test(label)) this.lastOff = label;
      }
      const skis = skisPillLabel(c.skisWorn ?? false, this.cLabel, this.lastOff);
      const eSame = !!this.cLabel && !this.cHold && this.eLower.startsWith(this.cLower);
      show(this.cBtn, skisPillShown(c.mode, skis, eSame, mode));
      if (skis && this.cBtn.textContent !== skis) this.cBtn.textContent = skis;
      const pr = document.querySelector<HTMLElement>(".hud-prompt");
      const keys = new Set(["e", "q", "c", "space", this.jumpLabel.toLowerCase()]);
      const dup = !!pr && this.hider.update((pr as HTMLElement & { _h?: string })._h ?? pr.innerHTML, keys, c.e);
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
                  : "Jump";
      if (this.jumpBtn.textContent !== jl) this.jumpBtn.textContent = jl;
      this.fBtn.textContent = c.fighting ? "Punch" : "Hit";
      this.jumpBtn.classList.toggle("drink", !!c.shotski);
      this.jumpLabel = jl;
    }
    const now = performance.now();
    if (now - this.wordsT > 250) {
      this.wordsT = now;
      this.words.now();
      this.readTask();
      this.placePhone();
      this.placeHeat();
      this.placeLeftPills();
      if (PHONE) this.placeChat();
    }
    if (game && !this.m3.padOwned) this.buildPad(c);
    if (!this.stick) this.placeHome();
  }

  private placeHeat(): void {
    const heat = document.querySelector<HTMLElement>(".drv-heat");
    const ui = heat?.offsetParent;
    if (!heat || !ui) return;
    const quiet = PHONE && document.documentElement.classList.contains("hud-quiet");
    const map = quiet ? null : document.querySelector<HTMLElement>(".minimap");
    const under = quiet || (PHONE && !!map?.offsetParent);
    const by = map?.offsetParent && PHONE ? map : document.querySelector<HTMLElement>(".hud-tl");
    if (!by) return;
    const r = by.getBoundingClientRect(),
      o = ui.getBoundingClientRect();
    const left = `${Math.round(under ? r.left - o.left : r.right - o.left + 8)}px`;
    const top = under ? `${Math.round(r.bottom - o.top + 6)}px` : "";
    if (heat.style.left !== left) heat.style.left = left;
    if (heat.style.top !== top) heat.style.top = top;
  }

  private button(parent: HTMLElement, cls: string, label: string, code: string, kind: "tap" | "hold" | "wheel"): HTMLDivElement {
    const b = div(`b ${cls}`, parent);
    b.textContent = label;
    b.dataset.code = code;
    const down = (e: TouchEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (b === this.eBtn && this.eHeld) return void (this.eStop = true);
      b.classList.add("dn");
      if (b === this.eBtn && this.eDanger) return this.startConfirm();
      if (kind === "hold") sendKey(code, true);
    };
    const up = (e: TouchEvent) => {
      if (e.cancelable) e.preventDefault();
      e.stopPropagation();
      if (!b.classList.contains("dn")) return;
      b.classList.remove("dn");
      if (b === this.eBtn && (this.eConf || !held.has(code))) {
        if (this.eConf && this.eTap && e.type === "touchend") this.holdE();
        return this.cancelConfirm();
      }
      if (kind === "hold") sendKey(code, false);
      else if (kind === "tap") tapKey(code === "Escape" && document.querySelector(".ph.show") ? "KeyO" : code);
      else this.wheel(code);
    };
    b.addEventListener("touchstart", down, { passive: false });
    b.addEventListener("touchend", up, { passive: false });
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

  private menuEntry(label: string, run: () => void, stays = false): HTMLDivElement {
    const b = div("b", this.top);
    b.textContent = label;
    b.addEventListener("touchstart", (e) => (e.preventDefault(), e.stopPropagation(), b.classList.add("dn")), { passive: false });
    const up = (e: TouchEvent): void => {
      e.preventDefault();
      e.stopPropagation();
      if (!b.classList.contains("dn")) return;
      b.classList.remove("dn");
      this.setMenu(stays);
      if (e.type === "touchend") run();
    };
    b.addEventListener("touchend", up, { passive: false });
    b.addEventListener("touchcancel", up, { passive: false });
    return b;
  }

  private radioName = "";
  private nameRadio(): void {
    const name = `${MENU.radio}: ${RADIO_LEVELS[radioVolume()]}`;
    if (name !== this.radioName) this.radioEntry.textContent = this.radioName = name;
  }

  private bailName = "";
  private quietHud(c: TouchCtx, mode: string): void {
    const root = document.documentElement.classList;
    const quiet = QUIET_MODES.has(mode);
    if (root.contains("hud-quiet") !== quiet) {
      root.toggle("hud-quiet", quiet);
      this.wordsT = 0;
    }
    root.toggle("drive-moving", this.m3.moving);
    root.toggle("task-open", quiet && this.fold.isOpen(performance.now()));
    const bail = mode === "drive" && driveActionOf(c.e) === "bail";
    show(this.bailEntry, bail);
    show(this.radioEntry, !!c.radio);
    if (!this.menuOpen) return;
    const name = JUMP_OUT.test(c.e) ? "Jump out" : "Bail out";
    if (bail && name !== this.bailName) this.bailEntry.textContent = this.bailName = name;
  }

  private fold = new TaskFold();
  /** Reads what the cards hold, not what shows: folding hides some, which would count as a new task. */
  private readTask(): void {
    let task = "";
    for (const q of document.querySelectorAll<HTMLElement>(".hud-tl .qt.show")) {
      if (q.style.display === "none") continue;
      task = `${q.querySelector(".qt-t")?.textContent ?? ""}|${q.querySelector(".qt-s")?.textContent ?? ""}`;
      break;
    }
    this.fold.read(task, performance.now());
    document.documentElement.classList.toggle("has-task", !!task);
  }

  private onTask = (e: Event): void => {
    const root = document.documentElement.classList;
    if (!PHONE || !root.contains("hud-quiet") || !(e.target as HTMLElement).closest?.(".hud-tl")) return;
    const folded = !root.contains("task-open");
    this.fold.open(performance.now());
    if (folded) e.stopPropagation();
  };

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

  private startConfirm(): void {
    this.cancelConfirm();
    this.eBtn.classList.add("conf");
    this.eConf = window.setTimeout(() => {
      this.eConf = 0;
      this.eBtn.classList.remove("conf");
      if (this.eDanger) tapKey("KeyE");
    }, CONFIRM_MS);
  }

  /** Presses E as a hold, for the option beside a risky action. Clearing snow goes on until it is done, the player walks off or the button is touched again. */
  private holdE(): void {
    const hold = this.eHold;
    const start = performance.now();
    let frames = 0;
    this.eHeld = true;
    this.eStop = false;
    const taken = this.o.holdOnly?.(() => sendKey("KeyE", true));
    const wait = (): void => {
      const ms = performance.now() - start;
      const goesOn = taken && !this.eStop && ms < WORK_MS && LONG_WORK.test(hold) && this.eHold === hold && !this.stick && held.has("KeyE");
      if (++frames > 2 && ms > SHORT_HOLD_MS && !goesOn) {
        this.eHeld = false;
        sendKey("KeyE", false);
      } else requestAnimationFrame(wait);
    };
    requestAnimationFrame(wait);
  }

  private cancelConfirm(): void {
    if (this.eConf) clearTimeout(this.eConf);
    this.eConf = 0;
    this.eBtn.classList.remove("conf");
  }

  private setMenu(on: boolean): void {
    this.menuOpen = on;
    this.top.classList.toggle("open", on);
    this.menuBtn.innerHTML = on ? "×" : MENU_ICON;
    document.documentElement.classList.toggle("tc-menu-open", on);
    clearTimeout(this.menuT);
    if (on) this.menuT = window.setTimeout(() => this.setMenu(false), 6000);
    if (on) this.nameRadio();
  }

  private eSig: string | null = null;
  private eLower = "";
  private cSig = "";
  private cLabel = "";
  private lastOff = "";
  private cLower = "";
  private cHold = "";
  private setE(html: string): void {
    if (html === this.eSig) return;
    this.eSig = html;
    const { label, hold } = parsePrompt(html);
    this.eLower = label.toLowerCase();
    this.eHold = hold;
    show(this.eBtn, !!(label || hold));
    if (!label && !hold) return;
    this.eBtn.querySelector(".ic")!.innerHTML = ICON[iconFor(label || hold)];
    this.eBtn.querySelector(".t")!.textContent = label || hold.charAt(0).toUpperCase() + hold.slice(1);
    this.eDanger = !!label && DANGER.test(label);
    this.eTap = this.eDanger && !!hold && !!this.o.holdOnly && this.c.mode !== "drive";
    if (!this.eDanger) this.cancelConfirm();
    this.eBtn.classList.toggle("danger", this.eDanger);
    this.eBtn.querySelector(".h")!.textContent = buttonNote(label, this.eDanger && !this.eTap ? "" : hold, this.eDanger);
    const len = (label || hold).length;
    this.eBtn.classList.toggle("long", len > 22);
    this.eBtn.classList.toggle("xlong", len > 36);
  }

  private hSig = "";
  private setHands(c: TouchCtx): void {
    const { label } = parsePrompt(c.q);
    const drive = c.mode === "drive";
    const hand = drive ? "horn" : (this.o.wheels?.touchHand() ?? "none");
    const eqIcon = !drive && equipShown.icon !== "hand" ? equipShown.icon : "";
    const vis = drive ? !!label : c.mode !== "crashed";
    show(this.itemsBtn, !drive && c.mode !== "crashed");
    const sig = `${vis}|${hand}|${eqIcon}|${label}`;
    if (sig === this.hSig) return;
    this.hSig = sig;
    show(this.hBtn, vis);
    const ic: Record<string, keyof typeof ICON> = { drink: "drink", smoke: "smoke", gun: "gun", weapon: "weapon", skis: "ski", none: "hand", horn: "horn" };
    this.hBtn.querySelector(".ic")!.innerHTML = ICON[eqIcon || (ic[hand] ?? "hand")];
    this.hBtn.querySelector(".cap")!.textContent = shortQ(label);
  }

  private wheelButton(b: HTMLDivElement, page: WheelPage): void {
    b.addEventListener(
      "touchstart",
      (e) => {
        e.preventDefault();
        e.stopPropagation();
        const t = e.changedTouches[0];
        if (this.press || this.qHeld >= 0) return;
        b.classList.add("dn");
        if (page === "equip" && this.c.mode === "drive") return void sendKey("KeyQ", true);
        const equipQ = page === "equip";
        this.press = {
          id: t.identifier,
          x0: t.clientX,
          y0: t.clientY,
          page,
          el: b,
          timer: equipQ
            ? window.setTimeout(() => {
                this.press = null;
                this.qHeld = t.identifier;
                sendKey("KeyQ", true);
              }, Q_DRAG_MS)
            : window.setTimeout(() => this.openOne(page, b, t.identifier, false), HOLD_MS),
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
          if (p && t.identifier === p.id && Math.hypot(t.clientX - p.x0, t.clientY - p.y0) > 14) this.openOne(p.page, b, p.id, false);
          if (t.identifier === this.oneId) this.o.wheels?.touchSlide?.(t.clientX, t.clientY);
        }
      },
      { passive: false },
    );
    const up = (e: TouchEvent) => {
      e.preventDefault();
      e.stopPropagation();
      b.classList.remove("dn");
      if (page === "equip" && this.c.mode === "drive") {
        this.qHeld = -1;
        return void sendKey("KeyQ", false);
      }
      if (this.qHeld >= 0 && page === "equip" && [...e.changedTouches].some((q) => q.identifier === this.qHeld)) {
        this.qHeld = -1;
        return void sendKey("KeyQ", false);
      }
      const p = this.press;
      if (p) {
        clearTimeout(p.timer);
        this.press = null;
        if (e.type === "touchcancel") return;
        if (page === "equip" && !this.o.qIdle?.()) tapKey("KeyQ");
        else this.openOne(page, b, -1, true);
        return;
      }
      const one = this.oneId >= 0 ? [...e.changedTouches].find((t) => t.identifier === this.oneId) : undefined;
      if (one) {
        this.oneId = -1;
        if (e.type !== "touchcancel") this.o.wheels?.touchLift?.(one.clientX, one.clientY);
        return;
      }
    };
    b.addEventListener("touchend", up, { passive: false });
    b.addEventListener("touchcancel", up, { passive: false });
  }

  private openOne(page: WheelPage, from: HTMLElement, id: number, tap: boolean): void {
    if (this.press) {
      clearTimeout(this.press.timer);
      this.press = null;
    }
    from.classList.remove("dn");
    if (this.o.wheels?.touchOne?.(page)) this.oneId = tap ? -1 : id;
  }

  private placePhone(): void {
    const tr = document.querySelector<HTMLElement>(".hud-tr");
    const r = tr?.getBoundingClientRect(),
      root = this.el.getBoundingClientRect();
    // never off screen: a money plate that is momentarily wide (a long line in it) leaves the button where it was
    const quiet = PHONE && document.documentElement.classList.contains("hud-quiet");
    const right = !quiet && r && r.width ? Math.round(root.right - r.left + 8) : 12;
    if (right > Math.min(220, root.width * 0.4)) return;
    const v = `${right}px`;
    if (this.phBtn.style.right !== v) this.phBtn.style.right = v;
    const iv = `${right + 88}px`;
    if (this.itemsBtn.style.right !== iv) this.itemsBtn.style.right = iv;
    const mv = `${right + 44}px`;
    if (this.top.style.right !== mv) this.top.style.right = mv;
  }

  private tlB = "";
  private tlX = "";
  private placeLeftPills(): void {
    const map = PHONE && document.documentElement.classList.contains("hud-quiet") ? document.querySelector<HTMLElement>(".minimap") : null;
    const under = map?.offsetParent ? map : document.querySelector<HTMLElement>(".hud-tl");
    const r = under?.getBoundingClientRect();
    const root = this.el.getBoundingClientRect();
    if (!r || !r.height) return;
    const beside = r.bottom - root.top > root.height * 0.5;
    const v = `${beside ? BESIDE_TOP : Math.round(r.bottom - root.top + 8)}px`;
    const x = `${beside ? Math.round(r.right - root.left + 8) : 16}px`;
    if (v === this.tlB && x === this.tlX) return;
    this.tlB = v;
    this.tlX = x;
    this.el.style.setProperty("--tl-x", x);
    this.el.style.setProperty("--tl-b", v);
  }

  private chatAt = "";
  private placeChat(): void {
    const root = this.el.getBoundingClientRect();
    const tl = document.querySelector(".hud-tl")?.getBoundingClientRect();
    let x = CHAT_X,
      y = root.height - CHAT_UP;
    if (tl && tl.width && tl.right > root.left + x) y = Math.max(y, tl.bottom - root.top + 8);
    const heat = document.querySelector(".drv-heat")?.getBoundingClientRect();
    if (heat && heat.width) y = Math.max(y, heat.bottom - root.top + 6);
    for (const pill of this.el.querySelectorAll(".talk")) {
      const r = pill.getBoundingClientRect();
      if (r.width && r.bottom - root.top > y) x = Math.max(x, r.right - root.left + 8);
    }
    const at = `${Math.round(x)},${Math.round(y)}`;
    if (at === this.chatAt) return;
    this.chatAt = at;
    const st = document.documentElement.style;
    st.setProperty("--chat-x", `${Math.round(x)}px`);
    st.setProperty("--chat-y", `${Math.round(y)}px`);
  }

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
    if (c.playing && c.overlay && document.querySelector(".ph.show") && !document.querySelector(".ph-sf.show")) return void tapKey("KeyO");
    if (c.playing && !c.overlay && sndOpen()) return closeSnd();
    if (PHONE && c.playing && !c.overlay && c.card) return closePopCard();
    const ae = document.activeElement;
    if (c.playing && ae instanceof HTMLInputElement && ae.closest(".net-chat-in")) return void ae.blur();
    if (!c.playing || c.overlay || c.wheel) return;
    this.dropLost(e);
    const r = this.el.getBoundingClientRect();
    for (const t of e.changedTouches) {
      const x = t.clientX - r.left,
        y = t.clientY - r.top;
      if ((t.radiusX || 0) > PALM_R || (t.radiusY || 0) > PALM_R) continue;
      if (this.looks.size >= 2 && !(x < r.width * 0.42 && !this.stick)) continue;
      if (!this.stick && x < r.width * 0.42) {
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
    if (this.c.game) mouse("mousemove", document, 0, 0, { movementX: dx * GAME_AIM, movementY: dy * GAME_AIM });
    else {
      const k = LOOK * this.m3.lookScale();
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
    this.stickEl.classList.toggle("run", run && !this.c.game && (this.m3.mode === "foot" || this.m3.mode === "ski"));
    if (this.c.game || this.m3.stickKeys) {
      this.stickV = null;
      this.restick();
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
    const k = len < DEAD ? 0 : (len - DEAD) / (1 - DEAD) / len;
    this.stickV = { x: vx * k, y: -vy * k, run };
    this.restick();
  }

  private restick(): void {
    this.o.controls.stick = this.m3.stick(this.stickV);
  }

  private endStick(): void {
    const s = this.stick;
    this.stick = null;
    this.stickV = null;
    this.restick();
    if (s) for (const k of s.keys) sendKey(k, false);
    this.knob.style.transform = "";
    this.stickEl.classList.remove("act", "run");
    this.home = { x: -1, y: -1 };
    this.placeHome();
  }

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
        mouse("mousemove", map, -9999, -9999);
        this.pinch = this.pinchDist();
      }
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
          if (wasPinch) mouse("mousemove", map, -9999, -9999);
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

  private firstTap = (): void => {
    document.removeEventListener("touchend", this.firstTap, true);
    const d = document.documentElement as HTMLElement & { requestFullscreen?: (o?: FullscreenOptions) => Promise<void> };
    if (!PHONE || !document.fullscreenEnabled || !d.requestFullscreen || /iP(hone|ad|od)/.test(navigator.userAgent)) return;
    d.requestFullscreen({ navigationUI: "hide" })
      .then(() => (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.("landscape"))
      .catch(() => {});
  };
}

const LOOK = 2.4;
const RADIO_LEVELS = ["off", "low", "loud"];
const GAME_AIM = 1.2;
const R = 46;
const DEAD = 0.14;
const PALM_R = 38;
const BESIDE_TOP = 134;
const CHAT_X = 105;
const CHAT_UP = 217;

function div(cls: string, parent: HTMLElement): HTMLDivElement {
  const d = document.createElement("div");
  d.className = cls;
  parent.append(d);
  return d;
}
function show(el: HTMLElement, on: boolean): void {
  if (el.classList.contains("hide") === on) el.classList.toggle("hide", !on);
}

const LONG_WORK = /^(brush off|dig out)/i;
const WORK_MS = 12_000;
// longer than a frame at the lowest frame cap, or the game may never see the press
const SHORT_HOLD_MS = 100;
const HOLD_MS = 260;
const Q_DRAG_MS = 150;

function shortQ(label: string): string {
  if (!label) return "";
  if (/^put\b/i.test(label)) return "Put down";
  if (/^sip\b/i.test(label)) return "Sip";
  if (/^sling\b/i.test(label)) return "Sling";
  if (/^drag\b/i.test(label)) return "Drag";
  return label.length <= 9 ? label : label.split(" ")[0];
}

export const svg = (d: string) => `<svg viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
export const ICON = {
  door: svg('<path d="M6 21V3h12v18M3 21h18M14.5 12h.5"/>'),
  out: svg('<path d="M13 4H5v16h8M10 12h11M17 8l4 4-4 4"/>'),
  car: svg('<path d="M3 16v-4l2.2-5h13.6L21 12v4zM3 12h18"/><circle cx="7" cy="16.5" r="1.8"/><circle cx="17" cy="16.5" r="1.8"/>'),
  lift: svg('<path d="M2 4l20 3M12 5.6V11M7 11h10v4H7zM8.5 15v4M15.5 15v4"/>'),
  talk: svg('<path d="M4 5h16v11H9.5L5 20v-4H4z"/>'),
  buy: svg('<circle cx="12" cy="12" r="9"/><path d="M15.5 8.6a4.2 4.2 0 1 0 0 6.8M7 11h6.5M7 13.5h6.5"/>'),
  seat: svg('<path d="M7 3v9h10V3M5 12h14M7 12v9M17 12v9"/>'),
  bag: svg('<path d="M9.5 5V3h5v2"/><rect x="5" y="5" width="14" height="16" rx="4"/><path d="M8.5 13.5h7V18h-7zM5 11h14"/>'),
  hand: svg(
    '<path d="M8 13V6a1.5 1.5 0 0 1 3 0v5V4.5a1.5 1.5 0 0 1 3 0V11V6a1.5 1.5 0 0 1 3 0v8.5c0 3.8-2.4 6.5-5.8 6.5-2.4 0-3.8-1.2-5-3.2L4.3 14a1.5 1.5 0 0 1 2.6-1.5z"/>',
  ),
  drink: svg('<path d="M6 3h12l-1.6 17.5H7.6zM6.5 8.5h11"/>'),
  smoke: svg('<path d="M2.5 15h15v3h-15zM20 15v3M19.5 12c0-2-2-2-2-4s2-2 2-4"/>'),
  ski: svg('<path d="M5 21L18 3M10 21L21 6"/><path d="M3.5 18.5l3 1M8.5 18.5l3 1"/>'),
  board: svg('<path d="M8 3l3-1 5 2-1 17-6 1-3-3 1-14z"/><path d="M8.5 9h5M8.5 14h5"/>'),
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
  tap: svg(
    '<path d="M9.5 21.5l-3.8-5a1.5 1.5 0 0 1 2.4-1.8l1.4 1.8V9a1.5 1.5 0 0 1 3 0v4.5l4.4.9a2 2 0 0 1 1.6 2.3l-.8 4.8"/><path d="M6.5 8a4.5 4.5 0 0 1 9 0"/>',
  ),
  eye: svg('<path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'),
  rest: svg('<path d="M3 5v15M3 16h18v4M21 16v-3.5a3 3 0 0 0-3-3h-7.5V16"/><circle cx="6.8" cy="12.5" r="1.8"/>'),
  mic: svg('<rect x="9" y="2.5" width="6" height="11.5" rx="3"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7"/>'),
};
export type IconName = keyof typeof ICON;
const JUMP_OUT = /jump out/i;
const E_ICONS: [RegExp, IconName][] = [
  [/^get out$/, "out"],
  [/\b(jump off|let go|get off|stand up|bail out|step down)\b/, "down"],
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
  [/\b(pick up|take|grab|scoop|collect|carry|pat|pet|stroke|scratch|hug|feed|shake)\b/, "hand"],
  [/\b(snowball|snowman|snow angel|pack)\b/, "ball"],
  [/\b(lie down|lie|nap|sleep|rest|watch the sky)\b/, "rest"],
  [/\b(look|read|watch|check|admire|peek|inspect|view)\b/, "eye"],
  [/\b(phone|mute|unmute|speak)\b/, "mic"],
];
function iconFor(label: string): IconName {
  const l = label.toLowerCase();
  for (const [re, n] of E_ICONS) if (re.test(l)) return n;
  return "tap";
}
export function slotIcon(label: string): IconName {
  const l = label.toLowerCase();
  if (/snowball/.test(l)) return "ball";
  if (/phone/.test(l)) return "phone";
  if (/butt|get up/.test(l)) return "sled";
  if (/snowboard/.test(l)) return "board";
  if (/skis in the snow|pick up skis/.test(l)) return "down";
  if (/skis?/.test(l)) return "ski";
  if (/hands free/.test(l)) return "hand";
  if (/smoke|light up|drag/.test(l)) return "smoke";
  if (/drink|sip|glass/.test(l)) return "drink";
  if (/rifle|shotgun|pistol|flare|gun/.test(l)) return "gun";
  if (/weapon|throw|put the/.test(l)) return "weapon";
  return "smile";
}

function keycapOf(t: HTMLElement): { el: HTMLElement; code: string } | null {
  const row = t.closest<HTMLElement>(".bg-hud .opt, .mg .extra > div");
  const cap = row ? row.querySelector("b") : t.closest<HTMLElement>(".bg-hud b, .mg .help b, .mg .extra b, .so-line b");
  const code = cap && keyCodeOf(cap);
  return code ? { el: row ?? cap, code } : null;
}

function patchTexts(): void {
  const b = document.querySelector<HTMLElement>(".title [data-a=new]:only-child");
  if (b && /click/i.test(b.textContent ?? "")) b.textContent = "Tap to start";
}

export { TOUCH };
