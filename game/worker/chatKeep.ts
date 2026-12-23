export const CHAT_KEEP_MS = 2 * 60 * 60 * 1000;

export function pruneChat(h: [string, string, number][], now: number, keepMs = CHAT_KEEP_MS): boolean {
  let n = 0;
  for (const l of h) if (typeof l[2] === "number" && now - l[2] < keepMs) h[n++] = l;
  const cut = h.length - n;
  h.length = n;
  return cut > 0;
}

/** When the newest line has expired and the whole history can go at once. */
export const chatAlarmAt = (h: readonly [string, string, number][]): number | null =>
  h.length ? Math.max(0, ...h.map((l) => (typeof l[2] === "number" ? l[2] : 0))) + CHAT_KEEP_MS : null;
