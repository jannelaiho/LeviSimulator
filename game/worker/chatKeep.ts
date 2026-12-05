/** (chatfade) Room chat history retention: pure so tests/chat-unit.mjs can check it without a worker. */

/** Stored chat lines older than this are not replayed to joiners and are deleted from storage. */
export const CHAT_KEEP_MS = 2 * 60 * 60 * 1000;

/** Drop lines (`[nick, text, sentAt]`) older than CHAT_KEEP_MS, in place (order kept; any position, so a clock step
 *  between Durable Object hosts can't shelter an old line). Lines without a sane timestamp count as old.
 *  Returns true when anything was removed (= worth a storage write). */
export function pruneChat(h: [string, string, number][], now: number, keepMs = CHAT_KEEP_MS): boolean {
  let n = 0;
  for (const l of h) if (typeof l[2] === "number" && now - l[2] < keepMs) h[n++] = l;
  const cut = h.length - n;
  h.length = n;
  return cut > 0;
}
