/**
 * The zoomed view of a shared screen: a full-window 2D overlay with its own video element on the same stream, so
 * the picture is as sharp as the stream itself instead of a texture seen from across the room. Anyone in the room
 * can open it, the sharer included; Esc, the close button or a tap on the backdrop closes it.
 */
import type { ScreenShare } from "./screen";

export const ZOOM_CSS = `
.vc-zoomb{position:fixed;left:54px;bottom:84px;z-index:60;height:34px;padding:0 10px;display:none;align-items:center;background:var(--plate);
  color:var(--paper);font:600 13px/1 var(--f-display);cursor:pointer}
.vc-zoomb.show{display:flex}
html.touch .vc-zoomb{left:50%;bottom:140px;transform:translateX(-50%);height:42px;padding:0 14px;font-size:14px;white-space:nowrap}
html.tc-cov .vc-zoomb,html.tc-menu-open .vc-zoomb{display:none}
.vc-zoom{position:fixed;inset:0;z-index:200;display:none;flex-direction:column;background:rgba(3,6,10,.94)}
.vc-zoom.show{display:flex}
.vc-zoom header{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:10px 14px;color:var(--paper);font:600 14px/1 var(--f-display)}
.vc-zoom button{height:36px;padding:0 14px;background:var(--sign);color:var(--ink);border:0;font:600 13px/1 var(--f-display);cursor:pointer}
.vc-zoom video{flex:1;min-height:0;width:100%;object-fit:contain;background:#000}
`;

export interface ZoomView {
  /** keep the button and the overlay in step with the share; call after any change */
  sync(): void;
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
  close.textContent = "Close · Esc";
  const head = document.createElement("header");
  head.append(cap, close);
  const vid = document.createElement("video");
  vid.muted = true;
  vid.playsInline = true;
  box.append(head, vid);
  document.body.append(btn, box);

  const stopEvt = (e: Event) => e.stopPropagation();
  for (const el of [btn, box]) {
    el.addEventListener("pointerdown", (e) => (e.preventDefault(), e.stopPropagation()));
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
    get open() {
      return open;
    },
  };
}
