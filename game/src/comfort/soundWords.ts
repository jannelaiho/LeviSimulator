const SOUND_WORDS: Readonly<Record<string, string>> = {
  horn: "Horn",
  hail: "Somebody shouts",
  groan: "Groaning",
  sob: "Somebody is crying",
  shotEcho: "Gunshots far away",
  dogBark: "A dog barks",
  dogHowl: "Dogs howl",
  woodKnock: "Knocking",
  herdBell: "A reindeer bell",
  canClank: "Clanking",
  cannonKnock: "The snow cannon coughs",
  whistle: "A whistle",
};

/** Sounds that come from everywhere and still tell something. */
const EVERYWHERE: ReadonlySet<string> = new Set(["herdBell", "whistle"]);
const GROWL_BELOW = 0.6;

/** What to write for a sound, or undefined for one that needs no words. */
export function wordsFor(name: string, pitch: number, placed: boolean): string | undefined {
  if (!placed && !EVERYWHERE.has(name)) return undefined;
  // bears, moose and the yeti growl with a groan played low
  return name === "groan" && pitch < GROWL_BELOW ? "An animal growls" : SOUND_WORDS[name];
}

/** How far a sound is told of, in times its full-volume distance. */
export const HEARD_REFS = 15;
/** A vehicle this close and coming nearer is worth a word when it is not in the picture. */
export const VEHICLE_NEAR = 45;
const CLOSING = 3;
const AT_EAR = 2.5;

/** Where a sound comes from for a camera that looks along (fx, fz). */
export function sideOf(dx: number, dz: number, fx: number, fz: number): string {
  const d = Math.hypot(dx, dz);
  if (d < AT_EAR) return "";
  const ahead = (dx * fx + dz * fz) / d;
  if (ahead > 0.75) return "ahead";
  if (ahead < -0.6) return "behind you";
  return dz * fx - dx * fz > 0 ? "to the right" : "to the left";
}

export const soundLine = (what: string, side: string): string => `[${what}${side && `, ${side}`}]`;

/** Whether something at (dx, dz) from the player that moves at (vx, vz) comes from outside the picture. */
export function comesUnseen(dx: number, dz: number, vx: number, vz: number, fx: number, fz: number): boolean {
  const d = Math.hypot(dx, dz);
  if (d > VEHICLE_NEAR || d < AT_EAR) return false;
  return (dx * fx + dz * fz) / d < 0.5 && -(dx * vx + dz * vz) / d > CLOSING;
}
