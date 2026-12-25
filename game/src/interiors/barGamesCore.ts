import { setHTML } from "../ui/setHtml";
import { keyText, pickName } from "../ui/keyLayout";
import { lookDelta } from "../ui/prefs";
import type * as THREE from "three";
import type { SimState } from "../sim/types";
import type { CameraRig } from "../player/cameraRig";
import { DartsGame } from "./darts";
import { ArmWrestle } from "./armwrestle";
import type { BarCtx, BarGame } from "./bargamesTypes";

import { stripEmoji } from "../ui/theme";
import { onTouch } from "../ui/touchTexts";

const CSS = `
.bg-hud{position:absolute;left:50%;top:16px;transform:translateX(-50%);min-width:300px;max-width:560px;padding:9px 16px 10px;text-align:center;display:none;z-index:6;pointer-events:none;font:400 14px/1.35 var(--f-body)}
.bg-hud.show{display:block}
.bg-hud .t{font:600 22px/1 var(--f-display);color:var(--sign);padding-top:3px}
.bg-hud .m{margin-top:4px;color:var(--paper)}
.bg-hud .h{margin-top:5px;font:600 12px/1.2 var(--f-display);color:var(--muted)}
.bg-hud .h b{color:var(--paper)}
.bg-hud .opt{display:block;margin:3px 0;color:var(--paper)}
.bg-hud .opt b{display:inline-block;min-width:18px;margin-right:6px;padding:2px 4px 0;box-sizing:border-box;background:var(--paper);color:var(--ink);border-radius:2px;font:600 14px/16px var(--f-display)}
html.phone.touch .bg-hud:has(.opt){min-width:480px}
html.phone.touch .bg-hud .opt{display:inline-flex;width:calc(50% - 8px);min-height:67px;margin:4px;box-sizing:border-box;vertical-align:top} /* 44 px under the phone zoom (.66) */
.bg-ret{position:absolute;width:30px;height:30px;margin:-15px 0 0 -15px;border:2px solid rgba(255,255,255,.9);border-radius:50%;display:none;z-index:5;pointer-events:none;box-shadow:0 0 0 1px #000}
.bg-ret:before,.bg-ret:after{content:"";position:absolute;background:var(--bad)}
.bg-ret:before{left:13px;top:-6px;width:2px;height:38px}
.bg-ret:after{top:13px;left:-6px;height:2px;width:38px}
.bg-meter{position:absolute;left:50%;bottom:110px;transform:translateX(-50%);width:420px;display:none;z-index:6;pointer-events:none}
.bg-meter.show{display:block}
.bg-meter .bar{position:relative;height:14px;background:linear-gradient(90deg,var(--bad) 0 33%,var(--ink) 33% 67%,var(--good) 67%);box-shadow:0 0 0 2px var(--ink)}
.bg-meter .knob{position:absolute;top:-6px;width:6px;height:26px;margin-left:-3px;background:var(--paper);box-shadow:0 0 0 1px var(--ink)}
.bg-meter .pulse{margin:12px auto 0;width:56px;height:56px;border-radius:50%;border:3px solid var(--sign);box-sizing:border-box}
.bg-meter .lab{display:flex;justify-content:space-between;font:600 13px/1 var(--f-display);color:var(--paper);text-shadow:var(--outline);margin-top:6px}
`;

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

  pick(title: string, line: string, opts: { label: string; v: number }[], cb: (v: number | null) => void): void {
    this.picking = { opts, cb };
    this.show(
      title,
      line + opts.map((o, i) => `<span class="opt"><b>${pickName(i)}</b> ${o.label}</span>`).join(""),
      `<b>1</b>${opts.length > 1 ? `–<b>${opts.length}</b>` : ""} choose · <b>Esc</b> never mind`,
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
    setHTML(this.hud, `<div class="t">${stripEmoji(title)}</div><div class="m">${msg}</div>${help ? `<div class="h">${keyText(onTouch(help))}</div>` : ""}`);
    this.hud.classList.add("show");
    this.closeAt = 0;
  }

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

export class BarGamesCore {
  readonly ui: BarUi;
  readonly darts: DartsGame;
  readonly arm: ArmWrestle;
  private last: SimState | null = null;

  constructor(ctx: BarCtx, parent: HTMLElement) {
    this.ui = new BarUi(parent);
    this.darts = new DartsGame(ctx, this.ui);
    this.arm = new ArmWrestle(ctx, this.ui);
    addEventListener("keydown", this.onKey, true);
    addEventListener("keyup", (e) => this.game?.release?.(e.code), true);
    addEventListener("blur", () => this.game?.release?.());
    addEventListener("mousedown", this.onMouseDown, true);
    document.addEventListener("mousemove", this.onMove);
  }

  private get game(): BarGame | null {
    return this.darts.running ? this.darts : this.arm.running ? this.arm : null;
  }

  get busy(): boolean {
    return this.ui.isPicking || !!this.game;
  }

  frame(dt: number, s: SimState, camera: THREE.PerspectiveCamera, rig: CameraRig): void {
    this.last = s;
    this.ui.tick();
    this.darts.frame(dt, s, camera, rig);
    this.arm.frame(dt, s, camera, rig);
  }

  abort(): void {
    if (this.ui.isPicking) this.ui.pickKey("Escape");
    this.game?.quit(this.last);
    this.ui.hide();
  }

  private onKey = (e: KeyboardEvent): void => {
    if (!this.busy) return;
    if (/^F\d+$/.test(e.code)) return;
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
    const l = lookDelta(e.movementX || 0, e.movementY || 0);
    this.game?.mouse(l.dx, l.dy);
  };
}
