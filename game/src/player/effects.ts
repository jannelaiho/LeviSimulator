import { BLACKOUT_FADE, BLACKOUT_TOTAL, type SimState } from "../sim";
import { dreaming } from "../sim/dream";
import { calmMotion } from "../comfort/motion";

const DREAM_IN = 1.2;
const DREAM_FILTER = "saturate(0.65) contrast(1.15) brightness(0.85)";

export const screenExtra = { blur: 0, drain: 0 };

export class ScreenEffects {
  private ghost: HTMLCanvasElement;
  private gctx: CanvasRenderingContext2D;
  private fade: HTMLDivElement;
  private lastFilter = "";
  private lastFade = -1;

  constructor(
    private gl: HTMLCanvasElement,
    parent: HTMLElement,
  ) {
    this.ghost = document.createElement("canvas");
    this.ghost.className = "fx-ghost";
    this.gctx = this.ghost.getContext("2d")!;
    this.fade = document.createElement("div");
    this.fade.className = "fx-fade screen-fade";
    parent.append(this.ghost, this.fade);
  }

  update(s: SimState, time: number): void {
    if (dreaming(s)) return this.dream(s.blackout!.dream!.t);
    const d = s.stats.intox / 100;
    const h = s.stats.hangover / 100;

    const blur = Math.max(0, d - 0.35) * 4 + h * 0.6 + screenExtra.blur;
    const sat = (1 + d * 0.7) * (1 - h * 0.75) * (1 - screenExtra.drain);
    const bright = 1 - h * 0.15;
    const calm = calmMotion();
    const hue = !calm && d > 0.6 ? Math.sin(time * 0.5) * (d - 0.6) * 40 : 0;
    const f = `blur(${blur.toFixed(1)}px) saturate(${sat.toFixed(2)}) brightness(${bright.toFixed(2)}) hue-rotate(${Math.round(hue)}deg)`;
    if (f !== this.lastFilter) {
      this.gl.style.filter = blur < 0.05 && Math.abs(sat - 1) < 0.02 && bright > 0.99 && hue === 0 ? "" : f;
      this.lastFilter = f;
    }

    const ghostA = calm ? 0 : Math.min(0.45, Math.max(0, (d - 0.45) * 1.1));
    if (ghostA > 0.01) {
      const w = this.gl.width >> 1;
      const hh = this.gl.height >> 1;
      if (this.ghost.width !== w || this.ghost.height !== hh) {
        this.ghost.width = w;
        this.ghost.height = hh;
      }
      this.gctx.drawImage(this.gl, 0, 0, w, hh);
      const off = 6 + 18 * d;
      this.ghost.style.opacity = ghostA.toFixed(2);
      this.ghost.style.transform = `translate(${(Math.sin(time * 0.8) * off).toFixed(1)}px, ${(Math.cos(time * 0.55) * off * 0.4).toFixed(1)}px)`;
      this.ghost.style.display = "block";
    } else if (this.ghost.style.display !== "none") {
      this.ghost.style.display = "none";
    }

    let fade = 0;
    if (s.blackout) {
      const t = s.blackout.t;
      fade =
        t < BLACKOUT_FADE ? t / BLACKOUT_FADE : t < BLACKOUT_FADE + 1 ? 1 : Math.max(0, 1 - (t - BLACKOUT_FADE - 1) / (BLACKOUT_TOTAL - BLACKOUT_FADE - 1));
    }
    this.setFade(fade);
  }

  private dream(t: number): void {
    if (this.lastFilter !== DREAM_FILTER) {
      this.gl.style.filter = DREAM_FILTER;
      this.lastFilter = DREAM_FILTER;
    }
    if (this.ghost.style.display !== "none") this.ghost.style.display = "none";
    this.setFade(Math.max(0, 1 - t / DREAM_IN));
  }

  private setFade(fade: number): void {
    if (Math.abs(fade - this.lastFade) > 0.01) {
      this.fade.style.opacity = fade.toFixed(2);
      this.fade.style.visibility = fade > 0 ? "visible" : "hidden";
      this.lastFade = fade;
    }
  }
}
