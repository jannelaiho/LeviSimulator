import type * as THREE from "three";
import { audio } from "../audio";
import { MENU } from "../menu/names";
import type { Controls } from "../player/controls";
import { radioVolume, toggleRadio } from "../radio/api";
import { PHONE, TOUCH } from "./device";
import { QUIET_CSS, QUIET_MODES, TaskFold } from "./hudQuiet";
import { pinchNotch } from "./pinch";
import { closePopCard } from "./popCard";
import { touchFullscreenEntry } from "./pwa";
import { SecondTap } from "./secondTap";
import { ARC_CSS, MENU_ICON } from "./touchArc";
import { TouchConfirm } from "./touchConfirm";
import { TOUCH_CSS } from "./touchCss";
import { div, show } from "./touchDom";
import { ICON, setPicture } from "./touchIcons";
import { mouse, releaseAll, sendKey, tapKey } from "./touchKeys";
import { TouchLabels } from "./touchLabels";
import { type ModeHooks, TouchModes, driveActionOf, type TouchGuns, type TouchTag } from "./touchModes";
import { TouchPages } from "./touchPages";
import { TouchPlaces } from "./touchPlaces";
import type { TouchCtx } from "./touchTypes";
import { TouchWords } from "./touchWords";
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

const sndOpen = (): boolean => !!document.querySelector(".snd-panel.show");
const closeSnd = (): void => document.querySelector<HTMLElement>(".snd-btn")?.click();

export interface TouchWheels {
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
  private gearEntry: HTMLDivElement;
  private press: { id: number; x0: number; y0: number; timer: number; page: WheelPage; el: HTMLElement } | null = null;
  private oneId = -1;
  private qHeld = -1;
  private wordsT = 0;
  private readonly words = new TouchWords(() => this.labels.jumpLabel);
  private gBtn: HTMLDivElement;
  private jumpBtn: HTMLDivElement;
  private fBtn: HTMLDivElement;
  private cBtn: HTMLDivElement;
  private stowBtn: HTMLDivElement;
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
  private readonly risk: TouchConfirm;
  private readonly labels: TouchLabels;
  private readonly places: TouchPlaces;

