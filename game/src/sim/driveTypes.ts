/**
 * Plain, serialisable state for drivable vehicles, the poliisi, taxis and stolen skis (see sim/vehicle.ts).
 * No three.js here.
 */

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
  /** metres driven since leaving ploughed ground (parking spots and road verges count as ploughed) */
  offD?: number;
  /** snow on the roof/body 0..1 (old saves lack it = clean) */
  snow?: number;
  /** snow on the windscreen 0..1 */
  screen?: number;
  /** ice on the inside of the windscreen 0..1 (long park at −20 °C; the blower clears it) */
  frost?: number;
  buried?: boolean;
  entered?: boolean;
  braking: boolean;
  drift: number;
  stolen: boolean;
  /** crumple 0..1 per zone: [front, rear, left, right] */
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
  /** pushing it back onto its wheels 0..1 */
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
  /** the roadside stop: stage, seconds in it, walk time each way, the car to impound once you're out */
  seq?: {
    stage: "walk" | "talk" | "back";
    t: number;
    walk: number;
    impound: number;
    carX: number;
    carZ: number;
    carYaw: number;
    carId?: number;
    foot?: boolean;
  } | null;
  /** seconds the player has stood still near the van on foot (-> a stop on foot) */
  footT?: number;
  lastCar?: number;
  /** driving off: seconds the way has been blocked by someone on foot */
  waitT?: number;
  /** driving off: seconds stuck (nose against a car / wall) and seconds left reversing out */
  stuckT?: number;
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
  /** metres off ploughed ground (deep snow = stuck) */
  offD?: number;
  stuckMsg?: boolean;
  /** seconds of ignoring "stop" at speed */
  fleeT?: number;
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
  /** seconds the arrival taxi has spent pressed against something */
  stuck?: number;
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
  /** 0..1 how far the driver is leaning out of the window swiping the windscreen (hold B while driving) */
  leanOut?: number;
  vehicles: VehicleState[];
  current: number;
  nextId: number;
  taken: number[];
  skis: StolenSkis | null;
  licenceBanDay: number;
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
  /** the person a booked taxi goes to has left: before boarding the car drives off, in the first seconds of the ride the fare comes back */
  | { a: "taxiTargetGone"; who: string }
  | { a: "arriveTaxi"; name: string; x: number; z: number }
  | { a: "hopIn"; driver: number; nick: string; kind: VehicleKind; seat: number; x: number; y: number; z: number; yaw: number }
  | { a: "hopOut"; why?: string }
  | { a: "stealSkis"; itemId: number; board: boolean; x: number; z: number }
  | { a: "wakeProp"; propId: number; kind: VehicleKind; x: number; z: number; yaw: number; color: string }
  | { a: "tow" }
  | { a: "returnSkis"; x: number; z: number }
  /** render side: the departing poliisi van is out of sight -> drop it (never removed in view) */
  | { a: "policeGone" }
  /** render side: an impounded car is out of sight -> towed away (never vanishes in view) */
  | { a: "towed"; id: number };
