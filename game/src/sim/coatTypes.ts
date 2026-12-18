export interface CoatState {
  at: string | null;
  name: string;
  ticket: number;
  day: number;
  chill: number;
  sweat: number;
  warned: boolean;
  was: string | null;
  stage: number;
  cd: number;
}

export type CoatCommand = "check" | "collect";
