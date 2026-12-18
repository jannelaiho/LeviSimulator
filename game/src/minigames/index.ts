import { lookDelta } from "../ui/prefs";
import * as THREE from "three";
import type { Avatar } from "../player/avatar";
import { emoteToBits, GAME_EMOTE } from "../player/emotes";
import type { Net } from "../net";
import type { SimState } from "../sim";
import type { MgCtx, Minigame } from "./common";
import type { IceFishing } from "../../../places/levi/content/minigames/iceFishing";
import type { Molkky } from "../../../places/levi/content/minigames/molkky";

export class Minigames {
  private byId = new Map<string, Minigame>();
  private list: Minigame[] = [];
  private froze = false;
  private cam = new THREE.Vector3();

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

  get ice(): IceFishing | null {
    return (this.byId.get("ice") as IceFishing | undefined) ?? null;
  }

  get molkky(): Molkky | null {
    return (this.byId.get("molkky") as Molkky | undefined) ?? null;
  }

  async load(): Promise<void> {
    const { specs } = await import("./games");
    for (const spec of specs) this.byId.set(spec.id, spec.create(this.c));
    this.list = [...this.byId.values()];
    void this.molkky?.spot;
    for (const l of this.reserve) l.removeFromParent();
    for (const fn of this.loaded.splice(0)) this.notify(fn);
  }

  private loaded: ((molkky: Molkky, ice: IceFishing) => void)[] = [];
  whenLoaded(fn: (molkky: Molkky, ice: IceFishing) => void): void {
    if (this.list.length) this.notify(fn);
    else this.loaded.push(fn);
  }

  private notify(fn: (molkky: Molkky, ice: IceFishing) => void): void {
    const { molkky, ice } = this;
    if (molkky && ice) fn(molkky, ice);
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
