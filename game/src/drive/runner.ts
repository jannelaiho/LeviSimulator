import type { NpcSystem } from "../npc";
import { idlePose, stridePhase, walkPose } from "../npc/anim";
import { type Ctx, lodFor } from "../npc/common";
import { makeLook } from "../npc/look";
import { type Look, newPose } from "../npc/rig";
import { Rng } from "../npc/rng";

const IDLE = 5;

/** Somebody on foot because of a vehicle: a robbed owner, a thrown rider, the other driver in a crash. */
export class Runner {
  x = 0;
  y = 0;
  z = 0;
  yaw = 0;
  speed = 0;
  armsUp = false;
  phase = 0;
  readonly seed = Math.random() * 100;
  constructor(readonly look: Look) {}
}

export class Runners {
  private readonly on = new Set<Runner>();
  private readonly pose = newPose();

  constructor(npcs: NpcSystem) {
    npcs.extras.push(this.draw);
  }

  add(look: Look = makeLook(new Rng(Math.random() * 2 ** 32), "street")): Runner {
    const r = new Runner(look);
    this.on.add(r);
    return r;
  }

  remove(r: Runner): void {
    this.on.delete(r);
  }

  private readonly draw = (c: Ctx): void => {
    for (const r of this.on) this.drawOne(c, r);
  };

  private drawOne(c: Ctx, r: Runner): void {
    const speed = r.speed / r.look.scale;
    r.phase = (r.phase + stridePhase(speed * c.dt, Math.max(0.3, speed))) % (Math.PI * 200);
    const lod = lodFor(c, r.x, r.y, r.z);
    if (lod < 0) return;
    const pose = this.pose;
    if (speed > 0) walkPose(pose, r.phase, speed);
    else idlePose(pose, c.time, IDLE, r.seed);
    if (r.armsUp) {
      pose.shL = 2.6 + Math.sin(c.time * 9 + r.seed) * 0.3;
      pose.shR = 2.6 - Math.sin(c.time * 9 + r.seed) * 0.3;
      pose.elbowL = pose.elbowR = 0.35;
      pose.armOutL = pose.armOutR = 0.25;
      pose.expr = 1;
    }
    c.batch.add(r.x, r.y, r.z, r.yaw, pose, r.look, lod);
  }
}
