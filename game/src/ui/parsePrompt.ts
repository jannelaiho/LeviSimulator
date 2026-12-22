import { stripEmoji } from "./theme";

const ENTITY: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"' };

export function parsePrompt(html: string): { label: string; hold: string } {
  let label = "",
    hold = "";
  if (!html) return { label, hold };
  for (const part of html.split(" · ")) {
    const t = stripEmoji(part.replace(/<[^>]*>/g, ""))
      .replace(/&(?:amp|lt|gt|quot);/g, (e) => ENTITY[e])
      .replace(/\s+/g, " ")
      .trim();
    const m = /^Hold\s+[EQC]\s*:\s*(.*)$/i.exec(t);
    if (m) hold ||= m[1];
    else if (!label) label = t.replace(/^[EQC](?:\/WASD)?\s*:\s*/, "");
  }
  return { label, hold };
}
