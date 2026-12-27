import type * as THREE from "three";
import type { loadWorld } from "../world";
import type { PisteData } from "../types";
import type { Command, SimInput, SimState } from "../sim";
import type { Controls } from "../player/controls";
import type { Avatar } from "../player/avatar";
import type { NpcSystem } from "../npc";
import type { DriveSystem } from "../drive";
import type { PoliceGlue } from "../player/police";
import type { CameraRig } from "../player/cameraRig";
import type { ScreenEffects } from "../player/effects";
import type { Hud } from "../ui/hud";
import type { ChoiceWheel } from "../ui/choiceWheel";
import type { BigMap } from "../maps/bigMap";
import type { Cover } from "./cover";
import type { HelpScreen, LoadingScreen, TitleScreen } from "../ui/screens";
import type { Net } from "../net";
import type { WorldClock } from "../net/worldClock";
import type { ActionKeys } from "../player/actions";
import type { PromptFade } from "../player/promptFade";
import type { Graphics } from "../render";
import type { Profiles } from "../profiles";
import type { TouchControls } from "../ui/touch";
import type { FeatureHost } from "../features/host";
import type { LateFeatures } from "../features/loadLate";

export type World = Awaited<ReturnType<typeof loadWorld>>;
export type Features = World["features"];

export interface Run {
  state: SimState;
  playing: boolean;
  introPlaying: boolean;
  last: number;
  acc: number;
  resumed: boolean;
  hotelStart: boolean;
  /** The page reloaded in the middle of this trip (a new art style): nothing may move the player. */
  keepPlace: boolean;
  /** The save of the trip last left for the title on this page. */
  left: string | null;
  /** The character whose trip this page was opened again for, after its arrival film. */
  filmSeen: string | null;
  timeScale: number;
  virtMs: number;
  guideFirst: (() => string | null) | null;
}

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
  loading: LoadingScreen;
  cover: Cover;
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
  late: LateFeatures;
  police: PoliceGlue;
  title: TitleScreen;
  net: Net;
  worldClock: WorldClock;
  profiles: Profiles;
  keys: ActionKeys;
  promptFade: PromptFade;
  touch: TouchControls | null;
}

export const DEBUG = import.meta.env.DEV || location.search.includes("debug");
