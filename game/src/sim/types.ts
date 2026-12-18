/**
 * Simulation types. Plain serialisable data only — no three.js here.
 * The sim can later run on a server with the same commands.
 */
import type { LiftType, PisteData, WorldFeatures } from "../types";

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface SimWorld {
  features: WorldFeatures;
  heightAt(x: number, z: number): number;
  normalAt(x: number, z: number, out: Vec3): Vec3;
  pisteAt(x: number, z: number): PisteData | null;
  isOnRoad(x: number, z: number): boolean;
  /** on a footway / pedestrian path, not a car road (packed snow, skis glide). Optional: absent = never. */
  isOnPath?(x: number, z: number): boolean;
  collide(pos: Vec3, radius: number, feetY?: number): boolean;
  climbShapes?(x: number, z: number, r: number, out: import("./climbShape").ClimbShape[]): number;
  collideThin?(pos: Vec3, radius: number): boolean;
  /** metres of snowbank / drift snow above the terrain at x,z (0 = none); see sim/snowBank.ts. Optional: absent = no banks. */
  snowBankAt?(x: number, z: number): number;
  liftPath(liftId: string): LiftPath | null;
  interior?(id: string): InteriorWorld | null;
}

export interface InteriorState {
  id: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  seat: number;
}

export interface InteriorWorld {
  name: string;
  greeting: string;
  door: { x: number; z: number; yaw: number };
  spawn: { x: number; z: number; yaw: number };
  seats: { x: number; z: number; yaw: number; y: number }[];
  collide(pos: Vec3, r: number): boolean;
  floorAt(x: number, z: number): number;
}

export interface LiftPath {
  type: LiftType;
  name: string;
  points: Vec3[];
  cum: number[];
  total: number;
}

export type PlayerMode = "walk" | "ski" | "lift" | "inside" | "crashed" | "drive";

export interface PlayerState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  /** Facing angle (radians). Forward = (-sin yaw, 0, -cos yaw), like a three.js object facing -z. */
  yaw: number;
  mode: PlayerMode;
  grounded: boolean;
  steer: number;
  stumbleX: number;
  stumbleZ: number;
  liftId: string | null;
  liftS: number;
  fastForward: boolean;
  crashT: number;
  venueId: string | null;
  speed: number;
  tuck: boolean;
  plough: boolean;
  /** ski pole-push stroke phase 0..1 (undefined = not poling); render hint + physics pulse */
  pole?: number;
  walkPhase: number;
  airTime: number;
  /** on-foot jump from standing: seconds of anticipation crouch left before takeoff (render hint; absent = none) */
  jumpWind?: number;
  jumpCharge?: import("./jumpCharge").JumpCharge;
  /** level (0..1) of the jump let go this tick; cleared at the end of the tick */
  jumpGo?: number;
  /** level (0..1) of a standing jump waiting out its anticipation crouch (jumpWind) */
  jumpPow?: number;
  pisteId: string | null;
  onRoad: boolean;
  onPath?: boolean;
  trick?: import("./tricks").TrickState | null;
  butt?: boolean;
  buttStill?: number;
  buttMoved?: boolean;
  fall?: import("./fall").FallState | null;
  fallWearingSkis?: boolean;
  trip?: { t: number; dur: number; ang: number } | null;
  /** seconds of arm-waving balance after a sketchy landing (render hint) */
  wobble?: number;
  pee?: import("./pee").PeeAct | null;
  /** 0..1 how deep you're wading in a snowbank (render hint: high knees, puffs, crunch; sim/snowBank.ts) */
  wade?: number;
  /** 0..1 clambering up a bank face (render hint: effort pose) */
  climb?: number;
  bench?: import("./sit").BenchSeat | null;
  clm?: import("./climb").ClimbAct | null;
  perch?: import("./climb").Perch | null;
  bankHit?: number;
  liftDrop?: import("./liftExit").LiftDrop | null;
}

export interface Stats {
  energy: number;
  warmth: number;
  money: number;
  intox: number;
  fun: number;
  hangover: number;
  hasLiftPass: boolean;
  hasSkis: boolean;
  bladder?: number;
  carrots?: number;
  xcSkis?: "classic" | "skate";
  /** your own pair is a snowboard (sim/board.ts) */
  board?: boolean;
  skiRental?: "downhill" | "classic" | "skate" | "board";
}

export type ToastKind = "info" | "good" | "bad" | "drunk";
export interface Toast {
  text: string;
  kind: ToastKind;
  after?: boolean;
  /** ms on screen (default from the text's length, at most 5.5 s) */
  life?: number;
  /** UI-only (hud.toast direct, never from the sim): trusted markup instead of text (keycaps) */
  html?: string;
}

