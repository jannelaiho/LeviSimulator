import type * as THREE from "three";
import type { loadWorld } from "../world";
import type { PisteData } from "../types";
import type { Command, SimInput, SimState } from "../sim";
import type { Controls } from "../player/controls";
import type { Avatar } from "../player/avatar";
import type { NpcSystem } from "../npc";
import type { DriveSystem } from "../drive";
import type { BrawlGlue } from "../player/brawl";
import type { PoliceGlue } from "../player/police";
import type { CameraRig } from "../player/cameraRig";
import type { ScreenEffects } from "../player/effects";
import type { Hud } from "../ui/hud";
import type { ChoiceWheel } from "../ui/choiceWheel";
import type { BigMap } from "../maps/bigMap";
import type { MiniMap } from "../maps/miniMap";
import type { EventSystem } from "../events";
import type { QuestSystem } from "../quests";
import type { HelpScreen, TitleScreen } from "../ui/screens";
import type { Net } from "../net";
import type { WorldClock } from "../net/worldClock";
import type { InteriorSystem } from "../interiors";
import type { CrimeGlue } from "../player/crime";
import type { ActionKeys } from "../player/actions";
import type { PromptFade } from "../player/promptFade";
import type { Wheels } from "../player/wheels";
import type { Phone } from "../player/phone";
import type { SocialSystem } from "../social";
import type { SpawnNear } from "../social/spawnNear";
import type { installSocialExtras } from "../social/extras";
import type { Graphics } from "../render";
import type { Profiles } from "../profiles";
import type { TouchControls } from "../ui/touch";
import type { mountJoin } from "../events/join";
import type { FeatureHost } from "../features/host";

export type World = Awaited<ReturnType<typeof loadWorld>>;
export type Features = World["features"];

/** What changes while the game runs; the setup stages and the frame all read it through `Game.run`. */
export interface Run {
  state: SimState;
  playing: boolean;
  introPlaying: boolean;
  /** `performance.now()` at the start of the last frame, in ms. */
  last: number;
  /** Left-over simulation time, seconds. */
  acc: number;
  hotelStart: boolean;
  /** Debug fast-forward (`__levi.timeScale`). */
  timeScale: number;
  /** Time skipped by the fast-forward, ms. */
  virtMs: number;
  guideFirst: (() => string | null) | null;
}

/**
 * Everything `main` builds. The setup stages fill it in order, so a callback may read a member that a later
 * stage creates, as long as it only runs after setup; a stage reads only what earlier stages made.
 */
export interface Game {
  app: HTMLElement;
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  gfx: Graphics;
  world: World;
  f: Features;
  spawn: { x: number; z: number };
  simWorld: ReturnType<typeof import("../player/worldAdapter").makeSimWorld>;
  pisteById: Map<string, PisteData>;
  effects: ScreenEffects;
  hud: Hud;
  choice: ChoiceWheel;
  map: BigMap;
  help: HelpScreen;
  controls: Controls;
  avatar: Avatar;
  npcs: NpcSystem;
  rig: CameraRig;
  drive: DriveSystem;
  run: Run;
  commands: Command[];
  input: SimInput;
  host: FeatureHost;
  brawl: BrawlGlue;
  police: PoliceGlue;
  title: TitleScreen;
  net: Net;
  worldClock: WorldClock;
  profiles: Profiles;
  interiors: InteriorSystem;
  crime: CrimeGlue;
  minimap: MiniMap;
  spawnSel: SpawnNear;
  events: EventSystem;
  quests: QuestSystem;
  keys: ActionKeys;
  promptFade: PromptFade;
  wheels: Wheels;
  phone: Phone;
  social: SocialSystem;
  socialX: ReturnType<typeof installSocialExtras>;
  touch: TouchControls | null;
  join: ReturnType<typeof mountJoin>;
}

export const DEBUG = import.meta.env.DEV || location.search.includes("debug");
export const toast = (g: Game, text: string, kind: "info" | "good" | "bad" = "info"): void => g.hud.toast({ text, kind });
