import type * as THREE from "three";
import { registerAction, PRIORITY } from "./actions";
import { liftExitLabel, onChair } from "../sim/liftExit";
import { liftSpeed } from "../sim/physics";
import type { SimState, SimWorld } from "../sim";
import type { NpcSystem } from "../npc";
import { audio } from "../audio";
import { seatedChair } from "../world/liftShapes";

function emptyChair(): THREE.Object3D {
  const g = seatedChair();
  g.name = "liftexit-chair";
  return g;
}

export class LiftExitGlue {
  /** the chair I jumped off, which goes on up the line without me */
  chair: THREE.Object3D | null = null;
  /** its place on the line, before friends in it move it sideways */
  readonly place = { x: 0, y: 0, z: 0, yaw: 0 };
  private chairS = 0;
  private chairLift = "";
  private seen: object | null = null;
  private landedSeen: object | null = null;

  constructor(private o: { scene: THREE.Scene; stands: (lift: string) => boolean; simWorld: SimWorld; npcs: NpcSystem; getState: () => SimState }) {
    registerAction({
      id: "liftexit",
      standing: true,
      kind: (s) => (onChair(s, o.simWorld) ? "danger" : null),
      priority: PRIORITY.seat,
      label: (s) => liftExitLabel(s, o.simWorld),
      run: (s, c) => {
        if (s.player.mode !== "lift") return false;
        c.push({ type: "liftExit" });
      },
    });
  }

  update(dt: number, paused: boolean): void {
    const s = this.o.getState();
    const d = s.player.liftDrop;
    if (d && d !== this.seen) {
      this.seen = d;
      if (d.liftType === "chair_lift") this.spawnChair(d.liftId, d.liftS);
    }
    if (d && d.landed && d !== this.landedSeen) {
      this.landedSeen = d;
      const p = s.player;
      const amt = d.kind === 0 ? 0.6 : d.kind === 1 ? 1.4 : 2.2;
      this.o.npcs.snowPuff(p.x, p.z, d.deep ? amt * 1.5 : amt, p.vx * 0.3, p.vz * 0.3);
      audio.play("thump", null, { gain: d.kind === 0 ? 0.5 : 0.9 });
    }
    // friends who stay on ride in my chair, and the next one is mine again
    if (this.chair && s.player.mode === "lift") this.chair.visible = false;
    this.moveChair(paused || this.o.stands(this.chairLift) ? 0 : dt);
  }

  private spawnChair(liftId: string, s0: number): void {
    const path = this.o.simWorld.liftPath(liftId);
    if (!path) return;
    if (!this.chair) {
      this.chair = emptyChair();
      this.o.scene.add(this.chair);
    }
    this.chair.visible = true;
    this.chairLift = liftId;
    this.chairS = s0;
    this.moveChair(0);
  }

  private moveChair(dt: number): void {
    const c = this.chair;
    if (!c || !c.visible) return;
    const path = this.o.simWorld.liftPath(this.chairLift);
    if (!path) {
      c.visible = false;
      return;
    }
    this.chairS += liftSpeed(path.type) * dt;
    if (this.chairS >= path.total - 2) {
      c.visible = false;
      return;
    }
    const pts = path.points;
    let i = 0;
    while (i < pts.length - 2 && path.cum[i + 1] < this.chairS) i++;
    const a = pts[i],
      b = pts[i + 1];
    const f = Math.min(1, Math.max(0, (this.chairS - path.cum[i]) / (path.cum[i + 1] - path.cum[i] || 1)));
    const x = a.x + (b.x - a.x) * f,
      z = a.z + (b.z - a.z) * f;
    const y = Math.max(this.o.simWorld.heightAt(x, z) + 0.5, a.y + (b.y - a.y) * f - 2.5);
    const { place } = this;
    place.x = x;
    place.y = y;
    place.z = z;
    place.yaw = Math.atan2(-(b.x - a.x), -(b.z - a.z));
    c.position.set(x, y, z);
    c.rotation.y = place.yaw;
  }
}