export interface SimState {
  version: 1;
  time: number;
  lastDay: number;
  clockShared?: boolean;
  rng: number;
  player: PlayerState;
  stats: Stats;
  /** Blackout sequence: t counts up in real seconds; null when not blacking out */
  blackout: { t: number; applied: boolean; dream?: import("./dream").Dream | null } | null;
  events: Toast[];
  venueLine: string;
  /** Set while walking around inside a building (null/undefined otherwise; old saves lack it). */
  interior?: InteriorState | null;
  cooldown: {
    patrol: number;
    cold: number;
    stumbleMsg: number;
    tired: number;
    quip?: number;
    hop?: number;
  };
  record: { topSpeed: number; distanceSkied: number; drinks: number; crashes: number };
  drive?: import("./driveTypes").DriveState;
  liftDoor?: { liftId: string; n: number };
  coldCrank?: number;
  snowAx?: { id: number; ax: number };
  brawl?: import("./brawl").BrawlState;
  carry?: import("./carry").CarryState;
  loot?: import("../loot/sim").LootState;
  seasonRockets?: number;
  seasonGifts?: string[];
  ice?: import("./ice").IceState;
  party?: import("./party").PartyState;
  crime?: import("./crime").CrimeState;
  pee?: import("./pee").PeeState;
  minigames?: import("./minigames").MinigameState;
  shotski?: import("./shotski").ShotSkiState;
  xc?: import("./xc").XcState;
  coat?: import("./coat").CoatState;
  tours?: import("../tours/state").ToursState;
  things?: import("../things/sim").ThingsState;
  drops?: import("../drops/sim").DropsState;
  encounters?: import("../encounters/sim").EncounterState;
  rep?: import("./rep").RepState;
}

export interface SimInput {
  forward: number;
  right: number;
  run: boolean;
  jump: boolean;
  jumpHeld?: boolean;
  jumpCharge?: boolean;
  jumpRelease?: boolean;
  camYaw: number;
  handbrake?: boolean;
  brush?: boolean;
  /** walking speed multiplier (0..1.2) while a conga line steers you / sets the pace (src/player/conga.ts) */
  speedMul?: number;
  aim?: boolean;
}

export type ItemId =
  | "carrot"
  | "beer"
  | "lonkero"
  | "jager"
  | "kossu"
  | "glogi"
  | "stew"
  | "water"
  | "coffee"
  | "liftpass"
  | "rental"
  | "smokes"
  | "salmari"
  | "fisu"
  | "jaloviina"
  | "vissy"
  | "cider"
  | "teraglogi"
  | "minttu"
  | "gambina"
  | "kuohari"
  | "metri"
  | "pontikka"
  | "flask"
  | "lohikeitto"
  | "leipajuusto"
  | "nieria"
  | "poropizza"
  | "burger"
  | "kebab"
  | "makkaraperunat"
  | "atomi"
  | "makkara"
  | "korvapuusti"
  | "munkki"
  | "mustikkapiirakka"
  | "pannukakku"
  | "karjalanpiirakka"
  | "kaakao"
  | "patteri"
  | "ipa"
  | "stout"
  | "gt"
  | "revontuli"
  | "vodkapatteri"
  | "wine"
  | "lakka"
  | "avec"
  | "kingcrab"
  | "muikku"
  | "loimulohi"
  | "whitewine"
  | "ramen"
  | "sushi"
  | "gyoza"
  | "baobun"
  | "sake"
  | "xcclassic"
  | "xcskate"
  | "boardrental"
  | "haalarikalja"
  | "discopink"
  | "porsasshot"
  | "blacktaiga"
  | "matepakkanen"
  | "magnum"
  | "tuolihissi"
  | "jaalasi";

export type ActionId = "dance" | "karaoke" | "sleep" | "sauna" | "avanto" | "avantoWin" | import("./party").PartyAction;

export type Command =
  | { type: "buy"; item: ItemId }
  | { type: "enter"; venueId: string }
  | { type: "leave" }
  | { type: "toggleSkis"; butt?: boolean }
  | { type: "rideLift"; liftId: string }
  | { type: "fastForward"; on: boolean }
  | { type: "liftExit" }
  | { type: "act"; action: ActionId }
  | { type: "teleport"; x: number; z: number; yaw?: number }
  | { type: "hop"; id: string }
  | { type: "drive"; cmd: import("./driveTypes").DriveCommand }
  | { type: "brawl"; cmd: import("./brawl").BrawlCommand }
  | { type: "carry"; cmd: import("./carry").CarryCommand }
  | { type: "crime"; cmd: import("./crime").CrimeCommand }
  | { type: "loot"; cmd: import("../loot/sim").LootCommand }
  | { type: "things"; cmd: import("../things/sim").ThingsCommand }
  | { type: "interiorWarp"; x: number; z: number; yaw: number }
  | { type: "sit"; seat: number }
  | import("./sit").SitCommand
  | import("./pee").PeeCommand
  | import("./bargames").BarGameCommand
  | { type: "minigame"; cmd: import("./minigames").MinigameCommand }
  | { type: "shotski"; cmd: import("./shotski").ShotSkiCommand }
  | import("./conga").CongaCommand
  | { type: "xc"; cmd: import("./xc").XcCommand }
  | { type: "coat"; cmd: import("./coat").CoatCommand }
  | import("./skiHire").SkiHireCommand
  | import("./climb").ClimbCommand
  | { type: "drops"; cmd: import("../drops/sim").DropCommand }
  | { type: "encounter"; cmd: import("../encounters/sim").EncounterCommand }
  | import("../pikefrenzy/sim").PikeCommand;
