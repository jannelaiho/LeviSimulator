import * as THREE from "three";
import type { Outfit } from "../npc/look";
import type { Ctx } from "../npc/common";
import type { Look, Pose } from "../npc/rig";
import type { Rng } from "../npc/rng";
import { type Actor, Actors } from "./actors";

const WALKS_FROM = 0.35;
const RUNS_FROM = 4;

export interface StandInOpts {
  key: string;
  outfit: Outfit;
  tweak?: (l: Look, r: Rng) => void;
  pose?: (pose: Pose, a: Actor, time: number, speed: number) => void;
  /** added to the anchor's turn: the figures face -z */
  turn?: number;
  /** stands on the snow instead of in it, so that the shoes show */
  onTop?: boolean;
}

type Crowd = { extras: ((c: Ctx) => void)[] };

/** Draws a real villager wherever a feature puts `at`, for as long as `at` is visible. */
export class StandIn {
  readonly at = new THREE.Group();
  /** how far above `at` a bank of snow lifts an `onTop` person */
  raised = 0;
  private readonly actors = new Actors();

  constructor(
    private readonly npcs: Crowd,
    private o: StandInOpts,
  ) {
    this.at.visible = false;
    npcs.extras.push(this.draw);
  }

  private readonly draw = (c: Ctx): void => {
    const { key, outfit, tweak, pose, turn = 0, onTop } = this.o;
    if (!this.at.visible) return this.actors.remove(key);
    const a = this.actors.get(key, outfit, "tourist", tweak);
    a.soft = true;
    a.pinned = true;
    a.own = pose;
    const { x, y, z } = this.at.position;
    const v = a.gsp ?? 0;
    const sink = onTop ? (c.batch.sinkAt?.(x, y, z) ?? 0) : 0;
    this.raised = Math.max(0, -sink);
    this.actors.set(a, x, y + Math.max(0, sink), z, this.at.rotation.y + turn, v > WALKS_FROM ? "walk" : "idle", Math.min(v, RUNS_FROM));
    this.actors.draw(c);
  };

  readonly act = (pose: StandInOpts["pose"]): void => {
    this.o = { ...this.o, pose };
  };

  /** Somebody else takes this place. */
  recast(key: string, tweak: StandInOpts["tweak"]): void {
    this.actors.remove(this.o.key);
    this.o = { ...this.o, key, tweak };
  }

  dispose(): void {
    const i = this.npcs.extras.indexOf(this.draw);
    if (i >= 0) this.npcs.extras.splice(i, 1);
  }
}
