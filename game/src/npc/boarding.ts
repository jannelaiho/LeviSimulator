/**
 * The front of a chairlift queue stepping through the boarding gate and onto the next chair, in plain sight.
 * Skiers owns the queue and hands out its front members; LiftRiders owns the chairs and claims the people waiting
 * at the loading point when a chair swings past, so they sit down on it instead of the chair leaving empty.
 */
import { npcLiftClosedAt } from "../weather/runtime";
import type { LiftData, World } from "../types";
import { boardOnShoulder, idlePose, walkPose } from "./anim";
import { lodFor, slopeLife, unseenR, type Ctx } from "./common";
import { newPose, type Look } from "./rig";
import { hash01 } from "./rng";

export interface QueueLeaver {
  x: number;
  z: number;
  look: Look;
  seed: number;
  board: boolean;
}
export interface QueueSource {
  takeQueueFront(liftId: string, n: number): QueueLeaver[];
}

/** Walking pace between the queue and the chair: brisk, so a group reaches the loading point within a chair's spacing. */
const WALK = 2.4;
export function chairSeatOffset(k: number, riders: number): number {
  return -0.95 + (k * 1.9) / 3 + (riders < 4 ? 0.3 : 0);
}

const ToGate = 0;
const AtGate = 1;
const ToSlot = 2;
const Waiting = 3;
type Phase = typeof ToGate | typeof AtGate | typeof ToSlot | typeof Waiting;

interface Boarder {
  x: number;
  y: number;
  z: number;
  yaw: number;
  look: Look;
  seed: number;
  board: boolean;
  group: number;
  slot: number;
  size: number;
  phase: Phase;
}

interface Station {
  lift: LiftData;
  gx: number;
  gz: number;
  lx: number;
  lz: number;
  ux: number;
  uz: number;
  rx: number;
  rz: number;
  deckY: number;
  boarders: Boarder[];
  go: number;
  groups: number;
  nextAt: number;
}

export class LiftBoarding {
  private stations: Station[] = [];
  private pose = newPose();
  private seq = 0;
  drawn = 0;
  boarded = 0;

  constructor(
    private world: World,
    private source: QueueSource,
  ) {
    for (const lift of world.features.lifts) {
      if (lift.type !== "chair_lift") continue;
      const path = world.liftPath(lift);
      if (path.length < 4) continue;
      const gx = path[0].x,
        gz = path[0].z,
        lx = path[2].x,
        lz = path[2].z;
      const len = Math.hypot(lx - gx, lz - gz);
      if (len < 3) continue;
      const ux = (lx - gx) / len,
        uz = (lz - gz) / len;
      this.stations.push({
        lift,
        gx,
        gz,
        lx,
        lz,
        ux,
        uz,
        rx: uz,
        rz: -ux,
        // The path's gate point is 3 m above the deck top minus the rope's 0.15.
        deckY: path[0].y - 3 + 0.15,
        boarders: [],
        go: -1,
        groups: 0,
        nextAt: 0,
      });
    }
  }

  claim(x: number, y: number, z: number): Look[] | null {
    for (const s of this.stations) {
      if (!s.boarders.length || Math.abs(x - s.lx) > 1.5 || Math.abs(z - s.lz) > 1.5 || Math.abs(y - s.deckY - 3.05) > 1.5) continue;
      // the whole group has to be at the loading point: a chair doesn't wait for stragglers
      let n = 0,
        here = 0;
      for (const b of s.boarders) {
        if (b.group !== s.go) continue;
        n++;
        if (b.phase === Waiting) here++;
      }
      if (!n || n !== here) continue;
      // in slot order, so each person sits at the place of the seat they stood beside
      const looks: Look[] = [];
      let kept = 0;
      for (const b of s.boarders) {
        if (b.group === s.go) looks.push(b.look);
        else s.boarders[kept++] = b;
      }
      s.boarders.length = kept;
      s.go = -1;
      this.boarded += looks.length;
      return looks;
    }
    return null;
  }

