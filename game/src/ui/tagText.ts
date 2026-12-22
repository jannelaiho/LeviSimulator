const MOST = 28;

/** The words on the bubble over a thing in reach: no emoji, no aside in brackets, and never a word cut in half. */
export function tagText(label: string): string {
  const t = label
    .replace(/<[^>]*>/g, "")
    // biome-ignore lint/suspicious/noMisleadingCharacterClass: U+FE0F is listed on purpose, to strip variation selectors left beside the emoji
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, "")
    .replace(/\s*\([^)]*\)/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (t.length <= MOST) return t;
  const end = t.lastIndexOf(" ", MOST - 1);
  return `${t.slice(0, end > 0 ? end : MOST - 1)}…`;
}
