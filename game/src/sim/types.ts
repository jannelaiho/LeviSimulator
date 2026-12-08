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

/** What the sim needs to know about the world (adapter over the render-side World). */
export interface SimWorld {
  features: WorldFeatures;
  heightAt(x: number, z: number): number;
  normalAt(x: number, z: number, out: Vec3): Vec3;
  pisteAt(x: number, z: number): PisteData | null;
  isOnRoad(x: number, z: number): boolean;
  /** (pathski) on a footway / pedestrian path, not a car road (packed snow, skis glide). Optional: absent = never. */
  isOnPath?(x: number, z: number): boolean;
  /** Pushes pos out of buildings (mutates x/z). True if it collided. */
  collide(pos: Vec3, radius: number, feetY?: number): boolean; // (climb) feetY: on foot, what is below the feet doesn't block
  /** (climb) climbable obstacles / buildings near x,z (sim/climbShape.ts). Optional: absent = nothing to climb. */
  climbShapes?(x: number, z: number, r: number, out: import("./climbShape").ClimbShape[]): number;
  /** (solid) on foot only: pushes pos out of lamp posts and sign / flag / banner poles (src/world/thinSolids.ts). Optional: absent = none. */
  collideThin?(pos: Vec3, radius: number): boolean;
  /** (banks) metres of snowbank / drift snow above the terrain at x,z (0 = none); see sim/snowBank.ts. Optional: absent = no banks. */
  snowBankAt?(x: number, z: number): number;
  liftPath(liftId: string): LiftPath | null;
  /** Walkable building interior by id (venue id or e.g. "mokki"); provided by src/interiors. */
  interior?(id: string): InteriorWorld | null;
}

/** Walkable interior the player is in: plain data in that interior's local coordinates (y = floor height). */
export interface InteriorState {
  id: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** index into InteriorWorld.seats, -1 = standing */
  seat: number;
}

/** Deterministic collision / spawn info for one interior (built from the id, no three.js). */
export interface InteriorWorld {
  name: string;
  greeting: string;
  /** Outdoor door position and the facing when walking out. */
  door: { x: number; z: number; yaw: number };
  spawn: { x: number; z: number; yaw: number };
  seats: { x: number; z: number; yaw: number; y: number }[];
  /** Push a circle out of walls/furniture (mutates x/z). */
  collide(pos: Vec3, r: number): boolean;
  floorAt(x: number, z: number): number;
}

export interface LiftPath {
  type: LiftType;
  name: string;
  points: Vec3[];
  /** cumulative distance at each point */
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
  /** Smoothed (drunk-delayed) steering -1..1 */
  steer: number;
  /** Stumble push (walk), decays */
  stumbleX: number;
  stumbleZ: number;
  liftId: string | null;
  liftS: number;
  fastForward: boolean;
  crashT: number;
  venueId: string | null;
  // Animation hints for the renderer
  speed: number;
  tuck: boolean;
  plough: boolean;
  /** ski pole-push stroke phase 0..1 (undefined = not poling); render hint + physics pulse */
  pole?: number;
  walkPhase: number;
  airTime: number;
  /** (gait) on-foot jump from standing: seconds of anticipation crouch left before takeoff (render hint; absent = none) */
  jumpWind?: number;
  /** a jump being charged: Space held on foot or on skis (sim/jumpCharge.ts); absent = none */
  jumpCharge?: import("./jumpCharge").JumpCharge;
  /** level (0..1) of the jump let go this tick; cleared at the end of the tick */
  jumpGo?: number;
  /** level (0..1) of a standing jump waiting out its anticipation crouch (jumpWind) */
  jumpPow?: number;
  pisteId: string | null;
  onRoad: boolean;
  /** (pathski) the road under you is a footway / pedestrian path (packed snow, not gritted); absent on old saves */
  onPath?: boolean;
  /** Air trick in progress (sim/tricks.ts; absent on old saves) */
  trick?: import("./tricks").TrickState | null;
  /** Sliding down the hill on your butt (mode "ski" without skis; absent on old saves) */
  butt?: boolean;
  buttStill?: number;
  buttMoved?: boolean;
  /** falls (sim/fall.ts): the "crashed" slide / lie / get-up state (null / absent when not crashed) */
  fall?: import("./fall").FallState | null;
  /** Whether skis were worn when the current fall started; absent on older saves. */
  fallWearingSkis?: boolean;
  /** drunk trip on foot: a stumble step in direction ang (math angle in x/z) lasting dur s (render hint) */
  trip?: { t: number; dur: number; ang: number } | null;
  /** seconds of arm-waving balance after a sketchy landing (render hint) */
  wobble?: number;
  /** (pee) going for a pee right now (sim/pee.ts; render hint too) */
  pee?: import("./pee").PeeAct | null;
  /** (banks) 0..1 how deep you're wading in a snowbank (render hint: high knees, puffs, crunch; sim/snowBank.ts) */
  wade?: number;
  /** (banks) 0..1 clambering up a bank face (render hint: effort pose) */
  climb?: number;
  /** (sit) sitting on an outdoor bench / chair (sim/sit.ts; render hint too: src/player/sit.ts). Absent = standing. */
  bench?: import("./sit").BenchSeat | null;
  /** (climb) vault / mantle / hang / pull-up / slap in progress (sim/climb.ts; render hint too). Absent = none. */
  clm?: import("./climb").ClimbAct | null;
  /** (climb) standing on a climbable top (car roof, shed, wall); you ride along if it moves. Absent = on the ground. */
  perch?: import("./climb").Perch | null;
  /** (banks) trip-into-a-bank cooldown (s) */
  bankHit?: number;
  /** (liftexit) dropping off a lift mid-ride: airborne until it lands, then the landing / fall (sim/liftExit.ts) */
  liftDrop?: import("./liftExit").LiftDrop | null;
}

