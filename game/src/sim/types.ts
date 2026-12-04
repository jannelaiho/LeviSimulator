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
  /** Pushes pos out of buildings (mutates x/z). True if it collided. */
  collide(pos: Vec3, radius: number): boolean;
  liftPath(liftId: string): LiftPath | null;
}

export interface LiftPath {
  type: LiftType;
  name: string;
  points: Vec3[];
  /** cumulative distance at each point */
  cum: number[];
  total: number;
}

export type PlayerMode = "walk" | "ski" | "lift" | "inside" | "crashed";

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
  walkPhase: number;
  airTime: number;
  pisteId: string | null;
  onRoad: boolean;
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
}

export type ToastKind = "info" | "good" | "bad" | "drunk";
export interface Toast {
  text: string;
  kind: ToastKind;
}

export interface SimState {
  version: 1;
  /** Game minutes since Day 1 00:00 */
  time: number;
  /** Day number last seen, to detect midnight / sleep rollovers */
  lastDay: number;
  rng: number;
  player: PlayerState;
  stats: Stats;
  /** Blackout sequence: t counts up in real seconds; null when not blacking out */
  blackout: { t: number; applied: boolean } | null;
  /** Toasts produced this step, drained by the UI (not saved) */
  events: Toast[];
  /** Last line shown in a venue menu */
  venueLine: string;
  cooldown: { patrol: number; cold: number; stumbleMsg: number; tired: number };
  record: { topSpeed: number; distanceSkied: number; drinks: number; crashes: number };
}

/** Continuous input sampled each tick. */
export interface SimInput {
  forward: number; // -1..1 (W/S)
  right: number; // -1..1 (D/A)
  run: boolean;
  jump: boolean;
  /** Camera yaw, so walking is camera-relative */
  camYaw: number;
}

export type ItemId =
  | "beer"
  | "lonkero"
  | "jager"
  | "kossu"
  | "glogi"
  | "stew"
  | "water"
  | "coffee"
  | "liftpass"
  | "rental";

export type ActionId = "dance" | "karaoke" | "sleep" | "sauna";

export type Command =
  | { type: "buy"; item: ItemId }
  | { type: "enter"; venueId: string }
  | { type: "leave" }
  | { type: "toggleSkis" }
  | { type: "rideLift"; liftId: string }
  | { type: "fastForward"; on: boolean }
  | { type: "act"; action: ActionId }
  | { type: "teleport"; x: number; z: number };
