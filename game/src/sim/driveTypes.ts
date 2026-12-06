/**
 * Plain, serialisable state for drivable vehicles, the poliisi, taxis and stolen skis (see sim/vehicle.ts).
 * No three.js here.
 */

export type VehicleKind = "car" | "van" | "taxi" | "pickup" | "police" | "snowmobile" | "kicksled" | "snowcat";

export interface VehicleState {
  /** (banks) bank snow depth under / in front of it this tick (render hint: snow kicked up; sim/snowBank.ts) */
  bank?: number;
  /** driverless: you bailed out and it keeps rolling until it stops or hits something */
  rolling?: boolean;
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
  /** impounded by the poliisi: locked, stays parked until the player is well away, then towed */
  impounded?: boolean;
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
  // ---- crash damage (sim/carCrash.ts; all optional so old saves load; cleared by a tow / repair)
  /** crumple 0..1 per zone: [front, rear, left, right] */
  dent?: number[];
  /** bumpers [front, rear]: 0 fine, 1 hanging off one side, 2 fell off */
  bumper?: number[];
  /** the airbag went off (big frontal hit) */
  airbag?: boolean;
  /** cracked windscreen */
  cracked?: boolean;
  /** yaw rate from a collision (rad/s, decays) */
  spinV?: number;
  /** vertical speed (m/s) while following the ground / flying off a kicker */
  vy?: number;
  /** airborne (off a kicker / crest) */
  air?: boolean;
  /** last throttle direction in deep snow (+1 / -1): W/S alternation rocks a stuck car free */
  rock?: number;
  /** parked / abandoned and sliding after being hit (sim/vehicle.ts stepLoose) */
  loose?: boolean;
  /** car alarm going off (s left; render blinks + horn) */
  alarm?: number;
  /** how far the body has sunk into deep snow (m, render hint; see vehicleSink() in sim/vehicle.ts) */
  sink?: number;
  /** (snowcar) yaw rate rad/s (d yaw / dt) of the tyre-grip model (sim/snowCar.ts) */
  yawV?: number;
  /** (snowcar) render / audio hints: driven-wheel spin over ground speed (m/s), body slip angle (rad, + = sliding right) */
  wspin?: number;
  slip?: number;
  /** tumbling / lying on its side or roof (null = on its wheels) */
  flip?: FlipState | null;
}

/** A rollover (sim/carCrash.ts). Render: body roll (z) / pitch (x) about the car's middle. */
export interface FlipState {
  roll: number;
  pitch: number;
  /** angular rates rad/s */
  vr: number;
  vp: number;
  /** settled on its side / roof (false = still tumbling or flying) */
  rest: boolean;
  /** pushing it back onto its wheels 0..1 */
  push: number;
  /** quarter-turns counted so far (damage + crunch per quarter) */
  q: number;
}

/** Hinaus (tow + repair) on its way to a vehicle (sim/carCrash.ts). */
export interface TowState {
  id: number;
  t: number;
  fee: number;
}

export interface PoliceState {
  /** (police) "stop": pulled over, the van parked behind you while an officer walks up, talks, walks back */
  phase: "chase" | "stop" | "leave";
  /** (police) the roadside stop: stage, seconds in it, walk time each way, the car to impound once you're out */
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
  /** (police) seconds the player has stood still near the van on foot (-> a stop on foot) */
  footT?: number;
  /** (police) the car the player was in when the van started tailing them (for a stop on foot) */
  lastCar?: number;
  /** (police) driving off: seconds the way has been blocked by someone on foot */
  waitT?: number;
  /** (police) driving off: seconds stuck (nose against a car / wall) and seconds left reversing out */
  stuckT?: number;
  revT?: number;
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
  /** part of a wanted pursuit (sim/wanted.ts); leaves when it ends */
  pursuit?: boolean;
  /** metres off ploughed ground (deep snow = stuck) */
  offD?: number;
  stuckMsg?: boolean;
  /** seconds of ignoring "stop" at speed */
  fleeT?: number;
  /** (policeintel) next line-of-sight check (s); trail length (pairs) when it last saw you; search plan generation + spot index */
  losT?: number;
  seenN?: number;
  sgen?: number;
  si?: number;
  /** (crash) sideways slip velocity after a collision and yaw rate (sim/vehicle.ts) */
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
  /** joining players: drive in (no fade) and drop the player at dest */
  arrive?: boolean;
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

/**
 * Riding as a passenger in another (online) player's vehicle. The render/net side keeps x/y/z/yaw/speed
 * in sync with the driver's car every frame (src/drive connectNet); the sim just sits us in the seat.
 */
export interface RideState {
  /** driver's player id (net) */
  driver: number;
  nick: string;
  kind: VehicleKind;
  /** 1..3 (see RIDE_SEATS in sim/vehicle.ts; 0 is the driver's seat) */
  seat: number;
  /** the driver's car centre / heading / signed speed */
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
  /** passenger in another player's vehicle (player mode "drive", current -1) */
  ride?: RideState | null;
  /** (crash) Hinaus-Pertti is on his way (sim/carCrash.ts) */
  tow?: TowState | null;
  /** (crash) vehicle id being pushed back onto its wheels (-1 = none; render hint) */
  pushing?: number;
  /** (crash) other players standing next to that vehicle, helping (render/net side sets it) */
  pushHelpers?: number;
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
  /** (taxiphone) phone → Ruber: cancel a taxi that is still coming / waiting (nothing paid yet) */
  | { a: "cancelTaxi" }
  /** move the drop of a booked taxi you have not yet got into (the person it goes to moved); the fare follows the distance */
  | { a: "moveTaxiDrop"; x: number; z: number }
  /** the person a booked taxi goes to has left: before boarding the car drives off, in the first seconds of the ride the fare comes back */
  | { a: "taxiTargetGone"; who: string }
  /** a new player arrives by taxi next to the others (src/net); free */
  | { a: "arriveTaxi"; name: string; x: number; z: number }
  /** hop in as a passenger next to another player (src/net) */
  | { a: "hopIn"; driver: number; nick: string; kind: VehicleKind; seat: number; x: number; y: number; z: number; yaw: number }
  /** get out of the ride; why = the driver left / vanished (then we are dropped beside the car, no jumping) */
  | { a: "hopOut"; why?: string }
  | { a: "stealSkis"; itemId: number; board: boolean; x: number; z: number }
  /** (crash) a parked car prop the player's car is about to hit becomes a real (parked) sim vehicle, no theft */
  | { a: "wakeProp"; propId: number; kind: VehicleKind; x: number; z: number; yaw: number; color: string }
  /** (crash) phone "Hinaus": tow truck comes and fixes your (most recent / nearest) damaged vehicle for a fee */
  | { a: "tow" }
  | { a: "returnSkis"; x: number; z: number }
  /** (police) render side: the departing poliisi van is out of sight -> drop it (never removed in view) */
  | { a: "policeGone" }
  /** (police) render side: an impounded car is out of sight -> towed away (never vanishes in view) */
  | { a: "towed"; id: number };
