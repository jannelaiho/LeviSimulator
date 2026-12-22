/** Before 2026-12-22 these were kept per browser. The first character to play takes them, once `save` has stored them. */
export function takeBrowserWide(key: string, take: (raw: unknown) => void, save: () => boolean): void {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return;
    take(JSON.parse(raw));
    if (save()) localStorage.removeItem(key);
  } catch {
    // unreadable: nothing to hand over
  }
}
