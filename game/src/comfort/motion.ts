import { onPrefs, prefs } from "../ui/prefs";

const asked = typeof matchMedia === "function" ? matchMedia("(prefers-reduced-motion: reduce)") : null;
let calm = false;

function read(): void {
  calm = prefs.calm === "on" || (prefs.calm === "device" && !!asked?.matches);
  if (typeof document !== "undefined") document.documentElement?.classList?.toggle("calm", calm);
}
read();
onPrefs(read);
asked?.addEventListener?.("change", read);

/** The player, or their device, asks for less movement and no flashing. */
export const calmMotion = (): boolean => calm;

/** Whether drink, cold and bumps may move the camera. */
export const swayOn = (): boolean => prefs.shake && !calm;
