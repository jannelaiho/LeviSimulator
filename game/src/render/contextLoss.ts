// iOS drops the context under memory pressure: a second loss in 10 minutes forces the lowest settings, a third stops reloading.
// In an art style the second loss goes back to today's look instead, and the count starts again.
import { styleCrashed } from "../art/styles";
import { MIN_GFX_KEY } from "../ui/device";
import { addCrash, mark } from "./crashLog";
import { rememberSmoothTrouble } from "./smoothEdges";

const LOST_KEY = "levisim.gfx.lost";

export function watchContextLoss(canvas: HTMLCanvasElement, save: () => boolean | void): void {
  let note: HTMLDivElement | null = null;
  let reloadT = 0;
  const show = (html: string) => {
    if (!note) {
      note = document.createElement("div");
      note.style.cssText =
        "position:fixed;inset:0;z-index:300;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;background:rgba(8,11,16,.86);color:var(--paper,#ffffff);font:600 15px/1.4 var(--f-body,sans-serif);text-align:center;padding:24px";
      document.body.append(note);
    }
    note.innerHTML = html;
  };
  canvas.addEventListener(
    "webglcontextlost",
    (e) => {
      e.preventDefault();
      let kept = false;
      try {
        kept = save() !== false;
      } catch (e) {
        console.warn("[gfx] could not save the trip", e);
      }
      const saved = kept ? "Your trip is saved." : "This browser would not save your trip.";
      rememberSmoothTrouble();
      const leftStyle = styleCrashed();
      if (leftStyle) mark(LOST_KEY, false);
      const lost = addCrash(LOST_KEY);
      if (lost >= 2) {
        try {
          localStorage.setItem(MIN_GFX_KEY, "1");
          localStorage.setItem("levisim.gfx", "low");
        } catch {}
      }
      console.warn(`[gfx] WebGL context lost (${lost} in 10 min)`);
      if (lost >= 3) {
        show(
          `<div style="font:600 26px/1 var(--f-display,sans-serif);color:var(--sign,#ff8a78)">Graphics ran out of memory</div><div>${saved} Close other tabs or apps, then try again.</div><button style="padding:12px 22px;border:0;background:var(--sign,#ff8a78);color:#232a33;font:600 18px/1 var(--f-display,sans-serif);">Try again</button>`,
        );
        note!.querySelector("button")!.addEventListener("click", () => location.reload());
        return;
      }
      show(
        `<div style="font:600 26px/1 var(--f-display,sans-serif);">Graphics reset, reloading…</div><div style="color:var(--muted,#a9bed0)">${leftStyle ? "Going back to the default look." : lost >= 2 ? "Switching to the lightest graphics." : saved}</div>`,
      );
      // give the browser a moment (a restore may come); reload either way: custom GPU resources don't come back
      reloadT = window.setTimeout(() => location.reload(), 1800);
    },
    false,
  );
  canvas.addEventListener("webglcontextrestored", () => {
    console.info("[gfx] WebGL context restored");
    if (!reloadT) return;
    clearTimeout(reloadT);
    reloadT = window.setTimeout(() => location.reload(), 300);
  });
}
