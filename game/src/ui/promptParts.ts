import { parsePrompt, plainPart } from "./parsePrompt";

/** True when every part of the prompt line is already written on a touch button, so the line need not show. `action` is the prompt on the action button. */
export function onButtons(html: string, keys: ReadonlySet<string>, action: string): boolean {
  const held = parsePrompt(action).hold.split(" · ");
  return html.split(" · ").every((part) => {
    const m = /^\s*(?:Hold )?<b>(?:Hold )?([^<]+)<\/b>/i.exec(part);
    if (!m && held.includes(plainPart(part))) return true;
    return (!!m && keys.has(m[1].trim().toLowerCase())) || /^\s*<strong>Wheel<\/strong>/i.test(part);
  });
}
