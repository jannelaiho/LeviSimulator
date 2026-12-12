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
import type { ThrowGlue } from "../player/throwables";
import type { EventSystem } from "../events";
import type { QuestSystem } from "../quests";
import type { ActionKeys } from "../player/actions";
import type { Wheels } from "../player/wheels";
import type { ShotSkiGlue } from "../player/shotski";
import type { SkiHire } from "../player/skiHire";
import type { Phone } from "../player/phone";
import type { Notifier } from "../ui/notif";
import type { FootKnock } from "../props/footKnock";
import type { SnowballGlue } from "../snowball";
import type { Minigames } from "../minigames";
import type { ToursGlue } from "../tours";
import type { ReindeerRide } from "../player/reindeerRide";
import type { SledHill } from "../sledhill";
import type { CongaGlue } from "../player/conga";
import type { mountJoin } from "../events/join";
import type { TitleScreen } from "../ui/screens";
import type { Guide } from "../guide";
import type { Daily } from "../daily";

export interface Handles {
  title: TitleScreen;
  brawl: BrawlGlue;
  /** published once attached to the avatar, the wire and the emote hooks */
  police: PoliceGlue;
  net: Net;
  worldClock: WorldClock;
  profiles: Profiles;
  interiors: InteriorSystem;
  crime: CrimeGlue;
  throws: ThrowGlue;
  events: EventSystem;
  quests: QuestSystem;
  keys: ActionKeys;
  wheels: Wheels;
  shotski: ShotSkiGlue;
  skiHire: SkiHire;
  phone: Phone;
  notifier: Notifier;
  footKnock: FootKnock;
  snowball: SnowballGlue;
  minigames: Minigames;
  tours: ToursGlue | null;
  ride: ReindeerRide | null;
  sledHill: SledHill | null;
  conga: CongaGlue;
  join: ReturnType<typeof mountJoin> | null;
  guide: Guide;
  /** published once the daily module has loaded */
  daily: Daily;
}

/**
 * Where in the frame a hook runs. The loop in main.ts calls each phase at one fixed point.
 * Hooks in one phase run in feature mount order, adjusted by the `after` option of onFrame.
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

export type TickPhase = "beforeStep" | "afterStep";

/** One object, updated in place every frame: hooks must not keep it or allocate from it. */
export interface FrameInfo {
  /** seconds since the last frame (capped) */
  dt: number;
  playing: boolean;
  paused: boolean;
  active: boolean;
  /** seconds since the page started, for animation */
  clock: number;
  bg: boolean;
  state: SimState;
  pos: THREE.Vector3;
}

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

export interface UiServices {
  overlayOpen(): boolean;
  readonly choice: ChoiceWheel;
  toggleMap(on: boolean): void;
}

export type GameWorld = Awaited<ReturnType<typeof loadWorld>>;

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
  readonly commands: Command[];
  readonly ui: UiServices;
  readonly debugOn: boolean;
  /** the current sim state (replaced when a trip starts or loads, so never keep the object) */
  state(): SimState;
  playing(): boolean;
  active(): boolean;
  push(c: Command): void;
  toast(text: string, kind?: ToastKind): void;

  get<K extends keyof Handles>(name: K): Handles[K];
  maybe<K extends keyof Handles>(name: K): Handles[K] | undefined;
  provide<K extends keyof Handles>(name: K, value: Handles[K]): void;

  onFrame(phase: FramePhase, fn: (f: FrameInfo) => void, opts?: FrameHookOptions): void;
  onTick(phase: TickPhase, fn: (t: TickInfo) => void, opts?: FrameHookOptions): void;
  onPromptOverride(fn: (s: SimState) => string | null): void;
  onPisteName(fn: (s: SimState) => PisteData | null): void;
  /** While `fn` returns true and no trip is being played, the people around the camera go on living (NPCs move). */
  onWorldLive(fn: () => boolean): void;
  debug(name: string, value: unknown): void;
  debugGlobal(name: `__levi${string}`, value: unknown): void;
  onDispose(fn: () => void): void;
}

type HandleOf<K extends string> = K extends keyof Handles ? Handles[K] : void;

export interface FeatureSpec<K extends string> {
  /** ids (features or names main.ts publishes) that must be mounted / published first */
  after?: readonly string[];
  mount(ctx: AppContext): HandleOf<K>;
}

export interface Feature {
  readonly id: string;
  /** false when the feature's flag is off: it never mounts, and features that come after it do not wait */
  readonly enabled: boolean;
  readonly after: readonly string[];
  readonly mount: ((ctx: AppContext) => unknown) | null;
}

export function defineFeature<K extends string>(id: K, spec: FeatureSpec<K> | false): Feature {
  return spec ? { id, enabled: true, after: spec.after ?? [], mount: spec.mount } : { id, enabled: false, after: [], mount: null };
}
