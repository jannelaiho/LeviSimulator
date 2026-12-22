import { TOUCH } from "../ui/device";
import type { ScreenShare } from "./screen";

export const ZOOM_CSS = `
.vc-zoomb{position:fixed;left:54px;bottom:84px;z-index:60;height:34px;padding:0 10px;border-radius:var(--r);display:none;align-items:center;background:var(--plate);
  color:var(--paper);font:600 13px/1 var(--f-display);cursor:pointer}
.vc-zoomb.show{display:flex}
html.touch .vc-zoomb{left:50%;bottom:140px;transform:translateX(-50%);height:42px;padding:0 14px;font-size:14px;white-space:nowrap}
html.touch .vc-share:not(.show)~.vc-zoomb{bottom:92px}
html.tc-cov .vc-zoomb,html.tc-menu-open .vc-zoomb{display:none}
.vc-zoom{position:fixed;inset:0;z-index:200;display:none;flex-direction:column;background:rgba(3,6,10,.94)}
.vc-zoom.show{display:flex}
.vc-zoom header{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 14px;color:var(--paper);font:600 14px/1 var(--f-display)}
.vc-zoom button{height:36px;padding:0 14px;background:var(--sign);color:var(--ink);border:0;border-radius:var(--r-sm);font:600 13px/1 var(--f-display);cursor:pointer}
.vc-zoom video{flex:1;min-height:0;width:100%;object-fit:contain;background:#000}
`;

export interface ZoomView {
  sync(): void;
  close(): void;
  readonly open: boolean;
}

export function mountZoom(sh: ScreenShare): ZoomView {
  const btn = document.createElement("div");
  btn.className = "vc-zoomb";
  btn.textContent = "Zoom screen";
  const box = document.createElement("div");
  box.className = "vc-zoom";
  const cap = document.createElement("span");
  const close = document.createElement("button");
  close.textContent = TOUCH ? "Close" : "Close · Esc";
  const head = document.createElement("header");
  head.append(cap, close);
  const vid = document.createElement("video");
  vid.muted = true;
  vid.playsInline = true;
  box.append(head, vid);
  document.body.append(btn, box);

  const stopEvt = (e: Event) => e.stopPropagation();
  // a mouse press here must stay a press: it is what closes the pause menu, which would take Enter from a call
  btn.addEventListener("pointerdown", stopEvt);
  btn.addEventListener("mousedown", (e) => (e.preventDefault(), e.stopPropagation()));
  box.addEventListener("pointerdown", (e) => (e.preventDefault(), e.stopPropagation()));
  for (const el of [btn, box]) {
    el.addEventListener("touchstart", stopEvt, { passive: true });
    el.addEventListener("keydown", stopEvt);
  }
  let open = false;
  const show = (on: boolean) => {
    open = on;
    box.classList.toggle("show", on);
    if (!on) vid.srcObject = null;
    else sync();
  };
  const sync = () => {
    const live = sh.sharing || sh.viewing;
    btn.classList.toggle("show", live && !open);
    if (!live) return show(false);
    if (!open) return;
    cap.textContent = sh.presenting();
    if (vid.srcObject !== sh.video.srcObject) vid.srcObject = sh.video.srcObject;
    if (vid.paused) void vid.play().catch((e) => console.warn("[screen] zoom play", e));
  };
  btn.addEventListener("click", (e) => (e.stopPropagation(), show(true)));
  close.addEventListener("click", (e) => (e.stopPropagation(), show(false)));
  box.addEventListener("click", (e) => e.target === box && show(false));
  // capture phase: the game must not also read this Escape as a menu key
  window.addEventListener(
    "keydown",
    (e) => {
      if (!open) return;
      // the view covers the room: keys must not walk the player out of it unseen (key-ups still pass, so nothing sticks)
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.key === "Escape") show(false);
    },
    true,
  );
  return {
    sync,
    close: () => show(false),
    get open() {
      return open;
    },
  };
}
