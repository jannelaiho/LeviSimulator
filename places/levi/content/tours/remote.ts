import type { ConvoyRun, ConvoySled } from "./convoy";
import { curvatureAt, pathAt, type PathPt, type TPath } from "./path";

export { TOURS_QID } from "../../../../game/src/net/protocol";
export const CONVOY_PHASES = ["brief", "out", "break", "back", "done", "killed"] as const;
export type ConvoyPhase = (typeof CONVOY_PHASES)[number];
export const CONVOY_SEND_S = 0.8;
export const AURORA_SEND_S = 1.5;
const STALE_S = 4;
const KILL_HOLD_S = 7;
/** nobody holds the start for longer; a second away from it gives back a quarter */
const BUSY_MAX_S = 240;
const BUSY_BACK = 0.25;

const P: PathPt = { x: 0, z: 0, tx: 1, tz: 0 };
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

export function encodeConvoy(r: ConvoyRun): number[] {
  const q = (c: ConvoySled) => [Math.round(c.s * 10), Math.round(c.v * 100)];
  return [10 + CONVOY_PHASES.indexOf(r.phase), ...q(r.guide), ...q(r.tail[0]), ...q(r.tail[1])];
}

interface NetSled {
  s: number;
  v: number;
}

export interface RemoteConvoy {
  id: number;
  phase: ConvoyPhase;
  age: number;
  net: NetSled[];
  sleds: ConvoySled[];
  init: boolean;
  hold: number;
  slot: number;
}

export const MAX_REMOTE_CONVOYS = 2;

export class TourRemotes {
  readonly convoys = new Map<number, RemoteConvoy>();
  readonly watchers = new Map<number, { age: number; sled: boolean }>();
  private readonly atStartFor = new Map<number, number>();
  private endS = 1e9;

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
      if (slot >= MAX_REMOTE_CONVOYS) return;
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

  drop(id: number): void {
    this.convoys.delete(id);
    this.watchers.delete(id);
  }

  update(dt: number, path: TPath, stopS: number, endS: number, present: (id: number) => boolean): void {
    this.endS = endS;
    for (const [id, w] of this.watchers) {
      w.age += dt;
      if (w.age > STALE_S + 1 || !present(id)) this.watchers.delete(id);
    }
    for (const [id, s] of this.atStartFor) {
      const c = this.convoys.get(id);
      if (c && this.atStart(c)) continue;
      if (s > dt * BUSY_BACK) this.atStartFor.set(id, s - dt * BUSY_BACK);
      else this.atStartFor.delete(id);
    }
    for (const [id, c] of this.convoys) {
      if (this.atStart(c)) this.atStartFor.set(id, (this.atStartFor.get(id) ?? 0) + dt);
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
          if (moving && d.s < old && old - want < 3) d.s = old;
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

  startBusy(): boolean {
    for (const c of this.convoys.values()) {
      if (c.hold > 0) continue;
      if ((this.atStartFor.get(c.id) ?? 0) < BUSY_MAX_S && this.atStart(c)) return true;
    }
    return false;
  }

  private atStart(c: RemoteConvoy): boolean {
    return c.phase === "brief" || (c.phase === "out" && c.net[2].s < 14) || (c.phase === "back" && c.net[0].s > this.endS - 70);
  }
}
