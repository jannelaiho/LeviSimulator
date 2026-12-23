import { keyText, withKeyLayout } from "./keyLayout";
import { stripEmoji } from "./theme";

const KEY_RE = /^(Hold )?([A-Z0-9]|WASD|Space|Shift|Esc|Enter|Tab|Backspace|Click|LMB|RMB|[←→↑↓]|[A-Z] ?\/ ?[A-Z])$/;
const DETAIL = / \(((?:[^()<>]|\([^()<>]*\))+)\)/g;
const NEXT_KEY = / · (?=(?:Hold )?<b>)/;

let lastIn = "",
  lastChunks = false,
  lastOut = "";

withKeyLayout(() => (lastIn = ""));

export function promptHtml(p: string, chunks = false): string {
  // the line is rebuilt every frame but changes rarely
  if (p === lastIn && chunks === lastChunks) return lastOut;
  lastIn = p;
  lastChunks = chunks;
  lastOut = keyText(build(p, chunks));
  return lastOut;
}

/** What the player reads on the prompt line for `p`, without the markup. */
export const promptText = (p: string, chunks = false): string => keyText(build(p, chunks)).replace(/<[^>]*>/g, "");

function build(p: string, chunks: boolean): string {
  const html = stripEmoji(p)
    .replace(/<b>([^<]*)<\/b>/g, (m, t: string) => (KEY_RE.test(t) ? m : `<strong>${t}</strong>`))
    .replace(/<\/b>:(\s*)(\p{Ll})?/gu, (_, gap: string, first = "") => `</b><i class="kc-sep">:</i>${gap}${first.toUpperCase()}`);
  if (!chunks) return html;
  const actions = html.replace(DETAIL, ' <span class="pd">$1</span>').split(NEXT_KEY);
  if (actions.length < 2) return actions[0];
  return actions.map((part) => `<span class="pc">${part}</span>`).join('<span class="pc-sep"> · </span>');
}
