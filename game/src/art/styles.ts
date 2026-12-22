import { addCrash, diedOnScreen, mark, watchRun } from "../render/crashLog";
import { type ArtStyle, useArtStyle } from "./hooks";

export interface ArtChoice {
  id: string;
  name: string;
  /** Shown in the settings and the main menu. Until then only `?style=<id>` opens it. */
  ready: boolean;
  load(): Promise<{ default: ArtStyle }>;
}

export const TODAY = "today";
const KEY = "levisim.gfx.style";
const CARRY_ON = "levisim.style.carryon";
const CRASHES = "levisim.gfx.style.crashes";
const RUNNING = "levisim.gfx.style.running";
const NOTICE = "levisim.style.notice";
const MAX_CRASHES = 2;

export const ART_STYLES: readonly ArtChoice[] = [
  { id: "anime", name: "Anime", ready: true, load: () => import("./anime") },
  { id: "manga", name: "Manga", ready: true, load: () => import("./manga") },
  { id: "painted", name: "Painted", ready: true, load: () => import("./painted") },
  { id: "kunta", name: "Comic strip", ready: false, load: () => import("./kunta") },
];

export function pickStyle(search: string, saved: string | null, styles = ART_STYLES): ArtChoice | null {
  const asked = new URLSearchParams(search).get("style");
  if (asked !== null) return styles.find((s) => s.id === asked) ?? null;
  return styles.find((s) => s.id === saved && s.ready) ?? null;
}

export function styleOptions(active: string, styles = ART_STYLES): [string, string][] {
  return [[TODAY, "Default"], ...styles.filter((s) => s.ready || s.id === active).map((s): [string, string] => [s.id, s.name])];
}

export const styleName = (id: string): string => ART_STYLES.find((s) => s.id === id)?.name ?? "Default";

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

function forgetStyle(): void {
  mark(KEY, false);
  mark(CRASHES, false);
}

function goBackToToday(id: string): void {
  forgetStyle();
  const name = ART_STYLES.find((s) => s.id === id)?.name ?? id;
  try {
    sessionStorage.setItem(NOTICE, `Back to the default look: ${name} kept crashing on this device.`);
  } catch {}
  history.replaceState(history.state, "", addressWithoutStyle(location.href));
}

/** Call when the graphics crash. True when the style has crashed too often and the next load uses today's look. */
export function styleCrashed(): boolean {
  mark(RUNNING, false);
  if (active === TODAY || addCrash(CRASHES) < MAX_CRASHES) return false;
  goBackToToday(active);
  return true;
}

export function takeStyleNotice(): string | null {
  try {
    const text = sessionStorage.getItem(NOTICE);
    sessionStorage.removeItem(NOTICE);
    return text;
  } catch {
    return null;
  }
}

export async function loadArtStyle(touch: boolean): Promise<void> {
  if (new URLSearchParams(location.search).get("style") === TODAY) forgetStyle();
  const died = touch && diedOnScreen(RUNNING);
  const choice = pickStyle(location.search, readSaved());
  if (!choice) return;
  if (died && addCrash(CRASHES) >= MAX_CRASHES) return goBackToToday(choice.id);
  try {
    const style = (await choice.load()).default;
    useArtStyle(style);
    active = choice.id;
    if (style.css) addSheet(choice.id, style.css);
    if (touch) watchRun(RUNNING);
  } catch (e) {
    console.error(`[art] could not start the "${choice.id}" style, showing today's look`, e);
  }
}

/** Shaders, colours and models are built once at the start, so a new style needs a fresh page. */
export function switchStyle(id: string, playing: boolean): void {
  if (id === TODAY || id !== active) forgetStyle();
  if (id === active) return;
  try {
    if (id !== TODAY) localStorage.setItem(KEY, id);
    sessionStorage.setItem(CARRY_ON, playing ? "1" : "0");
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

/** The name of the style this page was reloaded for, or null on any other load. Ask before `takeCarryOn`. */
export function switchedStyle(): string | null {
  try {
    return sessionStorage.getItem(CARRY_ON) === null ? null : styleName(active);
  } catch {
    return null;
  }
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
