/**
 * (liftexit) Render-side glue for leaving a lift mid-ride (sim/liftExit.ts):
 *  - the E action "Let go" / "Jump off" / "Open the door" while riding (touch: the E button shows it)
 *  - a snow puff + thump where you land
 *  - the chair you jumped off carries on up the line without you (a stand-in, until the top)
 */
import * as THREE from "three";
import { registerAction, PRIORITY } from "./actions";
import { liftExitLabel } from "../sim/liftExit";
import { liftSpeed } from "../sim/physics";
import type { SimState, SimWorld } from "../sim";
import type { NpcSystem } from "../npc";
import { audio } from "../audio";

function emptyChair(): THREE.Group {
  const g = new THREE.Group();
  const mat = new THREE.MeshLambertMaterial({ color: "#c0392b" });
  const metal = new THREE.MeshLambertMaterial({ color: "#3a3d42" });
  const seat = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.1, 0.55), mat);
  seat.position.set(0, -0.02, 0);
  const back = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.65, 0.08), mat);
  back.position.set(0, 0.33, 0.3);
  const hanger = new THREE.Mesh(new THREE.BoxGeometry(0.07, 2.5, 0.07), metal);
  hanger.position.set(0, 1.3, 0.3);
  const bar = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.05, 0.05), metal);
  bar.position.set(0, 0.6, -0.45); // safety bar left up: someone left in a hurry
  bar.rotation.x = -0.9;
  g.add(seat, back, hanger, bar);
  g.name = "liftexit-chair";
  return g;
}

export class LiftExitGlue {
  private chair: THREE.Group | null = null;
  private chairS = 0;
  private chairLift = "";
  private seen: object | null = null;
  private landedSeen: object | null = null;

  constructor(private o: { scene: THREE.Scene; simWorld: SimWorld; npcs: NpcSystem; getState: () => SimState }) {
    registerAction({
      id: "liftexit",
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
    if (!paused) this.moveChair(dt);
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
      c.visible = false; // into the top station: the lifties can deal with the empty chair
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
    // same seat height as the rider's (sim stepLift)
    const y = Math.max(this.o.simWorld.heightAt(x, z) + 0.5, a.y + (b.y - a.y) * f - 2.5);
    c.position.set(x, y, z);
    c.rotation.y = Math.atan2(-(b.x - a.x), -(b.z - a.z));
  }
}
