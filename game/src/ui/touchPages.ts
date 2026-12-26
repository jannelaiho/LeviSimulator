import { keyCodeOf } from "../social/keyHint";
import { mouse, sendKey } from "./touchKeys";

function keycapOf(t: HTMLElement): { el: HTMLElement; code: string } | null {
  const row = t.closest<HTMLElement>(".bg-hud .opt, .mg .extra > div");
  const cap = row ? row.querySelector("b") : t.closest<HTMLElement>(".bg-hud b, .mg .help b, .mg .extra b, .so-line b");
  const code = cap && keyCodeOf(cap);
  return code ? { el: row ?? cap, code } : null;
}

/** Fingers on the big map (drag and pinch) and on the key names that menus and mini-games print. */
export class TouchPages {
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

  listen(): void {
    document.addEventListener("touchstart", this.onDocStart, { capture: true, passive: false });
    document.addEventListener("touchmove", this.onDocMove, { capture: true, passive: false });
    document.addEventListener("touchend", this.onDocEnd, { capture: true, passive: false });
  }
}
