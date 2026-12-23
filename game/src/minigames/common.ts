import type * as THREE from "three";
import type { Command, SimState } from "../sim";
import type { NpcSystem } from "../npc";
import type { CameraRig } from "../player/cameraRig";
import type { Controls } from "../player/controls";
import type { CharacterBatch, Pose } from "../npc/rig";
import type { PitchWorld } from "./molkkyGround";

export interface MgCtx {
  scene: THREE.Scene;
  world: PitchWorld;
  npcs: NpcSystem;
  rig: CameraRig;
  controls: Controls;
  commands: Command[];
  getState: () => SimState;
  hudRoot: HTMLElement;
  toast: (text: string, kind?: "info" | "good" | "bad" | "drunk") => void;
}

export interface Minigame {
  readonly active: boolean;
  key(code: string, down: boolean): void;
  mouse(button: number, down: boolean): void;
  look?(dx: number, dy: number): void;
  pose(t: Pose, time: number, look: { scale: number; bulk: number }): number | null;
  /** what friends see, as an emote id, and the TOOL in the player's own hand */
  readonly emote: number;
  readonly tool: number;
  update(dt: number, s: SimState, camPos: THREE.Vector3): void;
  figures(b: CharacterBatch, time: number, camPos: THREE.Vector3): void;
  readonly spot: { x: number; z: number } | null;
  quit(): void;
}

import { stripEmoji } from "../ui/theme";
import { PHONE } from "../ui/device";
import { clamp, pick as pickR } from "../math.ts";

/** Text on a panel canvas: a phone draws the panel at .66, so 17 px there is 11 px on the glass. */
export const CANVAS_TEXT_PX = PHONE ? 17 : 11;

const CSS = `
.mg{position:absolute;left:16px;top:112px;padding:9px 14px 10px;display:none;z-index:6;pointer-events:none;text-align:center;min-width:320px;font:400 13px/1.35 var(--f-body)}
.mg.show{display:block}
html:not(.touch) .mg{top:16px}
html:not(.touch) .ui:has(.mg.show) .hud-tl{visibility:hidden}
.mg h3{margin:0 0 5px;padding-top:2px;font:600 20px/1 var(--f-display);color:var(--sign)}
html.phone.touch .mg .extra{display:grid;grid-template-columns:1fr 1fr;gap:0 8px}
html.phone.touch .mg .extra>div{min-height:67px;margin:4px 0}
.mg canvas{display:block;margin:2px auto 4px}
.mg .msg{font-size:13px;min-height:18px;color:var(--paper)}
.mg .help{font:600 12px/1.2 var(--f-display);color:var(--muted);margin-top:4px}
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
): {
  el: HTMLDivElement;
  cv: HTMLCanvasElement;
  g: CanvasRenderingContext2D;
  msg: HTMLElement;
  help: HTMLElement;
  extra: HTMLElement;
  title: HTMLElement;
  readonly ink: string;
} {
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
  let ink = "";
  return {
    el,
    cv,
    g: cv.getContext("2d")!,
    msg: el.querySelector(".msg")!,
    help: el.querySelector(".help")!,
    extra: el.querySelector(".extra")!,
    title: el.querySelector("h3")!,
    // read at the first draw: the art style's sheet may load after the panel is built
    get ink() {
      return (ink ||= getComputedStyle(el).color);
    },
  };
}

export const TAU = Math.PI * 2;
export { clamp };
export const rnd = (a: number, b: number) => a + Math.random() * (b - a);
export { pickR };
export function gauss(): number {
  return (Math.random() + Math.random() + Math.random() - 1.5) / 0.5;
}
