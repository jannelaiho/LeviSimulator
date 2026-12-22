import { type ArtStyle, useArtStyle } from "./hooks";

export interface ArtChoice {
  id: string;
  name: string;
  /** Shown in the settings. Until then only `?style=<id>` opens it. */
  ready: boolean;
  load(): Promise<{ default: ArtStyle }>;
}

const KEY = "levisim.gfx.style";

export const ART_STYLES: readonly ArtChoice[] = [
  { id: "anime", name: "Anime", ready: false, load: () => import("./anime") },
  { id: "manga", name: "Manga cartoon", ready: false, load: () => import("./manga") },
  { id: "painted", name: "Painted", ready: false, load: () => import("./painted") },
];

export function pickStyle(search: string, saved: string | null, styles = ART_STYLES): ArtChoice | null {
  const asked = new URLSearchParams(search).get("style");
  if (asked !== null) return styles.find((s) => s.id === asked) ?? null;
  return styles.find((s) => s.id === saved && s.ready) ?? null;
}

function readSaved(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

function addSheet(id: string, css: string): void {
  document.documentElement.dataset.art = id;
  const sheet = document.createElement("style");
  sheet.textContent = css;
  // In the body, so it stays after the game's sheets, which reach the head later.
  document.body.append(sheet);
}

export async function loadArtStyle(): Promise<void> {
  const choice = pickStyle(location.search, readSaved());
  if (!choice) return;
  try {
    const style = (await choice.load()).default;
    useArtStyle(style);
    if (style.css) addSheet(choice.id, style.css);
  } catch (e) {
    console.error(`[art] could not start the "${choice.id}" style, showing today's look`, e);
  }
}
