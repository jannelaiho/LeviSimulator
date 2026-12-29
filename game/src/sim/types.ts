export type { ItemId, ToastKind } from "./itemTypes";
import type { ItemId, ToastKind } from "./itemTypes";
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
  isOnPath?(x: number, z: number): boolean;
  collide(pos: Vec3, radius: number, feetY?: number): boolean;
  climbShapes?(x: number, z: number, r: number, out: import("./climbShapeTypes").ClimbShape[]): number;
  collideThin?(pos: Vec3, radius: number): boolean;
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
  seats: { x: number; z: number; yaw: number; y: number; type?: string }[];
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
  yaw: number;
  mode: PlayerMode;
  grounded: boolean;
  steer: number;
  stumbleX: number;
  stumbleZ: number;
  liftId: string | null;
  liftS: number;
  fastForward: boolean;
  /** seconds for which a friend in the same chair has hurried my ride too */
  hurriedFor?: number;
  /** I have said no to that, for the rest of this ride or until I hurry myself */
  keepsPace?: boolean;
  crashT: number;
  venueId: string | null;
  speed: number;
  tuck: boolean;
  plough: boolean;
  pole?: number;
  walkPhase: number;
  airTime: number;
  jumpWind?: number;
  jumpCharge?: import("./jumpChargeTypes").JumpCharge;
  jumpGo?: number;
  jumpPow?: number;
  pisteId: string | null;
  onRoad: boolean;
  onPath?: boolean;
  trick?: import("./tricksTypes").TrickState | null;
  butt?: boolean;
  buttStill?: number;
  buttMoved?: boolean;
  fall?: import("./fallTypes").FallState | null;
  fallWearingSkis?: boolean;
  trip?: { t: number; dur: number; ang: number } | null;
  wobble?: number;
  pee?: import("./peeTypes").PeeAct | null;
  wade?: number;
  climb?: number;
  bench?: import("./sitTypes").BenchSeat | null;
  clm?: import("./climbTypes").ClimbAct | null;
  perch?: import("./climbTypes").Perch | null;
  bankHit?: number;
  liftDrop?: import("./liftExitTypes").LiftDrop | null;
}

export interface Stats {
  energy: number;
  warmth: number;
  money: number;
  intox: number;
  fun: number;
  hangover: number;
  hasLiftPass: boolean;
  passNextDay?: boolean;
  hasSkis: boolean;
  bladder?: number;
  carrots?: number;
  xcSkis?: "classic" | "skate";
  board?: boolean;
  skiRental?: "downhill" | "classic" | "skate" | "board";
}

export interface Toast {
  text: string;
  kind: ToastKind;
  after?: boolean;
  life?: number;
  html?: string;
  /** a newer message of the same series replaces the ones still waiting */
  series?: string;
  /** an announcement of the day's programme */
  announce?: boolean;
}

