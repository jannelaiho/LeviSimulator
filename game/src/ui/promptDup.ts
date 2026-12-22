import { parsePrompt, plainPart } from "./parsePrompt";

const KEY = /^\s*(?:Hold )?<b>(?:Hold )?([^<]+)<\/b>/i;
const WHEEL = /^\s*<strong>Wheel<\/strong>/i;

/** True when every part of the prompt line is already written on a touch button. `action` is the prompt on the action button, whose hold label may list several things: "invite · give". */
export function promptOnButtons(html: string, keys: ReadonlySet<string>, action: string): boolean {
  const { hold } = parsePrompt(action);
  const held = hold ? hold.split(" · ") : [];
  return html.split(" · ").every((part) => {
    const key = KEY.exec(part)?.[1].trim().toLowerCase();
    return key === undefined ? WHEEL.test(part) || held.includes(plainPart(part)) : keys.has(key);
  });
}