export interface Stats {
  energy: number; // 0-100
  warmth: number; // 0-100
  money: number; // euros
  intox: number; // 0-100
  fun: number; // score
  hangover: number; // 0-100
  hasLiftPass: boolean;
  hasSkis: boolean;
  /** (pee) 0-100, sim/pee.ts (absent on old saves = 0) */
  bladder?: number;
  /** (carrot) carrots in your pocket (quest "A nose for art"; absent = 0) */
  carrots?: number;
  /** (xc) the skis you have are cross-country skis of this kind (absent = downhill skis; sim/xc.ts) */
  xcSkis?: "classic" | "skate";
  /** (skis) rented for the whole trip: the kind of pair on your rental contract (sim/skiHire.ts). Lost skis are re-issued cheaply. */
  skiRental?: "downhill" | "classic" | "skate";
}

export type ToastKind = "info" | "good" | "bad" | "drunk";
export interface Toast {
  text: string;
  kind: ToastKind;
  /** (fix3) a lesser line: the HUD holds it back until no other toast is on screen (at most ~12 s) */
  after?: boolean;
  /** (fix3) ms on screen (default from the text's length, at most 5.5 s) */
  life?: number;
  /** (fix3) UI-only (hud.toast direct, never from the sim): trusted markup instead of text (keycaps), and a tap /
   *  click action (the card pack "open it now" offer) */
  html?: string;
  tap?: () => void;
}

