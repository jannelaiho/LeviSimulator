/**
 * Outdoor minigames host: ice fishing at Pilkki-Pekka's hut (iceFishing.ts) and mölkky near the
 * village square (molkky.ts). Each game registers its own E actions; while one is active this takes over the
 * keyboard + mouse (capture-phase listeners, like interiors/bargames.ts), freezes walking (controls.enabled),
 * layers the game's pose on the player (chained onto avatar.emote) and draws the games' NPCs through
 * npcs.extras. The games themselves load in their own chunk (games.ts) so they stay out of the first download;
 * until load() has finished `ice` and `molkky` are null and nothing is running.
 */
import { lookDelta } from "../ui/prefs";
import * as THREE from "three";
import type { Avatar } from "../player/avatar";
import { emoteToBits, GAME_EMOTE } from "../player/emotes";
import type { Net } from "../net";
import type { SimState } from "../sim";
import type { MgCtx, Minigame } from "./common";
import type { IceFishing } from "./iceFishing";
import type { Molkky } from "./molkky";

export class Minigames {
  ice: IceFishing | null = null;
  molkky: Molkky | null = null;
  private list: Minigame[] = [];
  private froze = false;
  private cam = new THREE.Vector3();

  /** Stand-ins for the hut's and the court's lights until the games build theirs: a change in the scene's light count recompiles every lit material. */
  private reserve = [new THREE.PointLight(0, 0), new THREE.PointLight(0, 0)];

  constructor(private c: MgCtx & { avatar: Avatar; net?: Net }) {
    c.scene.add(...this.reserve);
    const prev = c.avatar.emote;
    c.avatar.emote = (t, mode, time) => {
      const g = this.current;
      if (g && mode === "walk") {
        const r = g.pose(t, time);
        if (r != null) return r;
      }
      return prev ? prev(t, mode, time) : null;
    };
    const net = c.net;
    if (net) {
      const prevBits = net.emoteBits;
      net.emoteBits = () => (this.current ? emoteToBits(GAME_EMOTE) : (prevBits?.() ?? 0));
    }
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

  /** Builds the games from their chunk; the hut's collision box and the games' E actions exist from then on. */
  async load(): Promise<void> {
    const { IceFishing, Molkky } = await import("./games");
    this.ice = new IceFishing(this.c);
    this.molkky = new Molkky(this.c);
    this.list = [this.ice, this.molkky];
    // the court is built on first use of its site; build it now so both real lights replace the stand-ins in one step
    void this.molkky.spot;
    for (const l of this.reserve) l.removeFromParent();
    for (const fn of this.loaded.splice(0)) fn(this.molkky, this.ice);
  }

  private loaded: ((molkky: Molkky, ice: IceFishing) => void)[] = [];
  /** Runs `fn` once the games are built, at once if they are. */
  whenLoaded(fn: (molkky: Molkky, ice: IceFishing) => void): void {
    if (this.molkky && this.ice) fn(this.molkky, this.ice);
    else this.loaded.push(fn);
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
      this.c.controls.enabled = !busy;
      const pr = this.c.hudRoot.querySelector<HTMLElement>(".hud-prompt");
      if (pr) pr.style.visibility = busy ? "hidden" : "";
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
    this.current?.key(e.code, false);
  };

  private onMouse = (e: MouseEvent): void => {
    const g = this.current;
    if (!g || (e.target as HTMLElement | null)?.tagName !== "CANVAS") return;
    e.stopImmediatePropagation();
    g.mouse(e.button, e.type === "mousedown");
  };

  private onMove = (e: MouseEvent): void => {
    const l = lookDelta(e.movementX || 0, e.movementY || 0);
    this.current?.look?.(l.dx, l.dy);
  };
}
