/**
 * What a feature gets from the game (AppContext) and what it declares (Feature). A feature lives in its own
 * folder as a `*.feature.ts` file and is found by src/features/registry.ts; main.ts does not name it.
 * Only types and defineFeature(): importing this costs a feature nothing at run time.
 */
import type * as THREE from "three";
import type { PisteData } from "../types";
import type { loadWorld } from "../world";
import type { Command, SimInput, SimState, SimWorld, ToastKind } from "../sim";
import type { Hud } from "../ui/hud";
import type { ChoiceWheel } from "../ui/choiceWheel";
import type { Controls } from "../player/controls";
import type { Avatar } from "../player/avatar";
import type { NpcSystem } from "../npc";
import type { DriveSystem } from "../drive";
import type { CameraRig } from "../player/cameraRig";
import type { Graphics } from "../render";
import type { BrawlGlue } from "../player/brawl";
import type { PoliceGlue } from "../player/police";
import type { Net } from "../net";
import type { WorldClock } from "../net/worldClock";
import type { Profiles } from "../profiles";
import type { InteriorSystem } from "../interiors";
import type { CrimeGlue } from "../player/crime";
import type { EventSystem } from "../events";
import type { QuestSystem } from "../quests";
import type { ActionKeys } from "../player/actions";
import type { Wheels } from "../player/wheels";
import type { ShotSkiGlue } from "../player/shotski";
import type { SkiHire } from "../player/skiHire";
import type { Phone } from "../player/phone";
import type { Notifier } from "../ui/notif";
import type { Cards } from "../cards";
import type { FootKnock } from "../props/footKnock";
import type { Minigames } from "../minigames";
import type { ToursGlue } from "../tours";
import type { ReindeerRide } from "../player/reindeerRide";
import type { SledHill } from "../sledhill";
import type { CongaGlue } from "../player/conga";
import type { mountJoin } from "../events/join";

/**
 * Systems published by name. main.ts publishes the ones it still builds itself; a feature that returns a value
 * from mount() publishes it under its own id, and adds the type here from its own file:
 *   declare module "../features/context" { interface Handles { tracks: Tracks } }
 * A name is "settled" once published, even as null (a system whose flag is off).
 */
export interface Handles {
  brawl: BrawlGlue;
  /** published once attached to the avatar, the wire and the emote hooks */
  police: PoliceGlue;
  net: Net;
  worldClock: WorldClock;
  profiles: Profiles;
  interiors: InteriorSystem;
  crime: CrimeGlue;
  events: EventSystem;
  quests: QuestSystem;
  /** published after the built-in E / Q actions are registered */
  keys: ActionKeys;
  wheels: Wheels;
  shotski: ShotSkiGlue;
  skiHire: SkiHire;
  phone: Phone;
  notifier: Notifier;
  cards: Cards | null;
  footKnock: FootKnock | null;
  minigames: Minigames;
  tours: ToursGlue | null;
  ride: ReindeerRide | null;
  sledHill: SledHill | null;
  conga: CongaGlue;
  join: ReturnType<typeof mountJoin> | null;
}

/**
 * Where in the frame a hook runs. The loop in main.ts calls each phase at one fixed point; the comment says
 * what has already happened there. Hooks in one phase run in the order their features mounted, adjusted by
 * the `after` option of onFrame.
 */
export type FramePhase =
  /** before the riders and the avatar are posed (avatar pose inputs) */
  | "pose"
  /** after riders, sleds and props set their poses, before the avatar is updated */
  | "beforeAvatar"
  /** after weapons and the loot aim, before hunting and throwing */
  | "player"
  /** after snowballs, before the vehicles */
  | "beforeDrive"
  /** after vehicles, impacts and knocked props, before the camera reads the mouse */
  | "afterVehicles"
  /** after the sky and the world chunks are set for this frame */
  | "sky"
  /** after the NPCs were posed for this frame */
  | "afterNpcs"
  /** after the ski couriers, before the network update */
  | "beforeNet"
  /** after the remote players were posed */
  | "afterRemotes";

/** Steps of the fixed simulation tick that a hook can run in. */
export type TickPhase =
  /** after input is sampled and steered, right before sim step() */
  "beforeStep";

