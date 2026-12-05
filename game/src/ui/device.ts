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
  // primary pointer is coarse
  return navigator.maxTouchPoints > 0 && (coarse || (!fine && "ontouchstart" in window));
}

export const TOUCH = detect();
/** small screen (phone): tighter HUD, lower graphics */
export const PHONE = TOUCH && Math.min(screen.width, screen.height) < 600;

if (TOUCH && typeof document !== "undefined") {
  document.documentElement.classList.add("touch");
  if (PHONE) document.documentElement.classList.add("phone");
}
