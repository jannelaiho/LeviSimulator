import { stripEmoji } from "./theme";

const HOLD = /^Hold\s+[EQC]\s*:\s*(.*)$/i;
const KEYED = /^\s*(?:Hold )?<b>/i;

const plain = (html: string): string =>
  stripEmoji(html.replace(/<[^>]*>/g, ""))
    .replace(/\s+/g, " ")
    .trim();

/** What the action button does on a tap and on a hold, from the prompt line "E: a · Hold E: b · more of b". */
export function parsePrompt(html: string): { label: string; hold: string } {
  let label = "",
    hold = "",
    inHold = false;
  if (!html) return { label, hold };
  for (const part of html.split(" · ")) {
    const t = plain(part);
    const m = HOLD.exec(t);
    if (m) {
      inHold = !hold;
      hold ||= m[1];
    } else if (inHold && !KEYED.test(part)) hold += ` · ${t}`;
    else {
      inHold = false;
      if (!label) label = t.replace(/^[EQC]\s*:\s*/, "");
    }
  }
  return { label, hold };
}

/** True when every part of the prompt line is already written on a touch button, so the line need not show. `action` is the prompt on the action button. */
export function onButtons(html: string, keys: ReadonlySet<string>, action: string): boolean {
  const held = parsePrompt(action).hold.split(" · ");
  return html.split(" · ").every((part) => {
    const m = /^\s*(?:Hold )?<b>(?:Hold )?([^<]+)<\/b>/i.exec(part);
    if (!m && held.includes(plain(part))) return true;
    return (!!m && keys.has(m[1].trim().toLowerCase())) || /^\s*<strong>Wheel<\/strong>/i.test(part);
  });
}
