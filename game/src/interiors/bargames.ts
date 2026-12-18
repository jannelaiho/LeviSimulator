import type * as THREE from "three";
import type { Command, SimState } from "../sim/types";
import { registerAction, PRIORITY } from "../player/actions";
import type { CameraRig } from "../player/cameraRig";
import type { InteriorLayout } from "./layout";
import type { InteriorLife } from "./life";

import type { BarGamesCore } from "./barGamesCore";
import type { BarCtx, BarGame, BarShare } from "./bargamesTypes";
export type { BarCtx, BarGame, BarShare } from "./bargamesTypes";

export class BarGames {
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
