/**
 * Player preferences (controls / view), saved in localStorage. The settings panel (src/ui/audioSettings.ts)
 * edits them; mouse users go through lookDelta() so every camera (outdoors, darts, minigames) agrees.
 */
export interface Prefs {
  invertY: boolean;
  invertX: boolean;
  /** mouse sensitivity multiplier, 0.3..2.5 */
  sens: number;
  /** vertical field of view in degrees */
  fov: number;
  /** camera wobble when drunk / hit */
  shake: boolean;
  /** (shoot) look speed while a gun is shouldered / through the scope (on top of the FOV scaling), 0.3..2 */
  aimSens: number;
  scopeSens: number;
  /** (shoot) right mouse toggles the aim instead of holding it */
  aimToggle: boolean;
  /** (spawnsel) start of a session: false = where you left off (default), true = next to other players (src/social/spawnNear.ts) */
  spawnNear: boolean;
  /** (spawnsel) the last player picked in the "near players" list ("" = anyone) */
  spawnWho: string;
}

const KEY = "levi.prefs";
const DEFAULTS: Prefs = {
  invertY: false,
  invertX: false,
  sens: 1,
  fov: 65,
  shake: true,
  aimSens: 1,
  scopeSens: 1,
  aimToggle: false,
  spawnNear: false,
  spawnWho: "",
}; // (shoot) aimSens / scopeSens / aimToggle (spawnsel) spawnNear / spawnWho
const subs: ((p: Prefs) => void)[] = [];

function load(): Prefs {
  try {
    return { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Prefs>) };
  } catch {
    return { ...DEFAULTS };
  }
}

export const prefs: Prefs = load();

export function setPrefs(p: Partial<Prefs>): void {
  Object.assign(prefs, p);
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch {
    /* private mode: keep for this session */
  }
  for (const f of subs) f(prefs);
}

export function onPrefs(f: (p: Prefs) => void): void {
  subs.push(f);
}

/** Raw mouse movement → look movement (sensitivity + inversion). */
export function lookDelta(dx: number, dy: number): { dx: number; dy: number } {
  return { dx: dx * prefs.sens * (prefs.invertX ? -1 : 1), dy: dy * prefs.sens * (prefs.invertY ? -1 : 1) };
}
