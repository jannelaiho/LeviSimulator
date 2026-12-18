export type EncounterCommand = { a: "answer"; kind: EncounterKind; yes: boolean };

export interface EncounterState {
  seq: number;
  line: string;
  n: number;
}

export type EncounterKind = "photo" | "directions" | "coin" | "flask" | "survey";
