import type { Pose } from "../npc/rig";
import type { RemoteHandGate } from "../net/remotes";
import { handPose, type HandFrame } from "./pose";
import { ActQueue, actPace, armsHand, canPlay, carriedAt, laidDown, laysDown, newAct, reachingForWeapon, type Act, type ArmAt } from "./timing";
import { VESSEL, type HandMsg, type Vessel } from "./proto";

interface Entry {
  q: ActQueue;
  last: number;
  /** What the hand held on the way down, until the state says it is empty. */
  laid: string | null;
  laidAt: number;
}

const STALE_S = 2;
/** Longer than a friend's movements are drawn late. */
const LAID_S = 1.2;
const FRAME: HandFrame = { yaw: 0, turn: true };

export class RemoteHands {
  private map = new Map<number, Entry>();

  private entry(id: number): Entry {
    let e = this.map.get(id);
    if (!e) this.map.set(id, (e = { q: new ActQueue(), last: 0, laid: null, laidAt: 0 }));
    if (!e.q.cur) e.last = performance.now() / 1000;
    return e;
  }

  announced(id: number, m: HandMsg): void {
    const e = this.entry(id);
    e.laid = null;
    e.laidAt = 0;
    e.q.push(newAct(m.act, m.vessel, m.face, m.pocket));
  }

  relay(id: number, kind: Act["kind"], vessel: Vessel, face: number, key: string, pocket: boolean, hold: ArmAt | null = null, to: ArmAt | null = null): void {
    const e = this.entry(id);
    const a = newAct(kind, vessel, face, pocket, key);
    if (kind === "give") a.out = e.q.cur?.kind === "offer";
    a.out ||= kind === "clink" && e.q.cur?.kind === "raise";
    a.hold = hold;
    a.to = to;
    e.q.push(a);
  }

  endOffer(id: number, key: string): void {
    const e = this.map.get(id);
    if (e && e.q.cur?.kind === "offer") e.q.end(key);
  }

  pose(id: number, p: Pose, g: RemoteHandGate): number | null {
    const e = this.map.get(id);
    if (!e) return null;
    const now = performance.now() / 1000;
    const dt = Math.min(STALE_S, now - e.last);
    e.last = now;
    e.q.step(dt * actPace(e.q.cur, g.speed), canPlay(g));
    const a = e.q.cur;
    if (!a) return null;
    a.side = a.vessel === VESSEL.glass || armsHand(a) ? 1 : g.armed || g.cup ? -1 : 1;
    FRAME.yaw = g.yaw;
    FRAME.turn = g.turn && (armsHand(a) || !g.armed);
    FRAME.sway = g.sway;
    return handPose(p, a, FRAME);
  }

  /** The message of a move arrives before the state that says what is in the hand: hidden until the hand has it, and once it is on the ground. */
  hidesWeapon(id: number, weapon: string | null): boolean {
    const e = this.map.get(id);
    if (!e) return false;
    if (!weapon) {
      e.laid = null;
      return false;
    }
    const a = e.q.cur;
    if (reachingForWeapon(a)) return true;
    const now = performance.now() / 1000;
    if (laidDown(a)) e.laidAt ||= now;
    else if (laysDown(a)) e.laid ??= weapon;
    return e.laidAt > 0 && e.laid === weapon && now - e.laidAt <= LAID_S;
  }

  carried(id: number): number {
    return carriedAt(this.map.get(id)?.q.cur ?? null);
  }

  prune(alive: (id: number) => boolean): void {
    const now = performance.now() / 1000;
    for (const [id, e] of this.map) if (!alive(id) || (!e.q.cur && now - e.last > 20)) this.map.delete(id);
  }

  current(id: number): string {
    const a = this.map.get(id)?.q.cur;
    return a ? `${a.kind}:${a.vessel}` : "";
  }
}
