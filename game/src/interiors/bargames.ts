/**
 * Bar minigames shell: darts at the oche (darts.ts) and arm wrestling at the games-room table (armwrestle.ts),
 * both in the bar's games room (layout.ts gamesRoom). The behaviour lives in barGamesCore.ts, a lazy chunk; this
 * shell holds the E actions and loads it. The text below describes the whole.
 *
 * E (registerAction, above the plain interior actions) opens a small bet picker, then the game takes over
 * input like karaoke does: a capture-phase key / mouse listener swallows everything while it runs, so WASD,
 * Q, Esc (pause), punches etc. never reach the rest of the game. The client only renders and judges; the
 * result goes to the sim as one { type: "bargame" } command (src/sim/bargames.ts) that moves the money,
 * fun and energy. InteriorSystem calls frame() after it has placed the indoor camera.
 */
import type * as THREE from "three";
import type { Command, SimState } from "../sim/types";
import { registerAction, PRIORITY } from "../player/actions";
import type { CameraRig } from "../player/cameraRig";
import type { InteriorLayout } from "./layout";
import type { InteriorLife } from "./life";

export interface BarCtx {
  push(cmd: Command): void;
  life: InteriorLife;
  scene: THREE.Scene;
  layout(s: SimState): InteriorLayout | null;
  /** tells other players in the room what happens here; null while nobody is listening */
  share?(): BarShare | null;
}

/** What the games report for the other players in the room (the net side is in barShare.feature.ts). */
export interface BarShare {
  /** a dart landed at (u, v) metres from the bull */
  dart(u: number, v: number): void;
  /** the darts came off the board */
  clear(): void;
  /** a game ended: see barWire.ts for a and b */
  result(game: number, a: number, b: number): void;
}

export interface BarGame {
  readonly running: boolean;
  frame(dt: number, s: SimState, camera: THREE.PerspectiveCamera, rig: CameraRig): void;
  key(code: string): void;
  click(): void;
  mouse(dx: number, dy: number): void;
  quit(s: SimState | null): void;
}

import type { BarGamesCore } from "./barGamesCore";

/**
 * Eager shell: holds the E actions (registered at start so they keep their place in the tie order) and loads the
 * games into their own chunk. Until it arrives nothing is offered and nothing is busy.
 */
export class BarGames {
  /** set by the sharing feature */
  share: BarShare | null = null;
  private core: BarGamesCore | null = null;
  private load: Promise<void> | null = null;

  constructor(
    private ctx: BarCtx,
    private parent: HTMLElement,
  ) {
    registerAction({
      id: "bar:darts",
      priority: PRIORITY.interior + 5,
      where: "indoors",
      label: (s) => {
        const c = this.core;
        return c ? (c.busy ? "" : c.darts.available(s) ? `🎯 Darts: ${c.darts.offer(s)}` : null) : null;
      },
      run: (s) => {
        const c = this.core;
        if (!c) return false;
        if (c.busy) return true;
        if (!c.darts.available(s)) return false;
        c.darts.open(s);
      },
    });
    registerAction({
      id: "bar:arm",
      priority: PRIORITY.interior + 5,
      where: "indoors",
      label: (s) => {
        const c = this.core;
        return c ? (c.busy ? "" : c.arm.available(s) ? `💪 Arm wrestle ${c.arm.offer(s)}` : null) : null;
      },
      run: (s) => {
        const c = this.core;
        if (!c) return false;
        if (c.busy) return true;
        if (!c.arm.available(s)) return false;
        c.arm.open(s);
      },
    });
  }

  /** Starts fetching the games, or returns the fetch already under way. A failed fetch is tried again. */
  loadGames(): Promise<void> {
    this.load ??= import("./barGamesCore").then(
      (m) => {
        this.core = new m.BarGamesCore(this.ctx, this.parent);
      },
      (err) => {
        this.load = null;
        throw err;
      },
    );
    return this.load;
  }

  get busy(): boolean {
    return !!this.core?.busy;
  }

  get picking(): boolean {
    return !!this.core?.ui.isPicking;
  }

  get dartsRunning(): boolean {
    return !!this.core?.darts.running;
  }

  frame(dt: number, s: SimState, camera: THREE.PerspectiveCamera, rig: CameraRig): void {
    this.core?.frame(dt, s, camera, rig);
  }

  abort(): void {
    this.core?.abort();
  }
}
