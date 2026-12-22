import { type ArtStyle, useArtStyle } from "./hooks";

export interface ArtChoice {
  id: string;
  name: string;
  /** Shown in the settings. Until then only `?style=<id>` opens it. */
  ready: boolean;
  load(): Promise<{ default: ArtStyle }>;
}

export const TODAY = "today";
const KEY = "levisim.gfx.style";
const CARRY_ON = "levisim.style.carryon";

export const ART_STYLES: readonly ArtChoice[] = [
  { id: "anime", name: "Anime", ready: true, load: () => import("./anime") },
  { id: "manga", name: "Manga cartoon", ready: true, load: () => import("./manga") },
  { id: "painted", name: "Painted", ready: false, load: () => import("./painted") },
];

export function pickStyle(search: string, saved: string | null, styles = ART_STYLES): ArtChoice | null {
  const asked = new URLSearchParams(search).get("style");
  if (asked !== null) return styles.find((s) => s.id === asked) ?? null;
  return styles.find((s) => s.id === saved && s.ready) ?? null;
}

export function styleOptions(active: string, styles = ART_STYLES): [string, string][] {
  return [[TODAY, "Today"], ...styles.filter((s) => s.ready || s.id === active).map((s): [string, string] => [s.id, s.name])];
}

export function addressWithoutStyle(href: string): string {
  const url = new URL(href);
  url.searchParams.delete("style");
  return url.href;
}

function readSaved(): string | null {
  try {
    return localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

let active = TODAY;
export const activeStyle = (): string => active;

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
    active = choice.id;
    if (style.css) addSheet(choice.id, style.css);
  } catch (e) {
    console.error(`[art] could not start the "${choice.id}" style, showing today's look`, e);
  }
}

/** Shaders, colours and models are built once at the start, so a new style needs a fresh page. */
export function switchStyle(id: string, playing: boolean): void {
  if (id === active) return;
  try {
    localStorage.setItem(KEY, id);
    if (playing) sessionStorage.setItem(CARRY_ON, "1");
  } catch {
    // Without storage the address is the only way to carry the choice over the reload.
    const url = new URL(addressWithoutStyle(location.href));
    url.searchParams.set("style", id);
    return location.replace(url.href);
  }
  const next = addressWithoutStyle(location.href);
  if (next === location.href) location.reload();
  else location.replace(next);
}

export function takeCarryOn(): boolean {
  try {
    const on = sessionStorage.getItem(CARRY_ON) === "1";
    sessionStorage.removeItem(CARRY_ON);
    return on;
  } catch {
    return false;
  }
}
