/**
 * Small facts about this device, such as its graphics setting and its recent crashes. When the browser's storage is full
 * or blocked they stay in the tab's name, which a reload keeps, so a device that keeps crashing still gets out of it.
 */
const PREFIX = "levisim:";

function tabNotes(): Record<string, string> {
  try {
    if (!window.name.startsWith(PREFIX)) return {};
    const kept: unknown = JSON.parse(window.name.slice(PREFIX.length));
    return kept && typeof kept === "object" ? (kept as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function keepInTab(key: string, value: string | null): void {
  if (typeof window === "undefined") return;
  const notes = tabNotes();
  if (value === null && !(key in notes)) return;
  if (value === null) delete notes[key];
  else notes[key] = value;
  window.name = Object.keys(notes).length ? PREFIX + JSON.stringify(notes) : "";
}

export function readNote(key: string): string | null {
  const inTab = tabNotes()[key];
  if (typeof inTab === "string") return inTab;
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeNote(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
    keepInTab(key, null);
  } catch {
    keepInTab(key, value);
  }
}

export function dropNote(key: string): void {
  keepInTab(key, null);
  try {
    localStorage.removeItem(key);
  } catch {}
}
