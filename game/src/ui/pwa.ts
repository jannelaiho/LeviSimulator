/**
 * (pwa) Installed web app ("Add to Home Screen") and full screen.
 *
 *  - Full screen: Android / desktop / iPad have the Fullscreen API. The entry sits in the touch Menu
 *    (touchFullscreenEntry, from src/ui/touch.ts) and in the desktop Sound & settings panel. Hidden where the API is
 *    missing (iPhone Safari) and when the game already runs as an installed app.
 *  - iPhone Safari has no page full screen: a home-screen web app runs without browser bars instead. The title
 *    screen says so once ("For full screen: Share → Add to Home Screen"), remembered in localStorage.
 *  - Installed app (no browser reload button): the settings panel gets a "Reload game" row.
 * The manifest and icons live in public/ (manifest.webmanifest, icons/), served with headers from public/_headers.
 * No service worker / offline cache on purpose: the game needs its server and big assets, stale caches would hurt.
 */
import { IOS, TOUCH } from "./device";

type FsDoc = Document & { webkitFullscreenEnabled?: boolean; webkitFullscreenElement?: Element | null; webkitExitFullscreen?: () => void };
type FsEl = HTMLElement & { webkitRequestFullscreen?: () => void };

/** Running as an installed home-screen app (checked once at start-up, before any page full screen). */
export const STANDALONE =
  typeof window !== "undefined" &&
  (!!(navigator as Navigator & { standalone?: boolean }).standalone ||
    !!window.matchMedia?.("(display-mode: standalone)").matches ||
    !!window.matchMedia?.("(display-mode: fullscreen)").matches);

/** The page can go full screen (not iPhone Safari, not an installed app that already is). */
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

/** Enter (and try to lock landscape on phones / tablets) or leave full screen. Call from a click / touchend. */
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

/** Run cb now and whenever full screen is entered / left. */
function onFsChange(cb: () => void): void {
  cb();
  document.addEventListener("fullscreenchange", cb);
  document.addEventListener("webkitfullscreenchange", cb);
}

const fsLabel = (short: boolean) => (isFullscreen() ? (short ? "Exit full" : "Exit full screen") : "Full screen");

/** Touch Menu entry (same look / touch handling as the other utility buttons). Not created where unsupported. */
export function touchFullscreenEntry(parent: HTMLElement, done: () => void): void {
  if (!canFullscreen()) return;
  const b = document.createElement("div");
  b.className = "b tc-fs";
  parent.append(b);
  onFsChange(() => (b.textContent = fsLabel(true)));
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
.snd-panel .pwa-row button{flex:1;padding:6px 8px 4px;border:0;border-radius:0;background:var(--ink);color:var(--paper);font:600 13px/1 var(--f-display);letter-spacing:.06em;text-transform:uppercase;cursor:pointer}
.snd-panel .pwa-row button:hover{background:var(--sign);color:var(--ink)}
.title .a2hs{display:flex;align-items:center;gap:10px;margin:12px 0 0;padding:6px 6px 4px 10px;background:var(--plate);color:var(--paper);font:400 14px/1.3 var(--f-body);pointer-events:auto}
.title .a2hs button{border:0;background:none;color:var(--muted);font:700 18px/1 var(--f-display);padding:2px 6px;cursor:pointer}
/* landscape notch side: fixed plates that hug the right edge */
html.touch .gun-ammo,html.touch .hunt-lic{right:calc(16px + env(safe-area-inset-right))}
html.touch .money-pops{right:calc(18px + env(safe-area-inset-right))}
`;

const HINT_KEY = "levisim.a2hs.hint";

/** Settings-panel rows + the iPhone title hint. Call once after mountAudioSettings() and the title screen exist. */
export function initPwa(title: HTMLElement | null): void {
  const st = document.createElement("style");
  st.textContent = CSS;
  document.head.append(st);
  if (STANDALONE) document.documentElement.classList.add("standalone");

  // settings panel: Full screen (desktop: touch has it in the Menu), Reload game (installed app: no browser reload)
  const box = document.querySelector(".snd-panel .extra");
  const fs = !TOUCH && canFullscreen();
  if (box && (fs || STANDALONE)) {
    const row = document.createElement("div");
    row.className = "pwa-row";
    if (fs) {
      const b = document.createElement("button");
      b.className = "pwa-fs";
      onFsChange(() => (b.textContent = fsLabel(false)));
      b.addEventListener("click", () => toggleFullscreen());
      row.append(b);
    }
    if (STANDALONE) {
      const b = document.createElement("button");
      b.className = "pwa-reload";
      b.textContent = "Reload game";
      b.addEventListener("click", () => location.reload()); // the trip is saved on beforeunload (main.ts)
      row.append(b);
    }
    box.append(row);
  }

  // iPhone (no page full screen) in the browser: one line on the title screen, until dismissed or a trip starts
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
  h.addEventListener("click", (e) => e.stopPropagation()); // not a "start" click on the title
  const slot = title.querySelector(".title-slot");
  title.insertBefore(h, slot);
  // shown once: starting a trip (title hidden) counts as seen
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
  } catch {
    /* private mode */
  }
}
