export interface TrickState {
  flip: number;
  spin: number;
  fv: number;
  sv: number;
  armF: boolean;
  armR: boolean;
  holdF?: number;
  holdR?: number;
  armG?: boolean;
  holdG?: number;
  grab?: number;
  grabbing?: boolean;
  grabKind?: GrabKind;
}

export type GrabKind = "mute" | "japan" | "safety" | "truck";