  constructor(
    private o: {
      controls: Controls;
      canvas: HTMLCanvasElement;
      ctx: () => TouchCtx;
      wheels?: TouchWheels;
      guns?: TouchGuns;
      lowerGuard?: () => void;
      tags?: (n: number) => TouchTag[];
      pickTag?: (t: TouchTag) => boolean;
      indoors?: () => boolean;
      signBox?: ModeHooks["signBox"];
      camera?: () => THREE.Camera | null;
      heightAt?: (x: number, z: number) => number;
      cards?: [string, () => void][];
      toTitle?: () => void;
      qIdle?: () => boolean;
      holdOnly?: (send: () => void) => boolean;
      stow?: () => void;
    },
  ) {
    const st = document.createElement("style");
    st.id = "touch-css";
    st.textContent = TOUCH_CSS + QUIET_CSS;
    document.head.append(st);
    this.el = document.createElement("div");
    this.el.className = "tc";
    this.stickEl = div("tc-stick", this.el);
    this.knob = document.createElement("i");
    this.stickEl.append(this.knob);
    this.top = div("tc-top", this.el);
    this.menuBtn = div("b tc-menu", this.top);
    this.menuBtn.innerHTML = MENU_ICON;
    this.menuBtn.ariaLabel = "Menu";
    const swallow = (e: TouchEvent) => {
      e.preventDefault();
      e.stopPropagation();
    };
    this.menuBtn.addEventListener("touchstart", swallow, { passive: false });
    this.menuBtn.addEventListener("touchend", (e) => (swallow(e), this.setMenu(!this.menuOpen)), { passive: false });
    this.gearEntry = this.menuEntry(MENU.gear, () => this.openOne("equip", this.hBtn, -1, true));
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
      const leaving = driveActionOf(this.c.e, this.c.eKind);
      if (leaving === "bail" || leaving === "exit") tapKey("KeyE");
    });
    this.act = div("tc-act", this.el);
    this.jumpBtn = this.button(this.act, "tc-jump round", "Jump", "Space", "hold");
    this.fBtn = this.button(this.act, "tc-f round sm", "", "KeyF", "hold");
    this.cBtn = this.button(this.act, "tc-c sm", "", "KeyC", "hold");
    this.stowBtn = this.button(this.act, "tc-s round sm", "", STOW, "tap");
    show(this.stowBtn, false);
    this.gBtn = this.button(this.act, "tc-g round sm", "", "KeyG", "hold");
    setPicture(this.fBtn, "punch", "Punch");
    setPicture(this.gBtn, "aim", "Aim");
    this.eBtn = this.button(this.act, "tc-e", "", "KeyE", "hold");
    this.eBtn.innerHTML = `<span class="ic"></span><span class="tx"><span class="t"></span><span class="h"></span></span><i class="ring"></i>`;
    this.hBtn = div("b tc-h round sm", this.act);
    this.hBtn.innerHTML = `<span class="ic"></span><span class="cap"></span>`;
    this.emoBtn = div("b tc-emo round", this.act);
    this.emoBtn.innerHTML = `<span class="ic">${ICON.smile}</span>`;
    this.phBtn = div("b tc-ph round", this.act);
    this.phBtn.innerHTML = `<span class="ic">${ICON.phone}</span>`;
    this.phBtn.ariaLabel = "Phone";
    this.wheelButton(this.hBtn, "equip");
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
    this.risk = new TouchConfirm(this.eBtn, { holdOnly: o.holdOnly, goesOn: () => !!this.c.eHoldLong, walking: () => !!this.stick });
    this.labels = new TouchLabels(
      {
        e: this.eBtn,
        hands: this.hBtn,
        skis: this.cBtn,
        stow: this.stowBtn,
        jump: this.jumpBtn,
        emote: this.emoBtn,
        aim: this.gBtn,
        punch: this.fBtn,
        gear: this.gearEntry,
      },
      this.risk,
      () => !!this.o.wheels?.canEmoteNow(),
    );
    this.places = new TouchPlaces(this.el, this.phBtn, this.top);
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
      signBox: o.signBox,
      lowerGuard: o.lowerGuard,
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
    rot.innerHTML = "<b>Turn sideways</b><span>The fell is wider than it is tall.</span>";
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
    new TouchPages().listen();
    document.addEventListener("touchstart", this.eatSecondTap, { capture: true, passive: false });
    const lose = () => this.letGo();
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
    if (!c.playing) return this.hide();
    this.c = c;
    this.el.classList.add("on");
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
    show(this.pad, !covered && game && !c.camera && !this.m3.padOwned);
    show(this.xBtn, covered && !card);
    document.documentElement.classList.toggle("tc-cov", covered); // the (small, centred) minimap sits on menus otherwise
    show(this.stickEl, !covered);
    if (covered && this.stick) this.endStick();
    // a minigame pad hides the E / Q / JUMP buttons, so the prompt line no longer repeats them and must show
    if (game) document.documentElement.classList.remove("tc-dup");
    if (!covered && !game) this.labels.update(c, mode, this.menuOpen);
    const now = performance.now();
    if (now - this.wordsT > 250) {
      this.wordsT = now;
      this.words.now();
      this.readTask();
      this.places.update();
    }
    if (game && !this.m3.padOwned) this.buildPad(c);
    if (!this.stick) this.placeHome();
  }

  hide(): void {
    if (!this.el.classList.contains("on")) return;
    this.c = { ...this.c, playing: false };
    this.letGo();
    this.setMenu(false);
    this.el.classList.remove("on");
    document.documentElement.classList.remove("tc-cov", "hud-quiet", "drive-moving", "task-open");
  }

  private letGo(): void {
    this.endStick();
    this.looks.clear();
    this.m3.reset();
    this.risk.cancel();
    if (this.press) clearTimeout(this.press.timer), (this.press = null);
    this.qHeld = -1;
    for (const b of this.el.querySelectorAll(".dn")) b.classList.remove("dn");
    releaseAll();
  }

  private button(parent: HTMLElement, cls: string, label: string, code: string, kind: "tap" | "hold" | "wheel"): HTMLDivElement {
    const b = div(`b ${cls}`, parent);
    b.textContent = label;
    b.dataset.code = code;
    const down = (e: TouchEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (b === this.eBtn && this.risk.stopHold()) return;
      b.classList.add("dn");
      if (b === this.eBtn && this.risk.begin()) return;
      if (kind === "hold") sendKey(code, true);
    };
    const up = (e: TouchEvent) => {
      if (e.cancelable) e.preventDefault();
      e.stopPropagation();
      if (!b.classList.contains("dn")) return;
      b.classList.remove("dn");
      if (b === this.eBtn && this.risk.end(e.type === "touchend")) return;
      if (kind === "hold") sendKey(code, false);
      else if (code === STOW) e.type === "touchend" && this.labels.stowNamed() && this.o.stow?.();
      else if (kind === "tap") {
        tapKey(code === "Escape" && document.querySelector(".ph.show") ? "KeyO" : code);
        if (b === this.xBtn && e.type === "touchend") this.secondTap.closed(e.changedTouches[0], performance.now());
      } else this.wheel(code);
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

  private readonly secondTap = new SecondTap();
  private eatSecondTap = (e: TouchEvent): void => {
    if (!this.secondTap.eats(e.changedTouches[0], performance.now())) return;
    const c = this.o.ctx();
    if (c.overlay || c.wheel) return;
    e.preventDefault();
    e.stopPropagation();
  };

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
    const open = quiet && this.fold.isOpen(performance.now());
    if (root.contains("task-open") !== open) {
      root.toggle("task-open", open);
      this.wordsT = 0;
    }
    const bail = mode === "drive" && driveActionOf(c.e, c.eKind) === "bail";
    show(this.bailEntry, bail);
    show(this.radioEntry, !!c.radio);
    if (!this.menuOpen) return;
    const name = c.passenger ? "Jump out" : "Bail out";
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
      if (t.clientX >= r.left - JUMP_REACH && t.clientX <= r.right + JUMP_REACH && t.clientY >= r.top - JUMP_REACH && t.clientY <= r.bottom + JUMP_REACH)
        continue;
      b.classList.remove("dn");
      this.o.controls.dropCharge();
      sendKey("Space", false);
      return;
    }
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
        const equipQ = page === "equip" && !this.o.qIdle?.();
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
    this.pinchZoom();
    if (!dx && !dy) return;
    if (this.c.game) mouse("mousemove", document, 0, 0, { movementX: dx * GAME_AIM, movementY: dy * GAME_AIM });
    else {
      const k = LOOK * this.m3.lookScale();
      this.o.controls.mouseDX += dx * k;
      this.o.controls.mouseDY += dy * k;
    }
  };

  private spread = 0;
  /** Two fingers on the picture zoom it, one notch of the mouse wheel for every tenth they part or close. */
  private pinchZoom(): void {
    if (this.looks.size !== 2 || this.c.game) {
      this.spread = 0;
      return;
    }
    const [a, b] = this.looks.values();
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    if (this.spread === 0) this.spread = d;
    const notch = pinchNotch(this.spread, d);
    if (notch === 0) return;
    this.o.controls.wheel += notch;
    this.spread = d;
  }

  private onEnd = (e: TouchEvent): void => {
    e.preventDefault();
    this.spread = 0;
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

  private firstTap = (): void => {
    document.removeEventListener("touchend", this.firstTap, true);
    const d = document.documentElement as HTMLElement & { requestFullscreen?: (o?: FullscreenOptions) => Promise<void> };
    if (!PHONE || !document.fullscreenEnabled || !d.requestFullscreen || /iP(hone|ad|od)/.test(navigator.userAgent)) return;
    d.requestFullscreen({ navigationUI: "hide" })
      .then(() => (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.("landscape"))
      .catch(() => {});
  };
}

const STOW = "stow";
/** How far past its drawn edge the jump button takes a finger (its ::after in touchArc.ts). */
const JUMP_REACH = 16;
const LOOK = 2.4;
const RADIO_LEVELS = ["off", "low", "loud"];
const GAME_AIM = 1.2;
const R = 46;
const DEAD = 0.14;
const PALM_R = 38;

const HOLD_MS = 260;
const Q_DRAG_MS = 150;

function patchTexts(): void {
  const b = document.querySelector<HTMLElement>(".title [data-a=new]:only-child");
  if (b && /click/i.test(b.textContent ?? "")) b.textContent = "Tap to start";
}

export { TOUCH };
