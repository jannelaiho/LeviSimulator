import type { Command, SimState } from "../sim";
import type { NpcSystem } from "../npc";
import { npcBodies, npcCars, type NpcCar } from "../drive/npcBridge";
import { climbExtra, onVehicleTop } from "../sim/climb";
import { CK, type ClimbShape, feetOn } from "../sim/climbShape";
import type { World } from "../types";

export interface ClimbOpts {
  world: World;
  npcs: NpcSystem;
  getState: () => SimState;
  push: (c: Command) => void;
}

const SEEN_R = 22;
const VAN_TYPE = 6;
const VAN_BOX = [0.98, 2.5, 2.5] as const;
const VEHICLE_NEAR_M = 12;

const blankShape = (): ClimbShape => ({ id: 0, x: 0, z: 0, c: 1, s: 0, hw: 0, hd: 0, circle: false, base: 0, h: 0, ck: 0 });

export class ClimbGlue {
  private ids = new WeakMap<object, number>();
  private nextId = 1_000_000;
  private seenT = 0;
  private readonly asked = blankShape();
  private readonly traffic: NpcCar[] = [];
  private readonly cars: NpcCar[] = [];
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

  onTick: ((dt: number) => void) | null = null;

  private shapeOf(c: NpcCar, e: ClimbShape): boolean {
    const box = (c as NpcCar & { box?: [number, number, number] }).box;
    if (!box && c.type !== VAN_TYPE) return false;
    const [hw, front, rear] = box ?? VAN_BOX;
    let id = this.ids.get(c);
    if (id === undefined) this.ids.set(c, (id = this.nextId++));
    const off = (front - rear) / 2;
    e.id = id;
    e.x = c.x - Math.sin(c.yaw) * off;
    e.z = c.z - Math.cos(c.yaw) * off;
    e.c = Math.cos(c.yaw);
    e.s = Math.sin(c.yaw);
    e.hw = hw;
    e.hd = (front + rear) / 2;
    e.circle = false;
    e.base = Number.isFinite(c.y) ? c.y : this.o.world.heightAt(c.x, c.z);
    e.h = box ? 3.25 : 2.05;
    e.ck = box ? CK.bus : CK.van;
    e.slick = 0.1;
    e.cop = !box;
    return true;
  }

  /** Whether somebody's feet are on a vehicle, however far from the player and whatever the player is doing. */
  readonly onVehicle = (x: number, y: number, z: number): boolean => {
    if (onVehicleTop(this.o.getState(), this.o.world, x, y, z)) return true;
    for (const c of npcCars(this.o.npcs, this.traffic)) {
      if (!c.active || Math.abs(c.x - x) > VEHICLE_NEAR_M || Math.abs(c.z - z) > VEHICLE_NEAR_M) continue;
      if (this.shapeOf(c, this.asked) && feetOn(this.asked, x, y, z)) return true;
    }
    return false;
  };

  update(dt: number): void {
    const s = this.o.getState();
    const p = s.player;
    let n = 0;
    if ((p.mode === "walk" || p.mode === "ski") && !s.interior) {
      try {
        npcCars(this.o.npcs, this.cars);
      } catch {
        this.cars.length = 0;
      }
      for (const c of this.cars) {
        if (!c.active || Math.abs(c.x - p.x) > 30 || Math.abs(c.z - p.z) > 30) continue;
        const e = (climbExtra.list[n] ??= blankShape());
        if (this.shapeOf(c, e)) n++;
      }
    }
    climbExtra.n = n;
    this.onTick?.(dt);
    this.stats.extras = climbExtra.n;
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
