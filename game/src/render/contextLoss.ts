/**
 * (mobile) WebGL context loss: iOS drops the context (or the tab) when the GPU / memory budget is blown.
 *
 * On loss: preventDefault (so a restore is possible), save the trip, show a short note, then reload once the
 * browser settles (three.js cannot rebuild every custom texture / render target by itself). Losses are counted
 * in localStorage: the second one within 10 minutes switches to the lowest settings for good (MIN_GFX_KEY,
 * read by ui/device.ts + render/budget.ts), and a third one in a short time stops reloading (no crash loop):
 * the note then offers a manual retry instead.
 */
import { MIN_GFX_KEY } from "../ui/device";

const LOST_KEY = "levisim.gfx.lost";
const WINDOW_MS = 10 * 60 * 1000;

function losses(): number[] {
  try {
    const a = JSON.parse(localStorage.getItem(LOST_KEY) ?? "[]") as number[];
    return Array.isArray(a) ? a.filter((t) => Date.now() - t < WINDOW_MS) : [];
  } catch {
    return [];
  }
}

export function watchContextLoss(canvas: HTMLCanvasElement, save: () => void): void {
  let note: HTMLDivElement | null = null;
  let reloadT = 0;
  const show = (html: string) => {
    if (!note) {
      note = document.createElement("div");
      note.style.cssText =
        "position:fixed;inset:0;z-index:300;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;background:rgba(8,11,15,.86);color:var(--paper,#f4f1e8);font:600 15px/1.4 var(--f-body,sans-serif);text-align:center;padding:24px";
      document.body.append(note);
    }
    note.innerHTML = html;
  };
  canvas.addEventListener(
    "webglcontextlost",
    (e) => {
      e.preventDefault(); // allows webglcontextrestored
      try {
        save();
      } catch {
        /* keep going */
      }
      const list = [...losses(), Date.now()];
      try {
        localStorage.setItem(LOST_KEY, JSON.stringify(list));
        if (list.length >= 2) {
          localStorage.setItem(MIN_GFX_KEY, "1"); // lowest settings from now on (ui/device.ts LOW_END, render/budget.ts)
          localStorage.setItem("levisim.gfx", "low");
        }
      } catch {
        /* private mode: no memory, still reload once */
      }
      console.warn(`[gfx] WebGL context lost (${list.length} in 10 min)`);
      if (list.length >= 3) {
        show(
          `<div style="font:700 26px/1 var(--f-display,sans-serif);text-transform:uppercase;color:var(--sign,#ffc400)">Graphics ran out of memory</div><div>Your trip is saved. Close other tabs or apps, then try again.</div><button style="padding:12px 22px;border:0;background:var(--sign,#ffc400);color:#11161c;font:700 18px/1 var(--f-display,sans-serif);text-transform:uppercase">Try again</button>`,
        );
        note!.querySelector("button")!.addEventListener("click", () => location.reload());
        return;
      }
      show(
        `<div style="font:700 26px/1 var(--f-display,sans-serif);text-transform:uppercase">Graphics reset, reloading…</div><div style="color:var(--muted,#9aa5b1)">${list.length >= 2 ? "Switching to the lightest graphics." : "Your trip is saved."}</div>`,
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
