/** Room chat history retention: pure so tests/chat-unit.mjs can check it without a worker. */

export const CHAT_KEEP_MS = 2 * 60 * 60 * 1000;

export function pruneChat(h: [string, string, number][], now: number, keepMs = CHAT_KEEP_MS): boolean {
  let n = 0;
  for (const l of h) if (typeof l[2] === "number" && now - l[2] < keepMs) h[n++] = l;
  const cut = h.length - n;
  h.length = n;
  return cut > 0;
}
