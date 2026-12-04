/**
 * Plain, serialisable state for drivable vehicles, the poliisi, taxis and stolen skis (see sim/vehicle.ts).
 * No three.js here.
 */

export type VehicleKind = "car" | "van" | "taxi" | "pickup" | "police" | "snowmobile" | "kicksled" | "snowcat";

export interface VehicleState {
  id: number;
  kind: VehicleKind;
  name: string;
  color: string;
  x: number;
  y: number;
  z: number;
  /** Facing angle like the player: forward = (-sin yaw, 0, -cos yaw). */
  yaw: number;
  vx: number;
  vz: number;
  /** smoothed steering -1..1 (render: front wheels / handlebars) */
  steer: number;
  /** signed forward speed m/s */
  speed: number;
  /** 0..100+ (smoke from 50, wrecked at 100) */
  damage: number;
  /** takeable prop id it was taken from (-1 = none) */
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
  /** snowed-in mound: has to be dug out (hold B) before it moves */
  buried?: boolean;
  /** the player has sat in it at least once (theft heat is charged then) */
  entered?: boolean;
  /** render hints */
  braking: boolean;
  drift: number;
  stolen: boolean;
}

export interface PoliceState {
  phase: "chase" | "leave";
  x: number;
  z: number;
  yaw: number;
  speed: number;
  /** index into DriveState.trail (pairs) the van is heading to */
  idx: number;
  t: number;
  nearT: number;
  stopT: number;
  warned: boolean;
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
}

export interface ChaserState {
  x: number;
  z: number;
  t: number;
  itemId: number;
  /** a short, render-side speech line (consumed by the renderer) */
  shout: string;
}

export interface StolenSkis {
  itemId: number;
  label: string;
  kind: "race" | "kids" | "normal" | "board";
}

export interface DriveState {
  vehicles: VehicleState[];
  /** id of the vehicle being driven, -1 = none */
  current: number;
  nextId: number;
  /** takeable prop ids (src/world/props.ts) that are gone from the world */
  taken: number[];
  skis: StolenSkis | null;
  /** cannot drive licence vehicles while day <= this */
  licenceBanDay: number;
  /** poliisi interest 0..100 (simple stand-in for a shared heat system) */
  heat: number;
  police: PoliceState | null;
  taxi: TaxiState | null;
  chaser: ChaserState | null;
  /** recent player vehicle positions [x0, z0, x1, z1, ...] (the poliisi follow it) */
  trail: number[];
  trailT: number;
  policeCd: number;
  msgCd: number;
  rentalNagged: boolean;
  seeded: boolean;
  /** day the drunk-driving warning was last shown for a given vehicle entry */
  drunkWarned: boolean;
  /** vehicle id being brushed / dug out right now (-1 = none; render hint) */
  brushing?: number;
  snowMsgCd?: number;
}

/** Everything the player can ask for (wrapped as Command { type: "drive" }). */
export type DriveCommand =
  | { a: "enterProp"; propId: number; kind: VehicleKind; x: number; z: number; yaw: number; color: string }
  | { a: "enterNpc"; kind: VehicleKind; x: number; z: number; yaw: number; color: string }
  | { a: "enterOwn"; id: number }
  /** turn a parked prop into a sim vehicle without getting in (to brush it / dig it out) */
  | { a: "claimProp"; propId: number; kind: VehicleKind; x: number; z: number; yaw: number; color: string; mound: boolean }
  | { a: "exit" }
  | { a: "callTaxi"; name: string; x: number; z: number }
  | { a: "boardTaxi" }
  | { a: "stealSkis"; itemId: number; board: boolean; x: number; z: number }
  | { a: "returnSkis"; x: number; z: number };
