/**
 * (bargames) Bar minigames controller: darts at the oche (darts.ts) and arm wrestling at the games-room
 * table (armwrestle.ts), both in the bar's games room (layout.ts gamesRoom).
 *
 * E (registerAction, above the plain interior actions) opens a small bet picker, then the game takes over
 * input like karaoke does: a capture-phase key / mouse listener swallows everything while it runs, so WASD,
 * Q, Esc (pause), punches etc. never reach the rest of the game. The client only renders and judges; the
 * result goes to the sim as one { type: "bargame" } command (src/sim/bargames.ts) that moves the money,
 * fun and energy. InteriorSystem calls frame() after it has placed the indoor camera.
 */
import { lookDelta } from "../ui/prefs"; // (settings)
import type * as THREE from "three";
import type { Command, SimState } from "../sim/types";
import { registerAction, PRIORITY } from "../player/actions";
import type { CameraRig } from "../player/cameraRig";
import type { InteriorLayout } from "./layout";
import type { InteriorLife } from "./life";
import { DartsGame } from "./darts";
import { ArmWrestle } from "./armwrestle";

export interface BarCtx {
  push(cmd: Command): void;
  life: InteriorLife;
  scene: THREE.Scene;
  /** layout of the room the player is in */
  layout(s: SimState): InteriorLayout | null;
}

/** One minigame (darts / arm wrestling). */
export interface BarGame {
  readonly running: boolean;
  frame(dt: number, s: SimState, camera: THREE.PerspectiveCamera, rig: CameraRig): void;
  key(code: string): void;
  click(): void;
  mouse(dx: number, dy: number): void;
  /** Esc / left the room: end now (a running bet counts as a forfeit) */
  quit(s: SimState | null): void;
}

import { stripEmoji } from "../ui/theme";

const CSS = `
.bg-hud{position:absolute;left:50%;top:16px;transform:translateX(-50%);min-width:300px;max-width:560px;padding:9px 16px 10px;text-align:center;display:none;z-index:6;pointer-events:none;font:400 14px/1.35 var(--f-body)}
.bg-hud.show{display:block}
.bg-hud .t{font:700 22px/1 var(--f-display);letter-spacing:.03em;text-transform:uppercase;color:var(--sign);padding-top:3px}
.bg-hud .m{margin-top:4px;color:var(--paper)}
.bg-hud .h{margin-top:5px;font:600 12px/1.2 var(--f-display);letter-spacing:.08em;text-transform:uppercase;color:var(--muted)}
.bg-hud .h b{color:var(--paper)}
.bg-hud .opt{display:block;margin:3px 0;color:var(--paper)}
.bg-hud .opt b{display:inline-block;min-width:18px;margin-right:6px;padding:2px 4px 0;box-sizing:border-box;background:var(--paper);color:var(--ink);border-radius:2px;font:700 14px/16px var(--f-display)}
.bg-ret{position:absolute;width:30px;height:30px;margin:-15px 0 0 -15px;border:2px solid rgba(255,255,255,.9);border-radius:50%;display:none;z-index:5;pointer-events:none;box-shadow:0 0 0 1px #000}
.bg-ret:before,.bg-ret:after{content:"";position:absolute;background:var(--bad)}
.bg-ret:before{left:13px;top:-6px;width:2px;height:38px}
.bg-ret:after{top:13px;left:-6px;height:2px;width:38px}
.bg-meter{position:absolute;left:50%;bottom:110px;transform:translateX(-50%);width:420px;display:none;z-index:6;pointer-events:none}
.bg-meter.show{display:block}
.bg-meter .bar{position:relative;height:14px;background:linear-gradient(90deg,var(--bad) 0 33%,var(--ink) 33% 67%,var(--good) 67%);box-shadow:0 0 0 2px var(--ink)}
.bg-meter .knob{position:absolute;top:-6px;width:6px;height:26px;margin-left:-3px;background:var(--paper);box-shadow:0 0 0 1px var(--ink)}
.bg-meter .pulse{margin:12px auto 0;width:56px;height:56px;border-radius:50%;border:3px solid var(--sign);box-sizing:border-box}
.bg-meter .lab{display:flex;justify-content:space-between;font:600 13px/1 var(--f-display);letter-spacing:.08em;text-transform:uppercase;color:var(--paper);text-shadow:var(--outline);margin-top:6px}
`;

/** Shared HUD bits: top panel, darts reticle, arm-wrestling meter. */
export class BarUi {
  readonly hud: HTMLDivElement;
  readonly ret: HTMLDivElement;
  readonly meter: HTMLDivElement;
  readonly knob: HTMLDivElement;
  readonly pulse: HTMLDivElement;
  readonly labs: HTMLDivElement;
  private picking: { opts: { label: string; v: number }[]; cb: (v: number | null) => void } | null = null;
  private closeAt = 0;

  constructor(parent: HTMLElement) {
    if (!document.getElementById("bg-css")) {
      const st = document.createElement("style");
      st.id = "bg-css";
      st.textContent = CSS;
      document.head.append(st);
    }
    this.hud = document.createElement("div");
    this.hud.className = "panel bg-hud";
    this.ret = document.createElement("div");
    this.ret.className = "bg-ret";
    this.meter = document.createElement("div");
    this.meter.className = "bg-meter";
    this.meter.innerHTML = `<div class="bar"><div class="knob"></div></div><div class="lab"><span></span><span></span></div><div class="pulse"></div>`;
    this.knob = this.meter.querySelector(".knob")!;
    this.pulse = this.meter.querySelector(".pulse")!;
    this.labs = this.meter.querySelector(".lab")!;
    parent.append(this.hud, this.ret, this.meter);
  }

