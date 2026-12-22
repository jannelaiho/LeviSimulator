import { audio } from "../audio";
import { Repeat } from "../audio/repeat";
import type { AppContext } from "../features/context";
import { Plumes } from "../world/plumes";
import { pushFanSpray } from "../world/props";
import type { HeapSlot } from "../world/snowHeaps";
import { type CannonPose, heapGrown, type HeapRecord } from "./rules";
import { HeapMesh } from "./view";

const GROW_STEP = 0.01;
const NOZZLE_Y = 2;
const SEEN_M = 500;
const HUM_OPTS = { gain: 0.8, ref: 7, pitch: 1 };

export function plume(ctx: AppContext, cannons: readonly CannonPose[], coughing = false): Plumes {
  const sprays: number[] = [];
  for (const c of cannons) pushFanSpray(sprays, c.x, ctx.world.ground.hf.heightAt(c.x, c.z), c.z, c.yaw);
  const p = new Plumes([], sprays, coughing);
  p.setLight(ctx.world.sky, 1, 1);
  ctx.scene.add(p.group);
  return p;
}

export function humAt(ctx: AppContext, c: CannonPose, pitch: number): void {
  HUM_OPTS.pitch = pitch;
  audio.playOutdoors("cannonHum", c.x, ctx.world.heightAt(c.x, c.z) + NOZZLE_Y, c.z, HUM_OPTS);
}

export class StandingHeap {
  private readonly slot: HeapSlot;
  private readonly mesh: HeapMesh;
  private spray: Plumes | null;
  private readonly hum = new Repeat(1.9, 2.1);

  constructor(
    private readonly ctx: AppContext,
    readonly record: HeapRecord,
  ) {
    const { heaps, ground } = ctx.world;
    const slot = heaps.add(record.place, heapGrown(record, Date.now()));
    this.slot = slot;
    this.mesh = new HeapMesh(
      record.place,
      (x, z) => ground.hf.heightAt(x, z),
      (x, z) => slot.bump(x, z),
    );
    ctx.scene.add(this.mesh.mesh);
    this.spray = slot.grown < 1 ? plume(ctx, [record.cannon]) : null;
  }

  /** Its record got other times, so it may even be smaller than it was. */
  regrow(): void {
    this.slot.grown = heapGrown(this.record, Date.now());
    this.mesh.shape();
    if (this.slot.grown < 1) this.spray ??= plume(this.ctx, [this.record.cannon]);
  }

  update(dt: number, viewH: number, x: number, z: number): void {
    const { slot, record, spray } = this;
    const grown = heapGrown(record, Date.now());
    if (grown - slot.grown >= GROW_STEP || (grown === 1 && slot.grown < 1)) {
      slot.grown = grown;
      this.mesh.shape();
    }
    if (!spray) return;
    if (grown === 1) {
      spray.dispose();
      this.spray = null;
      return;
    }
    const c = record.cannon;
    spray.group.visible = Math.hypot(c.x - x, c.z - z) < SEEN_M;
    if (!spray.group.visible) return;
    spray.update(dt, viewH);
    if (this.hum.tick(dt)) humAt(this.ctx, c, 1);
  }

  dispose(): void {
    this.ctx.world.heaps.remove(this.slot);
    this.mesh.dispose();
    this.spray?.dispose();
  }
}
