import type * as THREE from "three";

export type Animator = (c: AnimCtx) => void;

export interface BuiltInterior {
  root: THREE.Group;
  /** The solid mesh of the room, and where in its index the furniture starts after the floors and walls. */
  solid: THREE.BufferGeometry | null;
  thingsFrom: number;
  /** What shows where the room has no wall. A yard's is the sky itself, which goes on changing. */
  background: THREE.Color;
  anims: Animator[];
  doors: SwingDoor[];
  lights: { light: THREE.PointLight; base: number; fx?: string; color: THREE.Color; phase: number }[];
  dispose(): void;
}

export interface SwingDoor {
  x: number;
  z: number;
  axis: "x" | "z";
  pivot: THREE.Object3D;
  full: number;
  open: number;
  /** seconds someone has been standing in the doorway */
  held: number;
  nagT: number;
}

export interface AnimCtx {
  t: number;
  dt: number;
  /** Where the player stands in the room. */
  x: number;
  z: number;
  /** `t` for lights that move or blink: runs slower with calmer motion. */
  lampT: number;
  beat: number;
  /** The bar of the song; `bar` is the light show's and leaves it with calmer motion. */
  songBar: number;
  bar: number;
  /** The band has its evening: the lights and the screen of the stage are on. */
  gig: boolean;
}