export interface SimState {
  version: 1;
  time: number;
  lastDay: number;
  clockShared?: boolean;
  liftStall?: boolean;
  rng: number;
  player: PlayerState;
  stats: Stats;
  blackout: { t: number; applied: boolean; dream?: import("./dreamTypes").Dream | null } | null;
  events: Toast[];
  venueLine: string;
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
  brawl?: import("./brawlTypes").BrawlState;
  carry?: import("./carryTypes").CarryState;
  loot?: import("../loot/simTypes").LootState;
  seasonRockets?: number;
  seasonSparklers?: number;
  seasonGifts?: string[];
  lastParcels?: import("../lastParcels/rules").Round;
  nuutti?: import("../nuutti/rules").NuuttiState;
  claims?: Record<string, string>;
  sunExcuse?: boolean;
  sunSeen?: string;
  twig?: string;
  soup?: import("../peasoup/simTypes").SoupState;
  /** venue ids stamped on the coffee card, oldest first */
  coffeeCard?: string[];
  press?: import("../pressphoto/types").PressState;
  foundPhone?: import("../foundphone/types").FoundPhoneState;
  ice?: import("./iceTypes").IceState;
  dips?: number;
  greeted?: { day: number; lines: Record<string, string> };
  party?: import("./partyTypes").PartyState;
  crime?: import("./crimeTypes").CrimeState;
  pee?: import("./peeTypes").PeeState;
  minigames?: import("./minigamesTypes").MinigameState;
  fishnet?: import("../fishnet/simTypes").FishnetState;
  tin?: import("../newyeartin/kept").TinState;
  promise?: import("../promises/sim").PromiseState;
  cold?: import("../coldspot/simTypes").ColdState;
  hut?: import("../hut/simTypes").HutState;
  hunt?: import("../player/huntSave").HuntSave;
  bait?: number;
  prizeDeer?: import("../prizeDeer/simTypes").PrizeDeerState;
  roofload?: import("../roofload/simTypes").RoofBook;
  shotski?: import("./shotskiTypes").ShotSkiState;
  xc?: import("./xcTypes").XcState;
  coat?: import("./coatTypes").CoatState;
  tours?: import("../../../places/levi/content/tours/stateTypes").ToursState;
  things?: import("../things/simTypes").ThingsState;
  drops?: import("../drops/simTypes").DropsState;
  encounters?: import("../encounters/simTypes").EncounterState;
  rep?: import("./repTypes").RepState;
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
  speedMul?: number;
  aim?: boolean;
  /** how many times slower the player may press, see comfort/timing.ts */
  ease?: number;
}

export type ActionId = "dance" | "karaoke" | "sleep" | "sauna" | "avanto" | "avantoWin" | import("./partyTypes").PartyAction;

export type Command =
  | { type: "buy"; item: ItemId }
  | { type: "enter"; venueId: string }
  | { type: "leave" }
  | { type: "toggleSkis"; butt?: boolean }
  | { type: "rideLift"; liftId: string }
  | { type: "fastForward"; on: boolean }
  | { type: "liftExit" }
  | { type: "act"; action: ActionId }
  | { type: "teleport"; x: number; z: number; yaw?: number; apart?: true }
  | { type: "hop"; id: string }
  | { type: "drive"; cmd: import("./driveTypes").DriveCommand }
  | { type: "brawl"; cmd: import("./brawlTypes").BrawlCommand }
  | { type: "carry"; cmd: import("./carryTypes").CarryCommand }
  | { type: "crime"; cmd: import("./crimeTypes").CrimeCommand }
  | { type: "loot"; cmd: import("../loot/simTypes").LootCommand }
  | { type: "things"; cmd: import("../things/simTypes").ThingsCommand }
  | { type: "interiorWarp"; x: number; z: number; yaw: number }
  | { type: "sit"; seat: number }
  | import("./sitTypes").SitCommand
  | import("./peeTypes").PeeCommand
  | import("./bargamesTypes").BarGameCommand
  | { type: "minigame"; cmd: import("./minigamesTypes").MinigameCommand }
  | { type: "fishnet"; cmd: import("../fishnet/simTypes").FishnetCommand }
  | { type: "tin"; cmd: import("../newyeartin/kept").TinCommand }
  | { type: "promise"; cmd: import("../promises/sim").PromiseCommand }
  | { type: "cold"; cmd: import("../coldspot/simTypes").ColdCommand }
  | { type: "hut"; cmd: import("../hut/simTypes").HutCommand }
  | { type: "prizeDeer"; cmd: import("../prizeDeer/simTypes").PrizeDeerCommand }
  | { type: "roofload"; cmd: import("../roofload/simTypes").RoofCommand }
  | { type: "shotski"; cmd: import("./shotskiTypes").ShotSkiCommand }
  | import("./congaTypes").CongaCommand
  | { type: "xc"; cmd: import("./xcTypes").XcCommand }
  | { type: "coat"; cmd: import("./coatTypes").CoatCommand }
  | import("./skiHireTypes").SkiHireCommand
  | import("./climbTypes").ClimbCommand
  | { type: "drops"; cmd: import("../drops/simTypes").DropCommand }
  | { type: "encounter"; cmd: import("../encounters/simTypes").EncounterCommand }
  | import("../pikefrenzy/simTypes").PikeCommand;
