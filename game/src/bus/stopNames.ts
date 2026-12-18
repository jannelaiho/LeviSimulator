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

export const stopShown = (name: string): string => SHOWN[name] ?? name;
