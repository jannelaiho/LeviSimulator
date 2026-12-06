/**
 * Other players' hand actions: what they announced (./proto.ts "hands" relay) and their halves of player-to-player
 * hand-overs (the "give" relay), played on their figures outdoors (src/net/remotes.ts) and indoors
 * (src/interiors/index.ts) on our own clock. Purely visual; it never touches anyone's state.
 */
import type { Pose } from "../npc/rig";
import type { RemoteHandGate } from "../net/remotes";
import { handPose, type HandFrame } from "./pose";
import { ActQueue, canPlay, newAct, type Act } from "./timing";
import { VESSEL, type HandMsg, type Vessel } from "./proto";

interface Entry {
  q: ActQueue;
  /** performance.now() / 1000 of the last pose call */
  last: number;
}

/** longest step (s) between two pose calls: a figure out of sight catches up, it does not replay from the start */
const STALE_S = 2;
const FRAME: HandFrame = { yaw: 0, turn: true };

export class RemoteHands {
  private map = new Map<number, Entry>();

  private entry(id: number): Entry {
    let e = this.map.get(id);
    if (!e) this.map.set(id, (e = { q: new ActQueue(), last: 0 }));
    // nothing playing: the new action starts now, not when the figure was last drawn
    if (!e.q.cur) e.last = performance.now() / 1000;
    return e;
  }

  /** A "hands" message from player `id`. */
  announced(id: number, m: HandMsg): void {
    this.entry(id).q.push(newAct(m.act, m.vessel, m.face, m.pocket));
  }

  /** Their half of a player-to-player hand-over (or holding something out). */
  relay(id: number, kind: Act["kind"], vessel: Vessel, face: number, key: string, pocket: boolean): void {
    const e = this.entry(id);
    const a = newAct(kind, vessel, face, pocket, key);
    if (kind === "give") a.out = e.q.cur?.kind === "offer";
    e.q.push(a);
  }

  endOffer(id: number, key: string): void {
    const e = this.map.get(id);
    if (e && e.q.cur?.kind === "offer") e.q.end(key);
  }

  /** Pose hook for remote player `id` (src/net/remotes.ts remoteHands). */
  pose(id: number, p: Pose, g: RemoteHandGate): number | null {
    const e = this.map.get(id);
    if (!e) return null;
    const now = performance.now() / 1000;
    const dt = Math.min(STALE_S, now - e.last);
    e.last = now;
    e.q.step(dt, canPlay(g));
    const a = e.q.cur;
    if (!a) return null;
    // a drink they carry is in the right hand; anything else goes in the free hand
    a.side = a.vessel === VESSEL.glass ? 1 : g.armed || g.cup ? -1 : 1;
    FRAME.yaw = g.yaw;
    FRAME.turn = g.turn && !g.armed;
    return handPose(p, a, FRAME);
  }

  /** Drop players who left (call now and then). */
  prune(alive: (id: number) => boolean): void {
    const now = performance.now() / 1000;
    for (const [id, e] of this.map) if (!alive(id) || (!e.q.cur && now - e.last > 20)) this.map.delete(id);
  }

  /** tests: what player `id` is doing ("" = nothing) */
  current(id: number): string {
    const a = this.map.get(id)?.q.cur;
    return a ? `${a.kind}:${a.vessel}` : "";
  }
}