/** One object, updated in place every frame: hooks must not keep it or allocate from it. */
export interface FrameInfo {
  /** seconds since the last frame (capped) */
  dt: number;
  /** a trip is on (not the title screen) */
  playing: boolean;
  /** the sim does not advance: title, help or the big map open */
  paused: boolean;
  /** playing and not in the arrival cinematic */
  active: boolean;
  /** seconds since the page started, for animation */
  clock: number;
  /** a background-ticker frame while the tab is hidden: nothing is drawn */
  bg: boolean;
  state: SimState;
  /** the player's interpolated render position */
  pos: THREE.Vector3;
}

/** One object, updated in place every tick. */
export interface TickInfo {
  /** the fixed tick in seconds */
  dt: number;
  state: SimState;
  input: SimInput;
}

export interface FrameHookOptions {
  /** ids of features whose hook in the same phase must run first */
  after?: readonly string[];
}

/** Menus and the big map, owned by main.ts. */
export interface UiServices {
  /** a choice wheel, the big map, Help, the phone or a board covers the game */
  overlayOpen(): boolean;
  /** conversations, counters, machines: the choice wheel (src/ui/choiceWheel.ts) */
  readonly choice: ChoiceWheel;
  toggleMap(on: boolean): void;
}

/** The loaded world: map data, ground height, chunks and the drawn ground. */
export type GameWorld = Awaited<ReturnType<typeof loadWorld>>;

/** The shared services every feature gets, plus the hooks it can register. */
export interface AppContext {
  readonly app: HTMLElement;
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly gfx: Graphics;
  readonly world: GameWorld;
  readonly simWorld: SimWorld;
  readonly hud: Hud;
  readonly controls: Controls;
  readonly avatar: Avatar;
  readonly npcs: NpcSystem;
  readonly rig: CameraRig;
  readonly drive: DriveSystem;
  /** the command queue the sim drains every tick */
  readonly commands: Command[];
  readonly ui: UiServices;
  /** dev build or ?debug in the address: debug handles are published */
  readonly debugOn: boolean;
  // state, push and toast are plain functions: pass them on without binding.
  /** the current sim state (replaced when a trip starts or loads, so never keep the object) */
  state(): SimState;
  /** a trip is on (not the title screen) */
  playing(): boolean;
  /** playing and not in the arrival cinematic */
  active(): boolean;
  push(c: Command): void;
  toast(text: string, kind?: ToastKind): void;

  /** a published system; throws if it is not published yet (list it in `after`) */
  get<K extends keyof Handles>(name: K): Handles[K];
  /** a published system, or undefined: for things only read later, at run time */
  maybe<K extends keyof Handles>(name: K): Handles[K] | undefined;
  /** publish a system later than mount() returns (e.g. after a lazy import) */
  provide<K extends keyof Handles>(name: K, value: Handles[K]): void;

  onFrame(phase: FramePhase, fn: (f: FrameInfo) => void, opts?: FrameHookOptions): void;
  onTick(phase: TickPhase, fn: (t: TickInfo) => void, opts?: FrameHookOptions): void;
  /** a line that replaces the whole prompt line while it returns text (first feature to answer wins) */
  onPromptOverride(fn: (s: SimState) => string | null): void;
  /** the trail name on the HUD when the player is on no downhill piste */
  onPisteName(fn: (s: SimState) => PisteData | null): void;
  /** add a property to the window.__levi debug handle (only published when debugOn) */
  debug(name: string, value: unknown): void;
  /** set a window.__levi… global (only when debugOn) */
  debugGlobal(name: `__levi${string}`, value: unknown): void;
  onDispose(fn: () => void): void;
}

type HandleOf<K extends string> = K extends keyof Handles ? Handles[K] : void;

export interface FeatureSpec<K extends string> {
  /** ids (features or names main.ts publishes) that must be mounted / published first */
  after?: readonly string[];
  /** build the feature; a returned value is published under the feature's id */
  mount(ctx: AppContext): HandleOf<K>;
}

export interface Feature {
  readonly id: string;
  /** false when the feature's flag is off: it never mounts, and features that come after it do not wait */
  readonly enabled: boolean;
  readonly after: readonly string[];
  readonly mount: ((ctx: AppContext) => unknown) | null;
}

/**
 * Declare a feature. Pass `FLAG && { … }` for a flagged feature: with the flag a constant false the spec, and
 * everything only it imports, is left out of the production build.
 */
export function defineFeature<K extends string>(id: K, spec: FeatureSpec<K> | false): Feature {
  return spec ? { id, enabled: true, after: spec.after ?? [], mount: spec.mount } : { id, enabled: false, after: [], mount: null };
}