export interface SimState {
  version: 1;
  /** Game minutes since Day 1 00:00 */
  time: number;
  /** Day number last seen, to detect midnight / sleep rollovers */
  lastDay: number;
  /**
   * (clock) Transient: true while online, where s.time is locked to the shared world clock (src/net/worldClock.ts).
   * Time skips (sleep, blackout, dancing, taxi…) become no-ops for the clock; their effects still apply.
   * Cleared on load (deserialize); main.ts sets it every frame.
   */
  clockShared?: boolean;
  rng: number;
  player: PlayerState;
  stats: Stats;
  /** Blackout sequence: t counts up in real seconds; null when not blacking out */
  blackout: { t: number; applied: boolean } | null;
  /** Toasts produced this step, drained by the UI (not saved) */
  events: Toast[];
  /** Last line shown in a venue menu */
  venueLine: string;
  /** Set while walking around inside a building (null/undefined otherwise; old saves lack it). */
  interior?: InteriorState | null;
  cooldown: {
    patrol: number;
    cold: number;
    stumbleMsg: number;
    tired: number /** flavour-text cooldown (game min), see quip() */;
    quip?: number /** game minute of the last map teleport (sim/hop.ts) */;
    hop?: number;
  };
  record: { topSpeed: number; distanceSkied: number; drinks: number; crashes: number };
  /** Vehicles, poliisi, taxis, stolen skis (sim/vehicle.ts; old saves lack it) */
  drive?: import("./driveTypes").DriveState;
  /** Brawls: heat, knockdowns, bar bans, putka (sim/brawl.ts; old saves lack it) */
  brawl?: import("./brawl").BrawlState;
  /** Hands: held drink / cigarette, smokes, things put down outdoors (sim/carry.ts; old saves lack it) */
  carry?: import("./carry").CarryState;
  /** (loot) found things: today's taken spots, your pockets, the headlamp (src/loot/sim.ts; old saves lack it) */
  loot?: import("../loot/sim").LootState;
  /** (season) rockets bought at Rasse's stand, spent through the equipment wheel or ambient E action */
  seasonRockets?: number;
  /** (season) tonttu gift keys already taken (old saves lack them) */
  seasonGifts?: string[];
  /** Lake ice: cracking, holes, swimming, wrecks (sim/ice.ts; old saves lack it) */
  ice?: import("./ice").IceState;
  /** Party tracker: drinks today, regulars, achievements, drinking contests (sim/party.ts; old saves lack it) */
  party?: import("./party").PartyState;
  /** Weapons in hand, petty crime, odd jobs (sim/crime.ts; old saves lack it) */
  crime?: import("./crime").CrimeState;
  /** (pee) bladder bookkeeping (sim/pee.ts; old saves lack it) */
  pee?: import("./pee").PeeState;
  /** (outgames) ice fishing gear / catch / records, mölkky (sim/minigames.ts; old saves lack it) */
  minigames?: import("./minigames").MinigameState;
  /** (shotski) shot ski rounds + NPC invitations (sim/shotski.ts; old saves lack it) */
  shotski?: import("./shotski").ShotSkiState;
  /** (xc) cross-country skiing: rhythm, stamina / sweat, course times (sim/xc.ts; old saves lack it) */
  xc?: import("./xc").XcState;
  /** (coat) narikka: jacket checked at a venue, ticket, cold / sweat (sim/coat.ts; old saves lack it) */
  coat?: import("./coat").CoatState;
  /** (tours) day trips: the paid booking, personal bests, trip memories (src/tours/state.ts; old saves lack it) */
  tours?: import("../tours/state").ToursState;
  /** fires you fed / grills you lit (local), hand warmers, the Rahaa ATM account, a jammed vending machine (src/things/sim.ts; old saves lack it) */
  things?: import("../things/sim").ThingsState;
  /** things just dropped for others to pick up, and the line about it (src/drops/sim.ts; old saves lack it) */
  drops?: import("../drops/sim").DropsState;
}

/** Continuous input sampled each tick. */
export interface SimInput {
  forward: number; // -1..1 (W/S)
  right: number; // -1..1 (D/A)
  run: boolean;
  /** Space went down this tick (one-tick pulse): stand up, pole, pull up… On foot and on skis it starts a charge */
  jump: boolean;
  /** Space is down (sled: lie back / spin; a charging jump needs it) */
  jumpHeld?: boolean;
  /** this Space press was given to jumping and is still held (src/player/controls.ts) */
  jumpCharge?: boolean;
  /** Space came up this tick after a press given to jumping: the charged jump goes (sim/jumpCharge.ts) */
  jumpRelease?: boolean;
  /** Camera yaw, so walking is camera-relative */
  camYaw: number;
  /** Held Space while driving (sim/vehicle.ts) */
  handbrake?: boolean;
  /** Held hold-E on foot / hold-Q at the wheel (or the old B): brush snow off / dig out a vehicle, max wipers (sim/vehicle.ts) */
  brush?: boolean;
  /** (conga) walking speed multiplier (0..1.2) while a conga line steers you / sets the pace (src/player/conga.ts) */
  speedMul?: number;
  /** (xc) forward comes from the touch stick: XC strides keep their own rhythm while it's held (sim/xc.ts) */
  xcAuto?: boolean;
  /** (shoot) a gun is shouldered (src/player/guns.ts steer): walk at 0.45, no sprint, the body keeps facing the aim */
  aim?: boolean;
}

