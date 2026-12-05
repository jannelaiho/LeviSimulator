/**
 * UI theme helpers ("Tunturi signage": flat sign plates, DIN lettering, no emoji).
 * The colour / type tokens live in src/ui/style.css (:root); this file only holds the
 * text helpers the UI sinks share.
 */

/** Pictographs that are fine in UI text (typographic symbols, not emoji). */
const KEEP = new Set("©®™‼⁉↔↕↖↗↘↙↩↪▪▫▶◀◻◼◽◾★☆♪✓✔✕✖✗➤⌫");

// an emoji-ish pictograph plus its modifiers / ZWJ continuations, and the space after it
const EMOJI = /(\p{Extended_Pictographic}|\p{Regional_Indicator})(️|︎|\p{Emoji_Modifier}|⃣|‍\p{Extended_Pictographic}️?)*[  ]?/gu;

/** Remove emoji from a UI string ("🍺 Kippis!" → "Kippis!"). Typographic symbols (★ → ▶ ©) stay. */
export function stripEmoji(s: string, trim = true): string {
  if (!s) return s;
  let hit = false;
  const out = s.replace(EMOJI, (m, c: string) => {
    if (KEEP.has(c) && !m.includes("️")) return m;
    hit = true;
    return "";
  });
  if (!hit) return s;
  const o = out.replace(/ {2,}/g, " ");
  return trim ? o.trim() : o;
}

/** Keep a container emoji-free while other code rewrites its HTML (text nodes are cleaned as they appear). */
export function stripEmojiLive(root: HTMLElement): void {
  const clean = (n: Node) => {
    if (n.nodeType === Node.TEXT_NODE) {
      const t = n.nodeValue ?? "";
      const c = stripEmoji(t, false); // untrimmed: the spaces around inline <b> etc. matter
      if (c !== t) n.nodeValue = c;
      return;
    }
    const w = document.createTreeWalker(n, NodeFilter.SHOW_TEXT);
    for (let x = w.nextNode(); x; x = w.nextNode()) clean(x);
  };
  clean(root);
  new MutationObserver((ms) => {
    for (const m of ms) {
      if (m.type === "characterData") clean(m.target);
      else m.addedNodes.forEach(clean);
    }
  }).observe(root, { childList: true, subtree: true, characterData: true });
}
