import { onPrefs, prefs } from "../ui/prefs";

const asked = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null;
let calm = false;
let page: HTMLElement | null = null;

function read(): void {
  calm = prefs.calm === "on" || (prefs.calm === "device" && !!asked?.matches);
  page?.classList.toggle("calm", calm);
}
read();
onPrefs(read);
asked?.addEventListener?.("change", read);

/** Lets the style sheets know too. */
export function markCalm(): void {
  page = document.documentElement;
  read();
}

/** The player, or their device, asks for less movement and no flashing. */
export const calmMotion = (): boolean => calm;

/** Whether drink, cold and bumps may move the camera. */
export const swayOn = (): boolean => prefs.shake && !calm;