  get isPicking(): boolean {
    return !!this.picking;
  }

  /** "1..n: option" picker in the top panel; Esc = null. */
  pick(title: string, line: string, opts: { label: string; v: number }[], cb: (v: number | null) => void): void {
    this.picking = { opts, cb };
    this.show(
      title,
      line + opts.map((o, i) => `<span class="opt"><b>${i + 1}</b> ${o.label}</span>`).join(""),
      "<b>1</b>–<b>" + opts.length + "</b> choose · <b>Esc</b> never mind",
    );
  }

  pickKey(code: string): void {
    const p = this.picking;
    if (!p) return;
    let v: number | null | undefined;
    if (code === "Escape" || code === "KeyE") v = null;
    else {
      const m = /^(?:Digit|Numpad)(\d)$/.exec(code);
      if (m && +m[1] >= 1 && +m[1] <= p.opts.length) v = p.opts[+m[1] - 1].v;
    }
    if (v === undefined) return;
    this.picking = null;
    this.hide();
    p.cb(v);
  }

  show(title: string, msg: string, help = ""): void {
    this.hud.innerHTML = `<div class="t">${stripEmoji(title)}</div><div class="m">${msg}</div>${help ? `<div class="h">${help}</div>` : ""}`;
    this.hud.classList.add("show");
    this.closeAt = 0;
  }

  /** Leave the panel up a moment (result line), then hide it. */
  linger(sec: number): void {
    this.closeAt = performance.now() + sec * 1000;
  }

  hide(): void {
    this.hud.classList.remove("show");
    this.ret.style.display = "none";
    this.meter.classList.remove("show");
    this.closeAt = 0;
  }

  tick(): void {
    if (this.closeAt && performance.now() > this.closeAt) this.hide();
  }
}

export class BarGames {
  readonly ui: BarUi;
  readonly darts: DartsGame;
  readonly arm: ArmWrestle;
  private last: SimState | null = null;

  constructor(
    private ctx: BarCtx,
    parent: HTMLElement,
  ) {
    this.ui = new BarUi(parent);
    this.darts = new DartsGame(ctx, this.ui);
    this.arm = new ArmWrestle(ctx, this.ui);
    addEventListener("keydown", this.onKey, true);
    addEventListener("mousedown", this.onMouseDown, true);
    document.addEventListener("mousemove", this.onMove);
    registerAction({
      id: "bar:darts",
      priority: PRIORITY.interior + 5,
      where: "indoors",
      label: (s) => (this.busy ? "" : this.darts.available(s) ? `🎯 Darts: ${this.darts.offer(s)}` : null),
      run: (s) => {
        if (this.busy) return true;
        if (!this.darts.available(s)) return false;
        this.darts.open(s);
      },
    });
    registerAction({
      id: "bar:arm",
      priority: PRIORITY.interior + 5,
      where: "indoors",
      label: (s) => (this.busy ? "" : this.arm.available(s) ? `💪 Arm wrestle ${this.arm.offer(s)}` : null),
      run: (s) => {
        if (this.busy) return true;
        if (!this.arm.available(s)) return false;
        this.arm.open(s);
      },
    });
  }

  private get game(): BarGame | null {
    return this.darts.running ? this.darts : this.arm.running ? this.arm : null;
  }

  /** a game or a bet picker owns the input */
  get busy(): boolean {
    return this.ui.isPicking || !!this.game;
  }

  /** After the interior camera is placed (InteriorSystem.frame). */
  frame(dt: number, s: SimState, camera: THREE.PerspectiveCamera, rig: CameraRig): void {
    this.last = s;
    this.ui.tick();
    this.darts.frame(dt, s, camera, rig);
    this.arm.frame(dt, s, camera, rig);
  }

  /** The room went away (left, loaded a save...). */
  abort(): void {
    if (this.ui.isPicking) this.ui.pickKey("Escape");
    this.game?.quit(this.last);
    this.ui.hide();
  }

  private onKey = (e: KeyboardEvent): void => {
    if (!this.busy) return;
    if (/^F\d+$/.test(e.code)) return; // browser keys (F5, F11, F12)
    e.stopImmediatePropagation();
    e.preventDefault();
    if (e.repeat) return;
    if (this.ui.isPicking) return this.ui.pickKey(e.code);
    this.game?.key(e.code);
  };

  private onMouseDown = (e: MouseEvent): void => {
    const g = this.game;
    if (!g || e.button !== 0 || (e.target as HTMLElement | null)?.tagName !== "CANVAS") return;
    e.stopImmediatePropagation();
    g.click();
  };

  private onMove = (e: MouseEvent): void => {
    const l = lookDelta(e.movementX || 0, e.movementY || 0); // (settings) invert / sensitivity
    this.game?.mouse(l.dx, l.dy);
  };
}

/** Small deterministic hash -> 0..1 (names, NPC strength per venue). */
export function h01(str: string, k = 0): number {
  let h = 2166136261 ^ k;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  h ^= h >>> 13;
  h = Math.imul(h, 0x5bd1e995);
  return ((h ^ (h >>> 15)) >>> 0) / 4294967296;
}

/** Gaussian (Box-Muller) from a 0..1 source. */
export function gauss(r: () => number): number {
  const u = Math.max(1e-9, r());
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r());
}
