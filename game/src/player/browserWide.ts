/** Before 2026-12-22 these were kept per browser. The first character to play takes them, once `save` has stored them. */
export function takeBrowserWide(key: string, take: (raw: unknown) => void, save: () => boolean): void {
  let raw: unknown;
  try {
    const text = localStorage.getItem(key);
    if (text === null) return;
    raw = JSON.parse(text);
  } catch {
    return;
  }
  take(raw);
  if (save()) localStorage.removeItem(key);
}
