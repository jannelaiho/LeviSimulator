/**
 * (outgames) Outdoor minigames host: ice fishing at Pilkki-Pekka's hut (iceFishing.ts) and mölkky near the
 * village square (molkky.ts). Each game registers its own E actions; while one is active this takes over the
 * keyboard + mouse (capture-phase listeners, like interiors/bargames.ts), freezes walking (controls.enabled),
 * layers the game's pose on the player (chained onto avatar.emote) and draws the games' NPCs through
 * npcs.extras. main.ts only constructs it and calls update() once per frame.
 */
import { lookDelta } from "../ui/prefs"; // (settings)
import * as THREE from "three";
import type { Avatar } from "../player/avatar";
import type { SimState } from "../sim";
import type { MgCtx, Minigame } from "./common";
import { IceFishing } from "./iceFishing";
import { Molkky } from "./molkky";

export class Minigames {
  readonly ice: IceFishing;
  readonly molkky: Molkky;
  private list: Minigame[];
  private froze = false;
  private cam = new THREE.Vector3();

  constructor(private c: MgCtx & { avatar: Avatar }) {
    this.ice = new IceFishing(c);
    this.molkky = new Molkky(c);
    this.list = [this.ice, this.molkky];
    // player pose: the active game first, else whatever was there (emotes, src/player/wheels.ts)
    const prev = c.avatar.emote;
    c.avatar.emote = (t, mode, time) => {
      const g = this.current;
      if (g && mode === "walk") {
        const r = g.pose(t, time);
        if (r != null) return r;
      }
      return prev ? prev(t, mode, time) : null;
    };
    c.npcs.extras.push((x) => {
      this.cam.set(x.px, x.py, x.pz);
      for (const g of this.list) g.figures(x.batch, x.time, this.cam);
    });
    addEventListener("keydown", this.onKey, true);
    addEventListener("keyup", this.onKeyUp, true);
    addEventListener("mousedown", this.onMouse, true);
    addEventListener("mouseup", this.onMouse, true);
    document.addEventListener("mousemove", this.onMove);
  }

  get current(): Minigame | null {
    for (const g of this.list) if (g.active) return g;
    return null;
  }

  update(dt: number, s: SimState, camPos: THREE.Vector3): void {
    for (const g of this.list) g.update(dt, s, camPos);
    const busy = !!this.current;
    if (busy !== this.froze) {
      this.froze = busy;
      this.c.controls.enabled = !busy; // no walking off mid-game
      const pr = this.c.hudRoot.querySelector<HTMLElement>(".hud-prompt");
      if (pr) pr.style.visibility = busy ? "hidden" : ""; // the game panel says what to press
    }
  }

  private onKey = (e: KeyboardEvent): void => {
    const g = this.current;
    if (!g || /^F\d+$/.test(e.code)) return;
    e.stopImmediatePropagation();
    e.preventDefault();
    if (!e.repeat) g.key(e.code, true);
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    // let it through too, so Controls forgets held keys
    this.current?.key(e.code, false);
  };

  private onMouse = (e: MouseEvent): void => {
    const g = this.current;
    if (!g || (e.target as HTMLElement | null)?.tagName !== "CANVAS") return;
    e.stopImmediatePropagation();
    g.mouse(e.button, e.type === "mousedown");
  };

  private onMove = (e: MouseEvent): void => {
    const l = lookDelta(e.movementX || 0, e.movementY || 0); // (settings) invert / sensitivity
    this.current?.look?.(l.dx, l.dy);
  };
}
