const KEY = /^\s*(?:Hold )?<b>(?:Hold )?([^<]+)<\/b>/i;
const HOLD = /^\s*(?:Hold <b>|<b>Hold )/i;
const WHEEL = /^\s*<strong>Wheel<\/strong>/i;

/** True when every part of the prompt line is already written on a touch button. A hold label may list several things: "invite · give". */
export function promptOnButtons(html: string, keys: ReadonlySet<string>): boolean {
  let hold = false;
  for (const part of html.split(" · ")) {
    const key = KEY.exec(part)?.[1].trim().toLowerCase();
    if (key === undefined) {
      if (!hold && !WHEEL.test(part)) return false;
      continue;
    }
    if (!keys.has(key)) return false;
    hold = key === "e" && HOLD.test(part);
  }
  return true;
}
