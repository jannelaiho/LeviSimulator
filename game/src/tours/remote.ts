/**
 * (tours) What other players' tours look like from here. A rider's own client runs the tour; over the quest relay
 * (questId "tours", old clients and servers pass it through or ignore it) it tells the room the little that cannot
 * be derived from the rider's own position:
 *
 *   prog  [10 + phase, guideS, guideV, tail0S, tail0V, tail1S, tail1V]   snowmobile safari: the three NPC sleds'
 *         distance along the marked loop (decimetres) and speed (cm/s); phase = index in CONVOY_PHASES. Sent every
 *         0.8 s and at once on a phase change, so a late joiner has the convoy within a second.
 *   prog  [40, sled]                                                     aurora hunt: watching the sky at the lake
 *         shore (sled 1 = came by cargo sled), every 1.5 s
 *   leave [code]                                                         that tour is over (code as above)
 *
 * Each client rebuilds the convoy from that: the sleds run on the same fixed loop, dead-reckoned between messages
 * and eased onto each new fix. Nothing is kept on the server; a rider who stops sending is dropped after a few seconds.
 */
import type { ConvoyRun, ConvoySled } from "./convoy";
import { curvatureAt, pathAt, type PathPt, type TPath } from "./path";

export { TOURS_QID } from "../net/protocol";
export const CONVOY_PHASES = ["brief", "out", "break", "back", "done", "killed"] as const;
export type ConvoyPhase = (typeof CONVOY_PHASES)[number];
/** seconds between safari / aurora messages */
export const CONVOY_SEND_S = 0.8;
export const AURORA_SEND_S = 1.5;
/** a rider silent for this long is gone (s) */
const STALE_S = 4;
/** a switched-off convoy stays where it stopped for this long after the rider's tour ended (s) */
const KILL_HOLD_S = 7;

const P: PathPt = { x: 0, z: 0, tx: 1, tz: 0 };
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

export function encodeConvoy(r: ConvoyRun): number[] {
  const q = (c: ConvoySled) => [Math.round(c.s * 10), Math.round(c.v * 100)];
  return [10 + CONVOY_PHASES.indexOf(r.phase), ...q(r.guide), ...q(r.tail[0]), ...q(r.tail[1])];
}

interface NetSled {
  /** last fix: distance (m), speed (m/s) */
  s: number;
  v: number;
}

export interface RemoteConvoy {
  /** the rider (player id) */
  id: number;
  phase: ConvoyPhase;
  /** seconds since the last message */
  age: number;
  net: NetSled[];
  /** shown sleds: guide, tourist, tourist (same shape as the local convoy's) */
  sleds: ConvoySled[];
  init: boolean;
  /** > 0: the rider's tour is over, the convoy stays put this long (kill switch) */
  hold: number;
  /** stable drawing slot 0..MAX_REMOTE_CONVOYS-1 */
  slot: number;
}

export const MAX_REMOTE_CONVOYS = 2;

export class TourRemotes {
  readonly convoys = new Map<number, RemoteConvoy>();
  /** players watching the sky on an aurora hunt: id -> { seconds since the last message, came by sled } */
  readonly watchers = new Map<number, { age: number; sled: boolean }>();
  private endS = 1e9;

