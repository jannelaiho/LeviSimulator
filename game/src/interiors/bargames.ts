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
import * as THREE from "three";
import type { Command, SimState } from "../sim/types";
import { registerAction, PRIORITY } from "../player/actions";
import type { CameraRig } from "../player/cameraRig";
import type { InteriorLayout } from "./layout";
import type { InteriorLife } from "./life";
import { DartsGame } from "./darts";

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

const CSS = `
.bg-hud{position:absolute;left:50%;top:14px;transform:translateX(-50%);min-width:300px;max-width:560px;padding:8px 14px;text-align:center;display:none;z-index:6;pointer-events:none;font-size:14px}
.bg-hud.show{display:block}
.bg-hud .t{font-weight:700;color:#ffd27a;font-size:15px}
.bg-hud .m{margin-top:3px;color:#fff}
.bg-hud .h{margin-top:4px;font-size:11px;color:#9fb3d8}
.bg-hud .opt{display:block;margin:3px 0;color:#fff}
.bg-hud .opt b{color:#ffd27a}
.bg-ret{position:absolute;width:30px;height:30px;margin:-15px 0 0 -15px;border:2px solid rgba(255,255,255,.85);border-radius:50%;display:none;z-index:5;pointer-events:none;box-shadow:0 0 4px #000}
.bg-ret:before,.bg-ret:after{content:"";position:absolute;background:rgba(255,80,60,.95)}
.bg-ret:before{left:13px;top:-6px;width:2px;height:38px}
.bg-ret:after{top:13px;left:-6px;height:2px;width:38px}
.bg-meter{position:absolute;left:50%;bottom:110px;transform:translateX(-50%);width:420px;display:none;z-index:6;pointer-events:none}
.bg-meter.show{display:block}
.bg-meter .bar{position:relative;height:16px;border-radius:8px;background:linear-gradient(90deg,#c8262a,#3a3a3a 50%,#1f8a3c);border:1px solid #000}
.bg-meter .knob{position:absolute;top:-5px;width:6px;height:26px;margin-left:-3px;background:#fff;border-radius:3px;box-shadow:0 0 5px #000}
.bg-meter .pulse{margin:12px auto 0;width:56px;height:56px;border-radius:50%;border:3px solid #ffd27a;box-sizing:border-box}
.bg-meter .lab{display:flex;justify-content:space-between;font-size:12px;color:#fff;text-shadow:0 1px 2px #000;margin-top:3px}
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
    this.show(title, line + opts.map((o, i) => `<span class="opt"><b>${i + 1}</b> ${o.label}</span>`).join(""), "<b>1</b>–<b>" + opts.length + "</b> choose · <b>Esc</b> never mind");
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
    this.hud.innerHTML = `<div class="t">${title}</div><div class="m">${msg}</div>${help ? `<div class="h">${help}</div>` : ""}`;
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
  private last: SimState | null = null;

  constructor(private ctx: BarCtx, parent: HTMLElement) {
    this.ui = new BarUi(parent);
    this.darts = new DartsGame(ctx, this.ui);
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
    // TODO(bargames): arm wrestling (armwrestle.ts) not finished yet; the games-room table + local are decor for now
  }

  private get game(): BarGame | null {
    return this.darts.running ? this.darts : null;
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
    this.game?.mouse(e.movementX || 0, e.movementY || 0);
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
