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
import type { Controls } from "../player/controls";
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

const KEY_OF: Record<string, string> = { Space: " ", Escape: "Escape", Enter: "Enter", Tab: "Tab", ShiftLeft: "Shift", Backspace: "Backspace", ArrowUp: "ArrowUp", ArrowDown: "ArrowDown", ArrowLeft: "ArrowLeft", ArrowRight: "ArrowRight" };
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
html.touch .map .legend>span:last-child{display:none}
html.tc-dup .hud-prompt{visibility:hidden}
html.tc-cov .minimap,html.tc-cov .drv-panel{visibility:hidden}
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
.tc-e{right:160px;bottom:18px;max-width:30vw}
.tc-q{right:160px;bottom:70px;max-width:30vw}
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
html.phone .ph{zoom:.75;max-height:none;height:min(560px,128vh)}
`;

const UTIL: [string, string][] = [
  ["KeyM", "Map"],
  ["KeyO", "Phone"],
  ["KeyI", "Items"],
  ["KeyY", "Emote"],
  ["KeyT", "Chat"],
  ["KeyH", "?"],
  ["", "Options"], // opens the Sound & settings panel (its own button is hidden on touch)
];

export class TouchControls {
  private el: HTMLDivElement;
  private stickEl: HTMLDivElement;
  private knob: HTMLElement;
  private top: HTMLDivElement;
  private act: HTMLDivElement;
  private pad: HTMLDivElement;
  private xBtn: HTMLDivElement;
  private eBtn: HTMLDivElement;
  private qBtn: HTMLDivElement;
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

  constructor(private o: { controls: Controls; canvas: HTMLCanvasElement; ctx: () => TouchCtx }) {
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
    for (const [code, label] of UTIL) this.button(this.top, "", label, code, code === "KeyI" || code === "KeyY" ? "wheel" : "tap");
    this.act = div("tc-act", this.el);
    this.jumpBtn = this.button(this.act, "tc-jump round", "Jump", "Space", "hold");
    this.fBtn = this.button(this.act, "tc-f round", "Hit", "KeyF", "hold");
    this.gBtn = this.button(this.act, "tc-g round", "Aim", "KeyG", "hold");
    this.tBtn = this.button(this.act, "tc-g round", "Throw", "KeyR", "hold"); // (throw) same spot as Aim (guns are never thrown)
    this.eBtn = this.button(this.act, "tc-e", "", "KeyE", "hold");
    this.qBtn = this.button(this.act, "tc-q", "", "KeyQ", "hold");
    this.pad = div("tc-pad", this.el);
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
      releaseAll();
    };
    addEventListener("blur", lose);
    document.addEventListener("visibilitychange", () => document.hidden && lose());
    patchTexts();
    // "Press T to chat" (net / quests lines) → touch wording
    new MutationObserver((recs) => {
      for (const r of recs)
        for (const n of r.addedNodes) {
          const el = n instanceof HTMLElement ? n : null;
          if (el && /\bT to chat\b/.test(el.textContent ?? "")) for (const t of textNodes(el)) t.textContent = t.textContent!.replace(/Press T to chat/g, "Tap Chat to talk").replace(/\bT to chat\b/g, "Chat button to talk");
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
    const game = !!c.game || touchPad.reqs.size > 0;
    const covered = c.overlay || c.wheel;
    show(this.top, !covered && !game);
    show(this.act, !covered && !game);
    show(this.pad, !covered && game);
    show(this.xBtn, covered);
    document.documentElement.classList.toggle("tc-cov", covered); // the (small, centred) minimap sits on menus otherwise
    show(this.stickEl, !covered);
    if (covered && this.stick) this.endStick();
    if (!covered && !game) {
      setLabel(this.eBtn, "E", first(c.e));
      setLabel(this.qBtn, "Q", first(c.q));
      show(this.gBtn, c.gun);
      show(this.tBtn, !!c.throw && !c.gun); // (throw)
      show(this.fBtn, c.mode !== "drive"); // (declutter) nothing to punch at the wheel
      // (declutter) the bottom prompt is hidden when it is only keyboard hints for things the buttons already do
      // (E, Q, Space) or that a touch screen has no key for (mouse wheel). Lines with real information stay.
      const pr = document.querySelector<HTMLElement>(".hud-prompt");
      const dup = !!pr && pr.innerHTML.split(" · ").every((h) => /^\s*<b>(Hold )?(E|Q|Space)<\/b>/i.test(h) || /^\s*<strong>Wheel<\/strong>/i.test(h));
      document.documentElement.classList.toggle("tc-dup", dup);
      const jl = c.shotski ? "Drink" : c.xc ? "Pole" : c.mode === "lift" ? "▶▶" : c.mode === "drive" ? "Brake" : "Jump";
      if (this.jumpBtn.textContent !== jl) this.jumpBtn.textContent = jl;
      this.jumpBtn.classList.toggle("drink", !!c.shotski);
    }
    if (game) this.buildPad(c);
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
      if (kind === "hold") sendKey(code, true);
    };
    const up = (e: TouchEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (!b.classList.contains("dn")) return;
      b.classList.remove("dn");
      if (kind === "hold") sendKey(code, false);
      else if (!code) document.querySelector<HTMLElement>(".snd-btn")?.click();
      else if (kind === "tap") tapKey(code);
      else this.wheel(code);
      if (parent === this.top) this.setMenu(false); // (declutter)
    };
    b.addEventListener("touchstart", down, { passive: false });
    b.addEventListener("touchend", up, { passive: false });
    b.addEventListener("touchcancel", up, { passive: false });
    return b;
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
    else if (c.game === "karaoke") keys = [{ code: "ArrowLeft", label: "←" }, { code: "ArrowDown", label: "↓" }, { code: "ArrowUp", label: "↑" }, { code: "ArrowRight", label: "→" }, { code: "Escape", label: "Quit" }];
    else keys = [{ code: "Escape", label: "Quit" }, { code: "Space", label: "Go" }];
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
    if (!c.playing || c.overlay || c.wheel) return;
    const r = this.el.getBoundingClientRect();
    for (const t of e.changedTouches) {
      const x = t.clientX - r.left, y = t.clientY - r.top;
      if (!this.stick && x < r.width * 0.42) {
        // floating stick: centred where the thumb lands (kept on screen)
        const cx = Math.max(60, Math.min(r.width * 0.42, x)), cy = Math.max(60, Math.min(r.height - 60, y));
        this.stick = { id: t.identifier, x0: cx, y0: cy, keys: new Set() };
        this.stickEl.style.left = `${cx}px`;
        this.stickEl.style.top = `${cy}px`;
        this.stickEl.classList.add("act");
        this.moveStick(x, y);
      } else this.looks.set(t.identifier, { x: t.clientX, y: t.clientY, x0: t.clientX, y0: t.clientY, t0: performance.now(), moved: false });
    }
  };

  private onMove = (e: TouchEvent): void => {
    e.preventDefault();
    const r = this.el.getBoundingClientRect();
    let dx = 0, dy = 0;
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
    if (this.c.game) mouse("mousemove", document, 0, 0, { movementX: dx * GAME_AIM, movementY: dy * GAME_AIM }); // minigame aim (applies lookDelta itself)
    else {
      this.o.controls.mouseDX += dx * LOOK;
      this.o.controls.mouseDY += dy * LOOK;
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
    let vx = (x - s.x0) / R, vy = (y - s.y0) / R;
    const raw = Math.hypot(vx, vy);
    if (raw > 1) {
      vx /= raw;
      vy /= raw;
    }
    const len = Math.min(1, raw);
    this.knob.style.transform = `translate(${vx * R}px,${vy * R}px)`;
    const run = raw > 0.92;
    this.stickEl.classList.toggle("run", run && !this.c.game);
    if (this.c.game) {
      this.o.controls.stick = null;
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
    this.o.controls.stick = { x: vx * k, y: -vy * k, run };
  }

  private endStick(): void {
    const s = this.stick;
    this.stick = null;
    this.o.controls.stick = null;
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
      const cx = (pts[0].x + pts[1].x) / 2, cy = (pts[0].y + pts[1].y) / 2;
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
/** first action of a prompt ("<b>E</b>: Enter Hotel · <b>Hold E</b>: …" → "Enter Hotel") */
function first(html: string): string {
  if (!html) return "";
  const s = html.split(" · ")[0].replace(/<[^>]*>/g, "").replace(/^\s*(?:Hold\s+)?[EQ]\s*:\s*/, "");
  return s.replace(/[\u{1F000}-\u{1FFFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, "").trim();
}
function setLabel(b: HTMLElement, key: string, text: string): void {
  show(b, !!text);
  const html = `<span class="k">${key}</span><span class="t"></span>`;
  if (!b.querySelector(".t")) b.innerHTML = html;
  const t = b.querySelector(".t")!;
  if (t.textContent !== text) t.textContent = text;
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
      ["Jump", "Jump · in a car: brake"],
      ["E / Q buttons", "They say what they do right now · hold for the second action"],
      ["Hit / Aim", "Punch (hold: haymaker) · with a gun: Aim, Hit fires"],
      ["Menu", "Map, phone, items, emotes, chat, options"],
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