  /** A relayed "tours" message from player id. Malformed data is ignored. */
  receive(id: number, op: string, data: unknown[]): void {
    const n = data.map((v) => (typeof v === "number" && Number.isFinite(v) ? v : NaN));
    const code = n[0];
    if (!Number.isInteger(code)) return;
    if (op === "leave") {
      this.watchers.delete(id);
      const c = this.convoys.get(id);
      if (c) {
        if (code === 10 + CONVOY_PHASES.indexOf("killed")) {
          c.phase = "killed";
          c.hold = KILL_HOLD_S;
          for (const k of c.net) k.v = 0;
        } else this.convoys.delete(id);
      }
      return;
    }
    if (op !== "prog") return;
    if (code === 40) {
      this.watchers.set(id, { age: 0, sled: n[1] === 1 });
      return;
    }
    const ph = CONVOY_PHASES[code - 10];
    if (!ph || n.length < 7 || n.slice(1, 7).some((v) => !Number.isFinite(v))) return;
    let c = this.convoys.get(id);
    if (!c) {
      const used = new Set([...this.convoys.values()].map((q) => q.slot));
      let slot = 0;
      while (used.has(slot)) slot++;
      if (slot >= MAX_REMOTE_CONVOYS) return; // more convoys than we draw: the extra riders are just riders
      const mk = (): ConvoySled => ({ s: 0, v: 0, x: 0, z: 0, yaw: 0, steer: 0 });
      c = { id, phase: ph, age: 0, net: [0, 1, 2].map(() => ({ s: 0, v: 0 })), sleds: [mk(), mk(), mk()], init: false, hold: 0, slot };
      this.convoys.set(id, c);
    }
    c.phase = ph;
    c.age = 0;
    c.hold = 0;
    for (let i = 0; i < 3; i++) {
      c.net[i].s = clamp(n[1 + i * 2] / 10, -200, 5000);
      c.net[i].v = clamp(n[2 + i * 2] / 100, 0, 20);
    }
  }

  /** A player left the room. */
  drop(id: number): void {
    this.convoys.delete(id);
    this.watchers.delete(id);
  }

  /** Every frame: move the shown sleds. stopS / endS as in stepConvoy. present(id) = that player is still in the room. */
  update(dt: number, path: TPath, stopS: number, endS: number, present: (id: number) => boolean): void {
    this.endS = endS;
    for (const [id, w] of this.watchers) {
      w.age += dt;
      if (w.age > STALE_S + 1 || !present(id)) this.watchers.delete(id);
    }
    for (const [id, c] of this.convoys) {
      c.age += dt;
      if (c.hold > 0) {
        c.hold -= dt;
        if (c.hold <= 0) {
          this.convoys.delete(id);
          continue;
        }
      } else if (c.age > STALE_S || !present(id)) {
        this.convoys.delete(id);
        continue;
      }
      const moving = c.phase === "out" || c.phase === "back";
      const lead = Math.min(c.age, 1.6);
      const cap = c.phase === "out" || c.phase === "break" ? stopS : endS;
      for (let i = 0; i < 3; i++) {
        const k = c.net[i],
          d = c.sleds[i];
        // where it should be by now; never past the stop, never into the sled in front
        let want = k.s + (moving && c.hold <= 0 ? k.v * lead : 0);
        want = Math.min(want, i === 0 ? cap : c.sleds[i - 1].s - 5);
        if (!c.init || Math.abs(want - d.s) > 40) d.s = want;
        else {
          const old = d.s;
          d.s += (want - d.s) * (1 - Math.exp(-6 * dt));
          if (moving && d.s < old && old - want < 3) d.s = old; // no visible rolling back for a small correction
          d.v = clamp((d.s - old) / Math.max(dt, 1e-3), 0, 20);
        }
        if (!moving || c.hold > 0) d.v = Math.min(d.v, k.v);
        pathAt(path, d.s, P);
        d.x = P.x;
        d.z = P.z;
        d.yaw = Math.atan2(-P.tx, -P.tz);
        d.steer = clamp(curvatureAt(path, d.s + 2, 5) * 9, -1, 1) * (d.v > 0.5 ? 1 : 0);
      }
      c.init = true;
    }
  }

  /** Another group is still on the start line (briefing, or only just pulled away): no second convoy on top of it. */
  startBusy(): boolean {
    for (const c of this.convoys.values()) {
      if (c.hold > 0) continue;
      // briefing, the last tourist not yet 14 m up the trail, or the convoy about to pull in at the end of the loop
      if (c.phase === "brief" || (c.phase === "out" && c.net[2].s < 14) || (c.phase === "back" && c.net[0].s > this.endS - 70)) return true;
    }
    return false;
  }
}
