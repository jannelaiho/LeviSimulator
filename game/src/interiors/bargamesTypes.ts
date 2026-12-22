import type * as THREE from "three";
import type { SimState } from "../sim/types";
import type { InteriorLayout } from "./layout";
import type { CameraRig } from "../player/cameraRig";
import type { Command } from "../sim/types";
import type { InteriorLife } from "./life";
import type { ArmDuel } from "./armDuel";

export interface BarCtx {
  push(cmd: Command): void;
  life: InteriorLife;
  scene: THREE.Scene;
  layout(s: SimState): InteriorLayout | null;
  share?(): BarShare | null;
  duel: ArmDuel;
}

export interface BarGame {
  readonly running: boolean;
  frame(dt: number, s: SimState, camera: THREE.PerspectiveCamera, rig: CameraRig): void;
  key(code: string): void;
  /** no code: every key, when the window loses the keyboard */
  release?(code?: string): void;
  click(): void;
  mouse(dx: number, dy: number): void;
  quit(s: SimState | null): void;
}

export interface BarShare {
  dart(u: number, v: number): void;
  clear(): void;
  result(game: number, a: number, b: number): void;
}
