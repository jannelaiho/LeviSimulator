import type { RemotePlayer } from "../net/remotes";
import { F } from "../net/protocol";
import type { LiftPath, SimState } from "../sim";
import { liftPace, liftSpeed } from "../sim/physics";
import { alongRope } from "./rope";
import { levelShare, riddenSince, type SharedLift } from "./sharedLift";

/** how long somebody still counts as sitting with me once their hurry has taken them out of the chair */
const MATE_S = 2;
/** a stalled line comes back within two seconds and the time a message takes: until then they are taken to ride on */
const QUIET_MS = 2500;
/** pulls the two rides level: metres a second for each metre between them */
const PULL = 3;
const PULL_MOST = 0.6;
const LEVEL_M = 0.2;
const SETTLE_S = 20;
/** further behind than this I hurry to catch up, also when they have stopped hurrying */
const BEHIND_M = 6;
const LOST_M = 250;
/** how long I wait at the usual pace for somebody whose connection has gone quiet */
const LOST_S = 10;
const NEARLY_UP_M = 25;
const STILL_WIDE_S = 1.5;

type Ride = ReturnType<RemotePlayer["samples"]["slice"]>[number];

/** Hurries my lift ride along with a friend in the same chair or cabin, and keeps the two rides level. */
export class HurryTogether {
  leader = -1;
  private clock = 0;
  private settling = 0;
  private silent = 0;
  private offline = 0;
  private wide = 0;
  private readonly satWith = new Map<number, number>();

  /** Before a step of the rules. Returns by how many metres it moved my ride along the line. */
  step(
    s: SimState,
    path: LiftPath | null,
    online: boolean,
    others: readonly RemotePlayer[],
    shared: SharedLift,
    selfId: number,
    serverNow: number,
    dt: number,
  ): number {
    const p = s.player;
    this.wide = liftPace(s) > 1 ? STILL_WIDE_S : Math.max(0, this.wide - dt);
    shared.hurried = this.wide > 0;
    if (p.mode !== "lift" || !path) {
      this.leave(p);
      this.satWith.clear();
      return 0;
    }
    if (!online) {
      p.hurriedFor = undefined;
      this.offline += dt;
      if (this.offline < LOST_S) return 0;
      this.leave(p);
      this.satWith.clear();
      return 0;
    }
    this.offline = 0;
    // nobody on a standing lift sends anything new, so their silence says nothing
    if (!s.liftStall) this.clock += dt;
    for (let i = 0; i < others.length; i++) {
      const o = others[i];
      const ride = rideOf(o, serverNow);
      if (!ride && this.quiet(o, serverNow) && this.clock - (this.satWith.get(o.id) ?? -Infinity) < MATE_S) this.satWith.set(o.id, this.clock);
      if (!ride || !shared.together(selfId, o.id)) continue;
      if (!hurries(ride) || liftPace(s) > 1) this.satWith.set(o.id, this.clock);
    }
    if (p.fastForward || p.keepsPace) {
      this.leave(p);
      return 0;
    }
    if (s.liftStall) {
      p.hurriedFor = undefined;
      return 0;
    }
    const before = this.leader;
    const lead = this.find(others, serverNow);
    const last = lead?.samples[lead.samples.length - 1];
    if (!lead || !last) return this.withoutThem(p, path, others, dt);
    this.silent = 0;
    if (this.leader !== before) p.hurriedFor = undefined;
    const hurry = hurries(last);
    const heard = alongRope(path, last.x, last.z);
    const along = heard < 0 ? -1 : heard + riddenSince(lead.samples, last, serverNow, hurry) / levelShare(lead.samples);
    if (hurry) this.settling = SETTLE_S;
    else this.settling -= dt;
    if (along < 0 || Math.abs(along - p.liftS) > LOST_M || this.settling <= 0) {
      this.leave(p);
      return 0;
    }
    p.hurriedFor = hurry || along - p.liftS > BEHIND_M ? (p.hurriedFor ?? 0) + dt : undefined;
    const pace = liftSpeed(path.type) * liftPace(s);
    const gap = along - p.liftS;
    if (Math.abs(gap) < LEVEL_M) {
      if (p.hurriedFor === undefined) this.leave(p);
      return 0;
    }
    const most = pace * PULL_MOST;
    const by = Math.max(-most, Math.min(most, gap * PULL)) * dt;
    p.liftS += by;
    return by;
  }

  /** Whether their line has gone dead on the lift, not long ago. */
  private quiet(o: RemotePlayer, serverNow: number): boolean {
    const last = o.samples[o.samples.length - 1];
    return !o.muted && last?.mode === "lift" && serverNow - last.t < LOST_S * 1000;
  }

  /** The one whose hurry I share: the same as before while they ride, or whoever sat with me and hurries now. */
  private find(others: readonly RemotePlayer[], serverNow: number): RemotePlayer | null {
    let found: Ride | null = null;
    let lead: RemotePlayer | null = null;
    for (let i = 0; i < others.length; i++) {
      const o = others[i];
      const ride = rideOf(o, serverNow);
      if (!ride) continue;
      const hurry = hurries(ride);
      if (o.id === this.leader && (hurry || !found)) {
        found = ride;
        lead = o;
        if (hurry) break;
      } else if (hurry && !(found && hurries(found)) && this.clock - (this.satWith.get(o.id) ?? -Infinity) < MATE_S) {
        found = ride;
        lead = o;
      }
    }
    if (lead) this.leader = lead.id;
    return lead;
  }

  /** They have got off, and at the top I go on to the end with them; or their connection has gone quiet, and I wait for them. */
  private withoutThem(p: SimState["player"], path: LiftPath, others: readonly RemotePlayer[], dt: number): number {
    for (let i = 0; i < others.length; i++) {
      const o = others[i];
      if (o.id !== this.leader || o.muted || o.samples[o.samples.length - 1]?.mode !== "lift") continue;
      this.silent += dt;
      p.hurriedFor = undefined;
      if (this.silent < LOST_S) return 0;
    }
    if (p.hurriedFor !== undefined && path.total - p.liftS < NEARLY_UP_M) p.hurriedFor += dt;
    else this.leave(p);
    return 0;
  }

  private leave(p: SimState["player"]): void {
    this.leader = -1;
    this.settling = 0;
    this.silent = 0;
    if (p.hurriedFor !== undefined) p.hurriedFor = undefined;
  }
}

const hurries = (ride: Ride): boolean => (ride.flags & F.hurriesLift) !== 0;

function rideOf(o: RemotePlayer, serverNow: number): Ride | null {
  const last = o.samples[o.samples.length - 1];
  return last && !o.muted && last.mode === "lift" && serverNow - last.t < QUIET_MS ? last : null;
}
