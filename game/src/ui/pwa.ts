import { IOS, TOUCH } from "./device";
import { settingGroup } from "./settingToggle";

type FsDoc = Document & { webkitFullscreenEnabled?: boolean; webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => void };
type FsEl = HTMLElement & { webkitRequestFullscreen?: () => void };

export const STANDALONE =
  typeof window !== "undefined" &&
  (!!(navigator as Navigator & { standalone?: boolean }).standalone ||
    !!window.matchMedia?.("(display-mode: standalone)").matches ||
    !!window.matchMedia?.("(display-mode: fullscreen)").matches);

export function canFullscreen(): boolean {
  if (STANDALONE || typeof document === "undefined") return false;
  const d = document as FsDoc;
  const el = document.documentElement as FsEl;
  return (!!d.fullscreenEnabled && !!el.requestFullscreen) || (!!d.webkitFullscreenEnabled && !!el.webkitRequestFullscreen);
}

export function isFullscreen(): boolean {
  const d = document as FsDoc;
  return !!(d.fullscreenElement || d.webkitFullscreenElement);
}

export function toggleFullscreen(): void {
  const d = document as FsDoc;
  if (isFullscreen()) {
    if (d.exitFullscreen) void d.exitFullscreen().catch(() => {});
    else d.webkitExitFullscreen?.();
    return;
  }
  const el = document.documentElement as FsEl;
  const lock = () => {
    if (!TOUCH) return;
    const o = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
    o?.lock?.("landscape").catch(() => {});
  };
  if (el.requestFullscreen) void el.requestFullscreen({ navigationUI: "hide" }).then(lock, () => {});
  else el.webkitRequestFullscreen?.();
}

function onFsChange(cb: () => void): void {
  cb();
  document.addEventListener("fullscreenchange", cb);
  document.addEventListener("webkitfullscreenchange", cb);
}

const fsLabel = () => (isFullscreen() ? "Exit full screen" : "Full screen");

export function touchFullscreenEntry(parent: HTMLElement, done: () => void): void {
  if (!canFullscreen()) return;
  const b = document.createElement("div");
  b.className = "b tc-fs";
  parent.append(b);
  onFsChange(() => (b.textContent = fsLabel()));
  b.addEventListener("touchstart", (e) => (e.preventDefault(), e.stopPropagation(), b.classList.add("dn")), { passive: false });
  const up = (e: TouchEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!b.classList.contains("dn")) return;
    b.classList.remove("dn");
    if (e.type === "touchend") toggleFullscreen();
    done();
  };
  b.addEventListener("touchend", up, { passive: false });
  b.addEventListener("touchcancel", up, { passive: false });
}

const CSS = `
.snd-panel .pwa-row{display:flex;gap:6px;margin:8px 0 2px}
.snd-panel .pwa-row button{flex:1;min-height:32px;padding:0 8px;border:0;border-radius:var(--r-sm);background:var(--frost);color:var(--paper);font:600 var(--t-body)/1 var(--f-display);cursor:pointer}
.snd-panel .pwa-row button:hover{background:var(--sign);color:var(--ink)}
.title .a2hs{display:flex;align-items:center;gap:10px;margin:12px 0 0;padding:6px 6px 4px 10px;border-radius:var(--r);background:var(--plate);color:var(--paper);font:400 14px/1.3 var(--f-body);pointer-events:auto}
.title .a2hs button{border:0;background:none;color:var(--muted);font:600 18px/1 var(--f-display);padding:2px 6px;cursor:pointer}
/* landscape notch side: fixed plates that hug the right edge */
html.touch .gun-ammo,html.touch .hunt-lic{right:calc(16px + env(safe-area-inset-right))}
html.touch .money-pops{right:calc(18px + env(safe-area-inset-right))}
`;

const HINT_KEY = "levisim.a2hs.hint";

export function initPwa(title: HTMLElement | null): void {
  const st = document.createElement("style");
  st.textContent = CSS;
  document.head.append(st);
  if (STANDALONE) document.documentElement.classList.add("standalone");

  const box = settingGroup("picture");
  const fs = !TOUCH && canFullscreen();
  if (box && (fs || STANDALONE)) {
    const row = document.createElement("div");
    row.className = "pwa-row";
    if (fs) {
      const b = document.createElement("button");
      b.className = "pwa-fs";
      onFsChange(() => (b.textContent = fsLabel()));
      b.addEventListener("click", () => toggleFullscreen());
      row.append(b);
    }
    if (STANDALONE) {
      const b = document.createElement("button");
      b.className = "pwa-reload";
      b.textContent = "Reload game";
      b.addEventListener("click", () => location.reload());
      row.append(b);
    }
    box.append(row);
  }

  if (!title || !IOS || STANDALONE || canFullscreen() || safeGet(HINT_KEY)) return;
  const h = document.createElement("div");
  h.className = "a2hs";
  h.innerHTML = `<span>For full screen: Share → Add to Home Screen</span><button aria-label="Dismiss">×</button>`;
  const off = () => {
    safeSet(HINT_KEY, "1");
    h.remove();
    mo.disconnect();
  };
  h.querySelector("button")!.addEventListener("click", (e) => (e.stopPropagation(), off()));
  h.addEventListener("click", (e) => e.stopPropagation());
  const slot = title.querySelector(".title-slot");
  title.insertBefore(h, slot);
  const mo = new MutationObserver(() => !title.classList.contains("show") && off());
  mo.observe(title, { attributes: true, attributeFilter: ["class"] });
}

function safeGet(k: string): string | null {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
}
function safeSet(k: string, v: string): void {
  try {
    localStorage.setItem(k, v);
  } catch {}
}
