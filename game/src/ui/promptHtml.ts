import { stripEmoji } from "./theme";

const KEY_RE = /^(Hold )?([A-Z0-9]|Space|Shift|Esc|Enter|Tab|Backspace|Click|LMB|RMB|[←→↑↓]|[A-Z] ?\/ ?[A-Z])$/;

let lastIn = "",
  lastChunks = false,
  lastOut = "";

export function promptHtml(p: string, chunks = false): string {
  // the line is rebuilt every frame but changes rarely
  if (p === lastIn && chunks === lastChunks) return lastOut;
  lastIn = p;
  lastChunks = chunks;
  lastOut = build(p, chunks);
  return lastOut;
}

function build(p: string, chunks: boolean): string {
  const html = stripEmoji(p)
    .replace(/<b>([^<]*)<\/b>/g, (m, t: string) => (KEY_RE.test(t) ? m : `<strong>${t}</strong>`))
    .replace(/<\/b>:/g, '</b><i class="kc-sep">:</i>');
  if (!chunks || !html.includes(" · ")) return html;
  return html
    .split(" · ")
    .map((part) => `<span class="pc">${part}</span>`)
    .join('<span class="pc-sep"> · </span>');
}
