/**
 * (climb) Render-side glue for climbing (the rules live in src/sim/climb.ts):
 *  - feeds the sim the climbable things it does not own: the tour bus (a scripted NPC vehicle) and the NPC poliisi
 *    vans (sim/climb.ts climbExtra), so you can climb onto them and ride along;
 *  - an officer within sight while you stand on a car / roof: a little heat (command "climbSeen", once per top);
 *  - debug / test handle window.__climb.
 * Controls are the existing ones (Space = the touch jump button, W / S): nothing to register.
 */
import type { Command, SimState } from "../sim";
import type { NpcSystem } from "../npc";
import { npcBodies, npcCars, type NpcCar } from "../drive/npcBridge";
import { climbExtra } from "../sim/climb";
import { CK, type ClimbShape } from "../sim/climbShape";
import type { World } from "../types";

export interface ClimbOpts {
  world: World;
  npcs: NpcSystem;
  getState: () => SimState;
  push: (c: Command) => void;
}

const SEEN_R = 22;

export class ClimbGlue {
  private ids = new WeakMap<object, number>();
  private nextId = 1_000_000;
  private seenT = 0;
  readonly stats = { seen: 0, extras: 0 };

  constructor(private o: ClimbOpts) {
    (globalThis as { __climb?: unknown }).__climb = {
      glue: this,
      extra: climbExtra,
      shapes: (x: number, z: number, r = 3) => {
        const out: ClimbShape[] = [];
        const n = o.world.climbShapes?.(x, z, r, out) ?? 0;
        return out.slice(0, n).map((q) => ({ ...q }));
      },
    };
  }

  /** test hook: runs once per fixed sim step, before it, after the extras are filled (e2e scripts move a vehicle / add a bus tick-exactly) */
  onTick: ((dt: number) => void) | null = null;
  update(dt: number): void {
    const s = this.o.getState();
    const p = s.player;
    // extras near the player (cheap: a handful of NPC vehicles nearby)
    let n = 0;
    if ((p.mode === "walk" || p.mode === "ski") && !s.interior) {
      let cars: NpcCar[] = [];
      try {
        cars = npcCars(this.o.npcs);
      } catch {
        cars = [];
      }
      for (const c of cars) {
        if (!c.active || Math.abs(c.x - p.x) > 30 || Math.abs(c.z - p.z) > 30) continue;
        const box = (c as NpcCar & { box?: [number, number, number] }).box;
        let hw: number, front: number, rear: number, h: number, ck: number;
        if (box) {
          [hw, front, rear] = box;
          h = 3.25;
          ck = CK.bus;
        } else if (c.type === 6) {
          hw = 0.98;
          front = rear = 2.5;
          h = 2.05;
          ck = CK.van;
        } else continue;
        let id = this.ids.get(c);
        if (id === undefined) this.ids.set(c, (id = this.nextId++));
        const fx = -Math.sin(c.yaw),
          fz = -Math.cos(c.yaw);
        const off = (front - rear) / 2;
        const e = (climbExtra.list[n] ??= { id: 0, x: 0, z: 0, c: 1, s: 0, hw: 0, hd: 0, circle: false, base: 0, h: 0, ck: 0 });
        n++;
        e.id = id;
        e.x = c.x + fx * off;
        e.z = c.z + fz * off;
        e.c = Math.cos(c.yaw);
        e.s = Math.sin(c.yaw);
        e.hw = hw;
        e.hd = (front + rear) / 2;
        e.circle = false;
        e.base = Number.isFinite(c.y) ? c.y : this.o.world.heightAt(c.x, c.z);
        e.h = h;
        e.ck = ck;
        e.slick = 0.1;
        e.cop = c.type === 6;
      }
    }
    climbExtra.n = n;
    this.onTick?.(dt);
    this.stats.extras = climbExtra.n;
    // up on a car / roof where an officer can see you: a little heat (the sim applies it once per top)
    this.seenT -= dt;
    const pr = p.perch;
    if (pr && !pr.seen && pr.air === undefined && (pr.car || pr.roof || pr.cop) && this.seenT <= 0) {
      this.seenT = 0.5;
      const pol = this.o.npcs.police as { isOfficer?: (b: unknown) => boolean };
      for (const b of npcBodies(this.o.npcs)) {
        if (Math.abs(b.x - p.x) > SEEN_R || Math.abs(b.z - p.z) > SEEN_R) continue;
        if (!pol.isOfficer?.(b)) continue;
        this.o.push({ type: "climbSeen" });
        this.stats.seen++;
        break;
      }
    }
  }
}
