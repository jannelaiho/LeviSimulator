import type * as THREE from "three";
import type { PisteData } from "../types";
import type { loadWorld } from "../world";
import type { MenuEntry } from "../sim/items";
import type { Command, SimInput, SimState, SimWorld, ToastKind } from "../sim";
import type { Hud } from "../ui/hud";
import type { ChoiceWheel } from "../ui/choiceWheel";
import type { BigMap } from "../maps/bigMap";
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
import type { SocialSystem } from "../social";
import type { Phone } from "../player/phone";
import type { FootKnock } from "../props/footKnock";
import type { TitleScreen } from "../ui/screens";
import type { Guide } from "../guide";
import type { Daily } from "../daily";

export interface Handles {
  title: TitleScreen;
  brawl: BrawlGlue;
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
  social: SocialSystem;
  phone: Phone;
  footKnock: FootKnock;
  guide: Guide;
  daily: Daily;
}

export type FramePhase =
  "pose" | "beforeAvatar" | "player" | "beforeDrive" | "afterVehicles" | "camera" | "sky" | "afterNpcs" | "beforeNet" | "afterRemotes" | "late";

export type TickPhase = "steer" | "beforeStep" | "preStep" | "stepped" | "afterStep";

export interface FrameInfo {
  dt: number;
  playing: boolean;
  paused: boolean;
  active: boolean;
  clock: number;
  bg: boolean;
  state: SimState;
  pos: THREE.Vector3;
}

export interface TickInfo {
  dt: number;
  state: SimState;
  input: SimInput;
}

export interface FrameHookOptions {
  after?: readonly string[];
}

export interface UiServices {
  overlayOpen(): boolean;
  readonly choice: ChoiceWheel;
  readonly map: BigMap;
  toggleMap(on: boolean): void;
  /** Runs `go`, which moves the player far away, behind a loading screen that stays until the new place is drawn. */
  jump(message: string, go: () => void): void;
  openCounter(title: string, idle: string, line: string | undefined, rows: () => MenuEntry[], keep?: () => boolean): void;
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
  state(): SimState;
  playing(): boolean;
  active(): boolean;
  push(c: Command): void;
  toast(text: string, kind?: ToastKind, life?: number): void;

  get<K extends keyof Handles>(name: K): Handles[K];
  maybe<K extends keyof Handles>(name: K): Handles[K] | undefined;
  provide<K extends keyof Handles>(name: K, value: Handles[K]): void;

  onFrame(phase: FramePhase, fn: (f: FrameInfo) => void, opts?: FrameHookOptions): void;
  onTick(phase: TickPhase, fn: (t: TickInfo) => void, opts?: FrameHookOptions): void;
  /** Takes the whole bottom line and hides what E does (danger, cutscenes, minigames); a passing message is an `onPromptNote`. */
  onPromptOverride(fn: (s: SimState) => string | null): void;
  onPromptNote(fn: (s: SimState) => string | null): void;
  onPisteName(fn: (s: SimState) => PisteData | null): void;
  onWorldLive(fn: () => boolean): void;
  debug(name: string, value: unknown): void;
  debugGlobal(name: `__levi${string}`, value: unknown): void;
  onDispose(fn: () => void): void;
}

type HandleOf<K extends string> = K extends keyof Handles ? Handles[K] : void;

export interface FeatureSpec<K extends string> {
  after?: readonly string[];
  mount(ctx: AppContext): HandleOf<K>;
}

export interface Feature {
  readonly id: string;
  readonly enabled: boolean;
  readonly after: readonly string[];
  readonly mount: ((ctx: AppContext) => unknown) | null;
  /** Set by the registry: decides the start order among features that wait for nothing more. */
  readonly file?: string;
}

export function defineFeature<K extends string>(id: K, spec: FeatureSpec<K> | false): Feature {
  return spec ? { id, enabled: true, after: spec.after ?? [], mount: spec.mount } : { id, enabled: false, after: [], mount: null };
}
