import type * as THREE from "three";
import type { SimState } from "../sim/types";
import { registerAction, PRIORITY } from "../player/actions";
import type { CameraRig } from "../player/cameraRig";

import { ArmDuel } from "./armDuel";
import type { BarGamesCore } from "./barGamesCore";
import type { BarCtx, BarShare } from "./bargamesTypes";
export type { BarCtx, BarGame, BarShare } from "./bargamesTypes";

export class BarGames {
  share: BarShare | null = null;
  readonly duel = new ArmDuel();
  private readonly ctx: BarCtx;
  private core: BarGamesCore | null = null;
  private load: Promise<void> | null = null;

  constructor(
    ctx: Omit<BarCtx, "duel">,
    private parent: HTMLElement,
  ) {
    this.ctx = { ...ctx, duel: this.duel };
    registerAction({
      id: "bar:darts",
      priority: PRIORITY.interior + 5,
      where: "indoors",
      label: (s) => this.dartsLabel(s),
      run: (s) => {
        const c = this.core;
        if (!c) return false;
        if (c.busy) return true;
        if (!c.darts.available(s) || c.arm.invited(s)) return false;
        c.darts.open(s);
      },
    });
    registerAction({
      id: "bar:arm",
      priority: PRIORITY.interior + 5,
      where: "indoors",
      label: (s) => this.armLabel(s),
      run: (s) => {
        const c = this.core;
        if (!c) return false;
        if (c.busy) return true;
        if (!c.arm.available(s)) return false;
        c.arm.open(s);
      },
    });
  }

  private dartsLabel(s: SimState): string | null {
    const c = this.core;
    return c ? (c.busy ? "" : c.darts.available(s) && !c.arm.invited(s) ? `🎯 Darts: ${c.darts.offer(s)}` : null) : null;
  }

  private armLabel(s: SimState): string | null {
    const c = this.core;
    return c ? (c.busy ? "" : c.arm.available(s) ? `💪 ${c.arm.offer(s)}` : null) : null;
  }

  /** "" while a game runs: nothing else may show then */
  prompt(s: SimState): string | null {
    const label = this.dartsLabel(s) ?? this.armLabel(s);
    return label ? `<b>E</b>: ${label}` : label;
  }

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

  aim(dx: number, dy: number): void {
    this.core?.darts.mouse(dx, dy);
  }

  frame(dt: number, s: SimState, camera: THREE.PerspectiveCamera, rig: CameraRig): void {
    this.core?.frame(dt, s, camera, rig);
  }

  abort(): void {
    this.duel.leaveRoom(performance.now() / 1000);
    this.core?.abort();
  }
}
