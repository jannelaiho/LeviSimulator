/**
 * The players muted from the voice menu, stored per character as lower-case nicks. This is the game's one lasting
 * per-player mute, so other things a player can be bothered by (Frostagram banners) read it too. Read only here;
 * the voice system writes it.
 */

export function voiceMutesKey(profileId: string): string {
  return `levi.voice.mutes.${profileId || "default"}`;
}

/** The muted nicks (lower case); none when storage is blocked or the value is garbled. */
export function readVoiceMutes(profileId: string): Set<string> {
  try {
    const v = JSON.parse(localStorage.getItem(voiceMutesKey(profileId)) ?? "[]") as unknown;
    return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  } catch {
    return new Set();
  }
}
