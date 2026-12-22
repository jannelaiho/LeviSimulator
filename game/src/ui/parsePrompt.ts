import { stripEmoji } from "./theme";

const ENTITY: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"' };
const HOLD = /^Hold\s+[EQC]\s*:\s*(.*)$/i;
const KEYED = /^\s*(?:Hold )?<b>/i;

export const plainPart = (html: string): string =>
  stripEmoji(html.replace(/<[^>]*>/g, ""))
    .replace(/&(?:amp|lt|gt|quot);/g, (e) => ENTITY[e])
    .replace(/\s+/g, " ")
    .trim();

/** What the action button does on a tap and on a hold, from the prompt line "E: a · Hold E: b · more of b". */
export function parsePrompt(html: string): { label: string; hold: string } {
  let label = "",
    hold = "",
    inHold = false;
  if (!html) return { label, hold };
  for (const part of html.split(" · ")) {
    const t = plainPart(part);
    const m = HOLD.exec(t);
    if (m) {
      inHold = !hold;
      hold ||= m[1];
    } else if (inHold && !KEYED.test(part)) hold += ` · ${t}`;
    else {
      inHold = false;
      if (!label) label = t.replace(/^[EQC](?:\/WASD)?\s*:\s*/, "");
    }
  }
  return { label, hold };
}

/** The small line on the action button. A risky action needs a hold to confirm, so its second option moves to a short tap. */
export function buttonNote(label: string, hold: string, risky: boolean): string {
  if (!label) return "hold the button";
  if (risky) return hold ? `hold to confirm · tap: ${hold}` : "hold to confirm";
  return hold ? `hold: ${hold}` : "";
}
