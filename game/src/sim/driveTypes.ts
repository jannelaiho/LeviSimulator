export type VehicleKind = "car" | "van" | "taxi" | "pickup" | "police" | "snowmobile" | "kicksled" | "snowcat";

export interface VehicleState {
  bank?: number;
  rolling?: boolean;
  id: number;
  kind: VehicleKind;
  name: string;
  color: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  vx: number;
  vz: number;
  steer: number;
  speed: number;
  damage: number;
  impounded?: boolean;
  propId: number;
  stuckT: number;
  offD?: number;
  snow?: number;
  screen?: number;
  frost?: number;
  buried?: boolean;
  entered?: boolean;
  braking: boolean;
  drift: number;
  stolen: boolean;
  own?: boolean;
  /** stands in the village from the start and is never put back */
  fixture?: boolean;
  /** another player left it here: the key and the last report in src/drive/leftCars.ts */
  leftBy?: { key: string; said: string; instead?: VehicleState };
  dent?: number[];
  bumper?: number[];
  airbag?: boolean;
  cracked?: boolean;
  spinV?: number;
  vy?: number;
  air?: boolean;
  rock?: number;
  loose?: boolean;
  alarm?: number;
  sink?: number;
  yawV?: number;
  wspin?: number;
  slip?: number;
  flip?: FlipState | null;
}

export interface FlipState {
  roll: number;
  pitch: number;
  vr: number;
  vp: number;
  rest: boolean;
  push: number;
  q: number;
}

export interface TowState {
  id: number;
  t: number;
  fee: number;
}

export interface PoliceState {
  phase: "chase" | "stop" | "leave";
  seq?: {
    stage: "walk" | "talk" | "back";
    t: number;
    walk: number;
    impound: number;
    noLicence?: boolean;
    carX: number;
    carZ: number;
    carYaw: number;
    carId?: number;
    foot?: boolean;
  } | null;
  footT?: number;
  lastCar?: number;
  waitT?: number;
  stuckT?: number;
  back?: { x: number; z: number; t: number; slow: boolean };
  revT?: number;
  x: number;
  z: number;
  yaw: number;
  speed: number;
  idx: number;
  t: number;
  nearT: number;
  stopT: number;
  warned: boolean;
  pursuit?: boolean;
  offD?: number;
  stuckMsg?: boolean;
  fleeT?: number;
  driveOnT?: number;
  sawSpeed?: number;
  losT?: number;
  seenN?: number;
  sgen?: number;
  si?: number;
  svx?: number;
  svz?: number;
  w?: number;
}

export interface TaxiState {
  phase: "coming" | "waiting" | "riding" | "leaving";
  x: number;
  z: number;
  yaw: number;
  speed: number;
  t: number;
  dest: { name: string; x: number; z: number };
  fee: number;
  arrive?: boolean;
  stuck?: number;
  stop?: boolean;
  back?: { x: number; z: number; t: number; slow: boolean };
  /** the side its passenger got in by: 1 is the right */
  side?: number;
}

export interface ChaserState {
  x: number;
  z: number;
  t: number;
  itemId: number;
  shout: string;
}

export interface StolenSkis {
  itemId: number;
  label: string;
  kind: "race" | "kids" | "normal" | "board";
}

export interface RideState {
  driver: number;
  nick: string;
  kind: VehicleKind;
  seat: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  speed: number;
}

export interface DriveState {
  leanOut?: number;
  vehicles: VehicleState[];
  current: number;
  nextId: number;
  taken: number[];
  skis: StolenSkis | null;
  licenceBanDay: number;
  /** game minutes */
  licenceUntil?: number;
  heat: number;
  police: PoliceState | null;
  taxi: TaxiState | null;
  chaser: ChaserState | null;
  trail: number[];
  trailT: number;
  policeCd: number;
  msgCd: number;
  rentalNagged: boolean;
  seeded: boolean;
  drunkWarned: boolean;
  brushing?: number;
  snowMsgCd?: number;
  ride?: RideState | null;
  tow?: TowState | null;
  pushing?: number;
  pushHelpers?: number;
}

export type DriveCommand =
  | { a: "enterProp"; propId: number; kind: VehicleKind; x: number; z: number; yaw: number; color: string }
  | { a: "enterNpc"; kind: VehicleKind; x: number; z: number; yaw: number; color: string }
  | { a: "enterOwn"; id: number }
  | { a: "claimProp"; propId: number; kind: VehicleKind; x: number; z: number; yaw: number; color: string; mound: boolean }
  | { a: "exit" }
  | { a: "callTaxi"; name: string; x: number; z: number }
  | { a: "boardTaxi" }
  | { a: "cancelTaxi" }
  | { a: "moveTaxiDrop"; x: number; z: number }
  | { a: "taxiTargetGone"; who: string }
  | { a: "arriveTaxi"; name: string; x: number; z: number }
  | { a: "hopIn"; driver: number; nick: string; kind: VehicleKind; seat: number; x: number; y: number; z: number; yaw: number }
  | { a: "hopOut"; why?: string }
  | { a: "stealSkis"; itemId: number; board: boolean; x: number; z: number }
  | { a: "wakeProp"; propId: number; kind: VehicleKind; x: number; z: number; yaw: number; color: string; far?: boolean }
  | { a: "tow" }
  | { a: "returnSkis"; x: number; z: number }
  | { a: "policeGone" }
  | { a: "towed"; id: number }
  | { a: "clearStray"; id: number; home?: { x: number; z: number; yaw: number } };

export const heatStars = (heat: number): number => (heat < 8 ? 0 : Math.ceil(heat / 20));