  render(c: Ctx): void {
    this.drawn = 0;
    const life = slopeLife(c.hour);
    const dt = Math.min(0.1, Math.max(0, c.dt));
    const pose = this.pose;
    for (const s of this.stations) {
      const far = unseenR(c, (s.gx + s.lx) / 2, s.deckY, (s.gz + s.lz) / 2, 230, Math.hypot(s.lx - s.gx, s.lz - s.gz) / 2 + 3);
      if (far) {
        s.boarders.length = 0;
        s.go = -1;
        s.groups = 0;
        continue;
      }
      if (life > 0 && !npcLiftClosedAt(s.gx, s.gz) && s.groups < 2 && c.time >= s.nextAt) this.send(c, s);
      for (const b of s.boarders) {
        const moving = this.walk(s, b, dt);
        if (b.phase === AtGate && s.go < 0) {
          s.go = b.group;
          b.phase = ToSlot;
        } else if (b.phase === AtGate && b.group === s.go) b.phase = ToSlot;
        const lod = lodFor(c, b.x, b.y, b.z, 230);
        if (lod < 0) continue;
        if (moving) walkPose(pose, c.time * 5.2 + b.seed, WALK / (b.look.scale || 1));
        else {
          idlePose(pose, c.time, b.board ? 2 : 3, b.seed);
          if (b.phase === Waiting) pose.headYaw = 0.7;
        }
        if (b.board) boardOnShoulder(pose);
        else pose.skis = 2;
        c.batch.add(b.x, b.y, b.z, b.yaw + (b.board && !moving ? 0.9 : 0), pose, b.look, lod);
        this.drawn++;
      }
      let any = false;
      for (const b of s.boarders) if (b.group === s.go) any = true;
      if (!any) s.go = -1;
      let first = -1,
        second = false;
      for (const b of s.boarders) {
        if (first < 0) first = b.group;
        else if (b.group !== first) second = true;
      }
      s.groups = first < 0 ? 0 : second ? 2 : 1;
    }
  }

  private send(c: Ctx, s: Station): void {
    const h = hash01(this.seq++, s.lift.id.length, 61);
    const want = 2 + Math.floor(h * 3);
    const got = this.source.takeQueueFront(s.lift.id, want);
    s.nextAt = c.time + 1.5;
    if (!got.length) return;
    const group = this.seq;
    for (let k = 0; k < got.length; k++) {
      const q = got[k];
      s.boarders.push({
        x: q.x,
        y: this.groundY(s, q.x, q.z),
        z: q.z,
        yaw: Math.atan2(-s.ux, -s.uz),
        look: q.look,
        seed: q.seed,
        board: q.board,
        group,
        slot: k,
        size: got.length,
        phase: ToGate,
      });
    }
  }

  private groundY(s: Station, x: number, z: number): number {
    const before = (s.gx - x) * s.ux + (s.gz - z) * s.uz;
    if (before <= 0) return s.deckY;
    const g = this.world.heightAt(x, z);
    return before >= 3 ? g : s.deckY + (g - s.deckY) * (before / 3);
  }

  private walk(s: Station, b: Boarder, dt: number): boolean {
    if (b.phase === Waiting || b.phase === AtGate) return false;
    const lat = chairSeatOffset(b.slot, b.size);
    const toGate = b.phase === ToGate;
    const tx = (toGate ? s.gx : s.lx) + s.rx * (toGate ? lat * 0.8 : lat),
      tz = (toGate ? s.gz : s.lz) + s.rz * (toGate ? lat * 0.8 : lat);
    const dx = tx - b.x,
      dz = tz - b.z;
    const d = Math.hypot(dx, dz);
    const stepLen = WALK * dt;
    if (d <= stepLen) {
      b.x = tx;
      b.z = tz;
      b.y = this.groundY(s, b.x, b.z);
      if (toGate) b.phase = AtGate;
      else {
        b.phase = Waiting;
        b.yaw = Math.atan2(-s.ux, -s.uz);
      }
      return false;
    }
    b.x += (dx / d) * stepLen;
    b.z += (dz / d) * stepLen;
    b.y = this.groundY(s, b.x, b.z);
    const want = Math.atan2(-dx, -dz);
    let da = want - b.yaw;
    da = Math.atan2(Math.sin(da), Math.cos(da));
    b.yaw += da * Math.min(1, dt * 8);
    return true;
  }
}
