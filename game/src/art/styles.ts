import { addCrash, diedOnScreen, isSet, mark, watchRun } from "../render/crashLog";
import { MIN_GFX_KEY } from "../ui/device";
import { type ArtStyle, useArtStyle } from "./hooks";

export interface ArtChoice {
  id: string;
  name: string;
  /** Offered in the settings and the main menu. An unfinished or dropped style is not: only `?style=<id>` opens it. */
  ready: boolean;
  load(): Promise<{ default: ArtStyle }>;
}

/** The world without a style: a rescue for devices where the first style keeps crashing, and `?style=today` for comparing. */
export const NO_STYLE = "today";
/** What new players get, and everyone who has not picked a style. */
export const FIRST_STYLE = "painted";
const KEY = "levisim.gfx.style";
const CARRY_ON = "levisim.style.carryon";
const CRASHES = "levisim.gfx.style.crashes";
const RUNNING = "levisim.gfx.style.running";
const NOTICE = "levisim.style.notice";
const MAX_CRASHES = 2;

export const ART_STYLES: readonly ArtChoice[] = [
  { id: "painted", name: "Painted", ready: true, load: () => import("./painted") },
  { id: "anime", name: "Anime", ready: false, load: () => import("./anime") },
  { id: "manga", name: "Manga", ready: false, load: () => import("./manga") },
  { id: "kunta", name: "Comic strip", ready: true, load: () => import("./kunta") },
];

export function pickStyle(search: string, saved: string | null, styles = ART_STYLES, first = FIRST_STYLE): ArtChoice | null {
  const asked = new URLSearchParams(search).get("style");
  if ((asked ?? saved) === NO_STYLE) return null;
  const find = (id: string | null) => styles.find((s) => s.id === id);
  const kept = find(saved);
  return find(asked) ?? (kept?.ready ? kept : find(first)) ?? null;
}

export function styleOptions(active: string, styles = ART_STYLES): [string, string][] {
  const options = styles.filter((s) => s.ready || s.id === active).map((s): [string, string] => [s.id, s.name]);
  return active === NO_STYLE ? [...options, [NO_STYLE, "Plain"]] : options;
}

export const styleName = (id: string): string => ART_STYLES.find((s) => s.id === id)?.name ?? "Plain";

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

let active = NO_STYLE;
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

/** Another style makes way for the first one; the first one tries the lightest graphics before the plain world. */
function stepBack(id: string): string {
  const name = styleName(id);
  forgetStyle();
  let step = `Going back to the ${styleName(FIRST_STYLE)} look.`;
  let notice = `Back to the ${styleName(FIRST_STYLE)} look: ${name} kept crashing on this device.`;
  try {
    if (id === FIRST_STYLE && !isSet(MIN_GFX_KEY)) {
      localStorage.setItem(MIN_GFX_KEY, "1");
      localStorage.setItem("levisim.gfx", "low");
      step = "Switching to the lightest graphics.";
      notice = `Switched to the lightest graphics: ${name} kept crashing on this device.`;
    } else if (id === FIRST_STYLE) {
      localStorage.setItem(KEY, NO_STYLE);
      step = "Going back to a plain look.";
      notice = `Showing a plain look: ${name} kept crashing on this device. Pick a style to try again.`;
    }
    sessionStorage.setItem(NOTICE, notice);
  } catch {}
  history.replaceState(history.state, "", addressWithoutStyle(location.href));
  return step;
}

/** Call when the graphics crash. When the style has crashed too often, says what the next load does about it. */
export function styleCrashed(): string | null {
  mark(RUNNING, false);
  if (active === NO_STYLE || addCrash(CRASHES) < MAX_CRASHES) return null;
  return stepBack(active);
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
  const died = touch && diedOnScreen(RUNNING);
  let choice = pickStyle(location.search, readSaved());
  if (choice && died && addCrash(CRASHES) >= MAX_CRASHES) {
    stepBack(choice.id);
    choice = pickStyle(location.search, readSaved());
  }
  if (!choice) return;
  try {
    const style = (await choice.load().catch(choice.load)).default;
    useArtStyle(style);
    active = choice.id;
    if (style.css) addSheet(choice.id, style.css);
    if (touch) watchRun(RUNNING);
  } catch (e) {
    console.error(`[art] could not start the "${choice.id}" style, showing the plain world`, e);
  }
}

/** Shaders, colours and models are built once at the start, so a new style needs a fresh page. */
export function switchStyle(id: string, playing: boolean): void {
  if (id === active) return;
  forgetStyle();
  try {
    localStorage.setItem(KEY, id);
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