export type ItemId =
  | "carrot" // (carrot) "A nose for art": bought at a shop, carried to Veikko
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
  // (venues) per-establishment menus (src/sim/items.ts, src/sim/venueStyle.ts)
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
  // (xc) cross-country ski rental (sim/xc.ts)
  | "xcclassic"
  | "xcskate"
  // (clubs) club signature drinks (sim/clubs.ts, sim/items.ts)
  | "haalarikalja"
  | "discopink"
  | "porsasshot"
  | "blacktaiga"
  | "matepakkanen"
  | "magnum"
  | "tuolihissi"
  | "jaalasi";

export type ActionId = "dance" | "karaoke" | "sleep" | "sauna" | "avanto" | import("./party").PartyAction;

export type Command =
  | { type: "buy"; item: ItemId }
  | { type: "enter"; venueId: string }
  | { type: "leave" }
  | { type: "toggleSkis"; butt?: boolean }
  | { type: "rideLift"; liftId: string }
  | { type: "fastForward"; on: boolean }
  /** (liftexit) let go / jump off / try the gondola door mid-ride (sim/liftExit.ts) */
  | { type: "liftExit" }
  | { type: "act"; action: ActionId }
  | { type: "teleport"; x: number; z: number; yaw?: number }
  /** the big map's teleport to a hotspot (by id, sim/hopSpots.ts): refused or recharging per sim/hop.ts */
  | { type: "hop"; id: string }
  /** Vehicles / taxi / stolen skis (sim/vehicle.ts) */
  | { type: "drive"; cmd: import("./driveTypes").DriveCommand }
  /** Punches, getting hit, police (sim/brawl.ts) */
  | { type: "brawl"; cmd: import("./brawl").BrawlCommand }
  /** Sip / smoke / put down / pick up (sim/carry.ts) */
  | { type: "carry"; cmd: import("./carry").CarryCommand }
  /** Weapons, robbery, jobs, chats with the poliisi (sim/crime.ts) */
  | { type: "crime"; cmd: import("./crime").CrimeCommand }
  /** (loot) found things: pockets, taken spots (src/loot/sim.ts) */
  | { type: "loot"; cmd: import("../loot/sim").LootCommand }
  /** fires, the ATM, vending machines and yard props (src/things/sim.ts) */
  | { type: "things"; cmd: import("../things/sim").ThingsCommand }
  /** Interior only: move within the interior (e.g. hotel lift lobby -> room). */
  | { type: "interiorWarp"; x: number; z: number; yaw: number }
  /** Interior only: sit on seat index (-1 = stand up). */
  | { type: "sit"; seat: number }
  /** (sit) outdoors: sit on a bench / chair (null = stand up), sim/sit.ts */
  | import("./sit").SitCommand
  /** (pee) go for a pee outdoors / use the WC indoors (sim/pee.ts) */
  | import("./pee").PeeCommand
  /** (bargames) darts / arm wrestling result (sim/bargames.ts) */
  | import("./bargames").BarGameCommand
  /** (outgames) ice fishing + mölkky (sim/minigames.ts) */
  | { type: "minigame"; cmd: import("./minigames").MinigameCommand }
  /** (shotski) order / join / Space timing on a shot ski (sim/shotski.ts) */
  | { type: "shotski"; cmd: import("./shotski").ShotSkiCommand }
  /** (conga) kicks on the beat / a finished conga line (sim/conga.ts) */
  | import("./conga").CongaCommand
  /** (xc) course start / abort, kota drink (sim/xc.ts) */
  | { type: "xc"; cmd: import("./xc").XcCommand }
  /** (coat) hand in / collect the jacket at the coat check (sim/coat.ts) */
  | { type: "coat"; cmd: import("./coat").CoatCommand }
  /** (skis) SkiBuddy delivery handover / re-issue lost rental skis (sim/skiHire.ts) */
  | import("./skiHire").SkiHireCommand
  /** (climb) an officer saw you up on a car / roof (sim/climb.ts) */
  | import("./climb").ClimbCommand
  /** drop a thing for anyone to pick up / a thing picked up (src/drops/sim.ts) */
  | { type: "drops"; cmd: import("../drops/sim").DropCommand };
