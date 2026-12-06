/** (outgames) Shared bits of the outdoor minigames (src/minigames): context, overlay panel, small helpers. */
import type * as THREE from "three";
import type { Command, SimState } from "../sim";
import type { NpcSystem } from "../npc";
import type { CameraRig } from "../player/cameraRig";
import type { Controls } from "../player/controls";
import type { CharacterBatch, Pose } from "../npc/rig";
import type { PitchWorld } from "./molkkyGround";

export interface MgCtx {
  scene: THREE.Scene;
  /** the world with the loader's placement handles (the mölkky pitch keeps clear of doors and props) */
  world: PitchWorld;
  npcs: NpcSystem;
  rig: CameraRig;
  controls: Controls;
  commands: Command[];
  getState: () => SimState;
  hudRoot: HTMLElement;
  toast: (text: string, kind?: "info" | "good" | "bad" | "drunk") => void;
}

/** One minigame (render + input side). */
export interface Minigame {
  /** takes over the keyboard while true */
  readonly active: boolean;
  /** key down/up while active (already filtered to non-repeat downs + all ups). */
  key(code: string, down: boolean): void;
  mouse(button: number, down: boolean): void;
  /** pointer movement while active (optional: aiming) */
  look?(dx: number, dy: number): void;
  /** player pose overlay while active (return smoothing rate) */
  pose(t: Pose, time: number): number | null;
  update(dt: number, s: SimState, camPos: THREE.Vector3): void;
  /** NPC figures for the shared CharacterBatch (only called when near) */
  figures(b: CharacterBatch, time: number, camPos: THREE.Vector3): void;
  /** world position for distance culling / minimap */
  readonly spot: { x: number; z: number } | null;
  quit(): void;
}

import { stripEmoji } from "../ui/theme";

const CSS = `
.mg{position:absolute;left:16px;top:112px;padding:9px 14px 10px;display:none;z-index:6;pointer-events:none;text-align:center;min-width:320px;font:400 13px/1.35 var(--f-body)}
.mg.show{display:block}
.mg h3{margin:0 0 5px;padding-top:2px;font:700 20px/1 var(--f-display);letter-spacing:.03em;text-transform:uppercase;color:var(--sign)}
.mg canvas{display:block;margin:2px auto 4px}
.mg .msg{font-size:13px;min-height:18px;color:var(--paper)}
.mg .help{font:600 12px/1.2 var(--f-display);letter-spacing:.08em;text-transform:uppercase;color:var(--muted);margin-top:4px}
.mg table{margin:2px auto 4px;font-size:13px;border-collapse:collapse}
.mg td{padding:2px 7px;text-align:left;border-bottom:1px solid var(--rule)}
.mg tr.turn td{color:var(--sign);font-weight:700}
.mg tr.out td{color:var(--muted);text-decoration:line-through}
`;

export function mgPanel(
  parent: HTMLElement,
  title: string,
  w: number,
  h: number,
): { el: HTMLDivElement; cv: HTMLCanvasElement; g: CanvasRenderingContext2D; msg: HTMLElement; help: HTMLElement; extra: HTMLElement; title: HTMLElement } {
  if (!document.getElementById("mg-css")) {
    const st = document.createElement("style");
    st.id = "mg-css";
    st.textContent = CSS;
    document.head.append(st);
  }
  const el = document.createElement("div");
  el.className = "panel mg";
  el.innerHTML = `<h3></h3><div class="extra"></div><canvas width="${w}" height="${h}"></canvas><div class="msg"></div><div class="help"></div>`;
  el.querySelector("h3")!.textContent = stripEmoji(title);
  parent.append(el);
  const cv = el.querySelector("canvas")!;
  return {
    el,
    cv,
    g: cv.getContext("2d")!,
    msg: el.querySelector(".msg")!,
    help: el.querySelector(".help")!,
    extra: el.querySelector(".extra")!,
    title: el.querySelector("h3")!,
  };
}

export const TAU = Math.PI * 2;
export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const rnd = (a: number, b: number) => a + Math.random() * (b - a);
export function pickR<T>(a: readonly T[]): T {
  return a[Math.floor(Math.random() * a.length)];
}
export function gauss(): number {
  return (Math.random() + Math.random() + Math.random() - 1.5) / 0.5;
}
