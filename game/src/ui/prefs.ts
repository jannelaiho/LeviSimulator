export type CalmChoice = "device" | "on" | "off";
export type SubtitleChoice = "speech" | "sounds" | "off";

export interface Prefs {
  invertY: boolean;
  invertX: boolean;
  sens: number;
  fov: number;
  shake: boolean;
  aimSens: number;
  scopeSens: number;
  aimToggle: boolean;
  holdToggle: boolean;
  spawnNear: boolean;
  spawnWho: string;
  cutscenes: boolean;
  calm: CalmChoice;
  bigText: boolean;
  shapes: boolean;
  subtitles: SubtitleChoice;
  keepGoing: boolean;
  relaxed: boolean;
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
  holdToggle: false,
  spawnNear: false,
  spawnWho: "",
  cutscenes: true,
  calm: "device",
  bigText: false,
  shapes: false,
  subtitles: "speech",
  keepGoing: false,
  relaxed: false,
};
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
  } catch {}
  for (const f of subs) f(prefs);
}

export function onPrefs(f: (p: Prefs) => void): void {
  subs.push(f);
}

export function lookDelta(dx: number, dy: number): { dx: number; dy: number } {
  return { dx: dx * prefs.sens * (prefs.invertX ? -1 : 1), dy: dy * prefs.sens * (prefs.invertY ? -1 : 1) };
}
