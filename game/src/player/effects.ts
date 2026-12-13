/** Screen effects: drunk blur/saturation, double vision ghost, hangover desaturation, blackout fade, the blackout dream's grade. */
import { BLACKOUT_FADE, BLACKOUT_TOTAL, type SimState } from "../sim";
import { dreaming } from "../sim/dream";

/** the dream fades in from black over this many seconds, drained of colour */
const DREAM_IN = 1.2;
const DREAM_FILTER = "saturate(0.45) contrast(1.2) brightness(0.65)";

/**
 * Extra blur (CSS px) and colour loss (0..1) asked for by other features, such as the cold in the avanto, folded
 * into the one canvas filter here so they add to the drunk blur instead of overwriting it.
 */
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
    this.fade.className = "fx-fade";
    parent.append(this.ghost, this.fade);
  }

  update(s: SimState, time: number): void {
    if (dreaming(s)) return this.dream(s.blackout!.dream!.t);
    const d = s.stats.intox / 100;
    const h = s.stats.hangover / 100;

    const blur = Math.max(0, d - 0.35) * 4 + h * 0.6 + screenExtra.blur;
    const sat = (1 + d * 0.7) * (1 - h * 0.75) * (1 - screenExtra.drain);
    const bright = 1 - h * 0.15;
    const hue = d > 0.6 ? Math.sin(time * 0.5) * (d - 0.6) * 40 : 0;
    const f = `blur(${blur.toFixed(1)}px) saturate(${sat.toFixed(2)}) brightness(${bright.toFixed(2)}) hue-rotate(${Math.round(hue)}deg)`;
    if (f !== this.lastFilter) {
      this.gl.style.filter = blur < 0.05 && Math.abs(sat - 1) < 0.02 && bright > 0.99 && hue === 0 ? "" : f;
      this.lastFilter = f;
    }

    const ghostA = Math.min(0.45, Math.max(0, (d - 0.45) * 1.1));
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
      this.lastFade = fade;
    }
  }
}
