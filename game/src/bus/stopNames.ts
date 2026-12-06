/**
 * What the ski bus calls a stop on the prompt line and in the driver's announcements. OpenStreetMap names some
 * stops after the business beside them: those take the parody the world build gives that venue
 * (tools/build_world.py PARODY), or, where the game has no venue there, the street the stop stands on. Street and
 * place names stay as they are. The stop's id and its name in the world data are untouched.
 */
const SHOWN: Readonly<Record<string, string>> = {
  "Hullu Poro I": "Hullu Porsas I",
  "Hullu Poro L": "Hullu Porsas L",
  "Hotelli K5": "Hotelli K6",
  "Wanha Poro": "Rakkavaarantie 1",
  "Hotelli levitunturi": "Hissitie 1",
  "Hotelli Levitunturi": "Levintie 1",
  "Zero Point R1": "Hissitie R1",
  "Zero Point R2": "Hissitie R2",
};

/** the name a player sees for a stop named `name` in the world data */
export const stopShown = (name: string): string => SHOWN[name] ?? name;
