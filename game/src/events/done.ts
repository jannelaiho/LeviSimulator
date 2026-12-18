export const doneEncounters = new Set<string>();

export function loadClaimed(key: string): string {
  try {
    return localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}

export function saveClaimed(key: string, id: string): void {
  try {
    localStorage.setItem(key, id);
  } catch {}
}
