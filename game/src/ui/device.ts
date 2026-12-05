/**
 * (mobile) Device detection, no dependencies (safe to import from anywhere: render, world, player).
 *
 * TOUCH = a phone / tablet whose primary pointer is a finger. Laptops with touch screens keep the desktop
 * controls (their primary pointer is the mouse / trackpad). Force with ?touch, disable with ?notouch.
 */
function detect(): boolean {
  if (typeof window === "undefined") return false;
  const q = location.search;
  if (/[?&]notouch\b/.test(q)) return false;
  if (/[?&]touch\b/.test(q)) return true;
  const coarse = !!window.matchMedia?.("(pointer: coarse)").matches;
  const fine = !!window.matchMedia?.("(any-pointer: fine)").matches;
  // iPadOS with a keyboard + trackpad reports a fine pointer too; still a tablet: keep touch on when the
  // primary pointer is coarse. (maxTouchPoints can read 0 in some WebKit builds: touch events count too.)
  const touchy = navigator.maxTouchPoints > 0 || "ontouchstart" in window;
  return IOS || (touchy && (coarse || (!fine && "ontouchstart" in window)));
}

/** iPhone / iPad (iPadOS reports "Macintosh" with touch points). Every iOS browser is WebKit with tight GPU memory. */
export const IOS =
  typeof navigator !== "undefined" &&
  (/iP(hone|ad|od)/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1));

export const TOUCH = detect();
/** small screen (phone): tighter HUD, lower graphics */
export const PHONE = TOUCH && Math.min(screen.width, screen.height) < 600;
/** remembered after the GPU context was lost twice (src/render/contextLoss.ts): lowest settings from then on */
export const MIN_GFX_KEY = "levisim.gfx.min";
const memGB = (typeof navigator !== "undefined" && (navigator as Navigator & { deviceMemory?: number }).deviceMemory) || 0;
/**
 * (mobile) Tight GPU / memory budget: phones, every iOS device, devices reporting ≤ 4 GB, or after repeated
 * context losses. The renderer then uses the phone budget (src/render/budget.ts); force with ?lowgfx.
 */
export const LOW_END =
  typeof window !== "undefined" &&
  (PHONE || IOS || (memGB > 0 && memGB <= 4) || /[?&]lowgfx\b/.test(location.search) || safeGet(MIN_GFX_KEY) === "1") &&
  !/[?&]fullgfx\b/.test(location.search);
function safeGet(k: string): string | null {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
}

if (TOUCH && typeof document !== "undefined") {
  document.documentElement.classList.add("touch");
  if (PHONE) document.documentElement.classList.add("phone");
}
