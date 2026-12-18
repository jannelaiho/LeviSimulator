export function voiceMutesKey(profileId: string): string {
  return `levi.voice.mutes.${profileId || "default"}`;
}

export function readVoiceMutes(profileId: string): Set<string> {
  try {
    const v = JSON.parse(localStorage.getItem(voiceMutesKey(profileId)) ?? "[]") as unknown;
    return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  } catch {
    return new Set();
  }
}
