/**
 * Device detection, no dependencies (safe to import from anywhere: render, world, player).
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
  const touchy = navigator.maxTouchPoints > 0 || "ontouchstart" in window;
  return IOS || (touchy && (coarse || (!fine && "ontouchstart" in window)));
}

export const IOS =
  typeof navigator !== "undefined" && (/iP(hone|ad|od)/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1));

export const TOUCH = detect();
export const PHONE = TOUCH && Math.min(screen.width, screen.height) < 600;
export const MIN_GFX_KEY = "levisim.gfx.min";
const memGB = (typeof navigator !== "undefined" && (navigator as Navigator & { deviceMemory?: number }).deviceMemory) || 0;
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
