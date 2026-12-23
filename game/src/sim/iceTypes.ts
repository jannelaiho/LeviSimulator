import type { VehicleKind } from "./driveTypes";

export interface IceState {
  stress: number;
  crackSeq: number;
  crackX: number;
  crackZ: number;
  crackHard: number;
  crackCd: number;
  warned: number;
  plungeSeq: number;
  plungeHeavy: boolean;
  climbSeq: number;
  climbOk: boolean;
  swim: SwimState | null;
  wet: number;
  wetMsgCd: number;
  skim: { t: number; dist: number; lastX: number; lastZ: number; lead: number } | null;
  holes: IceHole[];
  wrecks: IceWreck[];
  nextId: number;
  rescue: { applied: boolean } | null;
  grace?: number;
  air: boolean;
  spike: number;
  metFisher: boolean;
  plunges: number;
  lakeId: string;
  thick: number;
  need: number;
}

export interface IceHole {
  id: number;
  x: number;
  z: number;
  r: number;
  t0: number;
  level: number;
  kind: "player" | "vehicle" | "lead";
  /** heard of from another player */
  theirs?: boolean;
}

export interface IceWreck {
  kind: VehicleKind;
  color: string;
  x: number;
  z: number;
  yaw: number;
  level: number;
  t0: number;
  theirs?: boolean;
}

export interface SwimState {
  x: number;
  z: number;
  level: number;
  t: number;
  grip: number;
  lastSide: number;
  attempts: number;
  yaw: number;
  holeId: number;
  msgCd: number;
  ease?: number;
}
