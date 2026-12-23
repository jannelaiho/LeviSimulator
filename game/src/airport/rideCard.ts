import type { AppContext } from "../features/context";
import { FilmFrame } from "../cutscene/film";
import { bindHoldSkip } from "../cutscene/holdSkip";
import { freezeInput } from "../player/freezeInput";
import type { SimState } from "../sim";

/** The black card of a ride into Levi. Like the film after it, it has the screen and every key to itself. */
export class RideCard {
  private trip: SimState | null = null;
  private veil = document.createElement("div");
  private film: FilmFrame;

  constructor(
    private ctx: AppContext,
    fadeMs: number,
  ) {
    this.film = new FilmFrame(ctx.app);
    this.veil.className = "screen-fade";
    this.veil.style.cssText = `position:fixed;inset:0;z-index:41;background:#000;opacity:0;pointer-events:none;transition:opacity ${fadeMs}ms ease;display:flex;align-items:center;justify-content:center;padding:0 12%;color:#e8eef6;font:500 clamp(15px,2.4vw,22px)/1.45 system-ui,sans-serif;text-align:center`;
    ctx.app.append(this.veil);
    const bound = bindHoldSkip(
      ctx.app,
      () => this.up,
      () => false,
      () => {},
    );
    ctx.onTick("beforeStep", (t) => {
      if (this.up) freezeInput(t.input);
    });
    ctx.onFrame("late", () => {
      if (this.trip && !this.up) this.release();
    });
    ctx.onPromptOverride(() => (this.up ? "" : null));
    ctx.onDispose(() => {
      bound.dispose();
      this.film.dispose();
      this.veil.remove();
    });
  }

  private get up(): boolean {
    return !!this.trip && this.ctx.playing() && this.ctx.state() === this.trip;
  }

  show(trip: SimState, text: string): void {
    this.trip = trip;
    this.veil.textContent = text;
    this.veil.style.opacity = "1";
    this.film.open(false);
  }

  hide(): void {
    this.veil.style.opacity = "0";
    this.release();
  }

  private release(): void {
    this.trip = null;
    this.film.close();
  }
}
