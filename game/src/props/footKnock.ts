/**
 * (knock) Knocking street props over on foot (benches, bins, snowmen, signs, ski racks, fences, sledges, terrace
 * heaters… anything registered as a Knockable in src/world/props.ts, so the open yards' props too: it is all driven
 * by KnockKind, never by id) and the player-built snowmen (src/snowman/snowmen.ts).
 *
 * What takes a prop down (impulse in "m/s-ish"; FOOT[kind].need says how much it takes):
 *  - melee: the move's own push (PROP_PUSH: a jab little, a push kick / dropkick a lot) plus the run-up (recent
 *    speed * RUNUP). A bin goes from a kick; a bench needs a shove with a run-up (or two people: the others'
 *    shoves arrive as "strain" over the relay and add up for a couple of seconds); a lamp post never goes.
 *    Snowmen: a punch takes the head off (body stays, still solid), a kick / shove / tackle flattens it into snow
 *    lumps (hat and carrot left in the snow). Signs / heaters bend first, the next good hit snaps them off.
 *    Kicking something heavy that doesn't budge hurts your foot (a line, a little energy and dignity).
 *  - sprinting into light things (sledges, bins, snowmen), tumbling / butt-sliding / slow skiing into them
 *    (fast skiing is src/drive/impacts.ts skiProps, knocked-down sliding is (fight2)'s src/player/brawl.ts),
 *    a reindeer at a gallop (src/player/reindeerRide.ts gaitState) through almost anything, a big snowball
 *    (src/snowball) knocks a snowman's head off, any snowball tips a sledge.
 *  - consequences (ours only): heat when people are around (crime "heat", reason "vandalism"), a kid nearby cries
 *    over a snowman, a grown-up shouts; a little fun.
 *
 * Melee detection: (fight2) owns swings and the limb sweep (src/combat/hit.ts) and has no "hit something that is not
 * a body" hook yet. Until it calls meleeHitProps() itself, we watch brawl.strikeSeq (as BrawlGlue does) and run the
 * same sweep() with the props (and the people, who come first) as targets. The first meleeHitProps() call from
 * outside switches that watcher off for good.
 *
 * Multiplayer: every knock / collapse on this client (cars, skis, guns, feet…: PropPhysics.knockListeners) is relayed
 * (src/props/knockNet.ts), and remote ones are replayed here. No worker change.
 */
import type * as THREE from "three";
import type { Command, SimState } from "../sim";
import type { World } from "../types";
import type { NpcSystem } from "../npc";
import type { Body } from "../npc/common";
import type { Net } from "../net";
import type { Avatar } from "../player/avatar";
import type { Knockable, KnockKind } from "../world/props";
import { propsRegistry } from "../world/props";
import { knockDist, propPhysicsRegistry, type KnockHow } from "../world/propPhysics";
import { reachOf, sweep, type SweepTarget } from "../combat/hit";
import { DEFAULT_MOVE, isKick, MOVES, type MoveId } from "../combat/moves";
import { brawlState } from "../sim/brawl";
import { currentVehicle } from "../sim/vehicle";
import { toast } from "../sim/state";
import { audio } from "../audio";
import { KnockNet, HOW_NAME, dirOf } from "./knockNet";
import { Snowmen, type Snowman } from "../snowman/snowmen";
import { setThinSolids } from "../world/thinSolids"; // (freeze)
import type { SnowballGlue } from "../snowball";

interface FootSpec {
  /** impulse that takes it down (full topple) */
  need: number;
  /** a lesser hit that bends it (signs / heaters) */
  bend?: number;
  /** kicking it hurts when it doesn't move */
  heavy: boolean;
  /** poliisi interest when somebody saw */
  heat: number;
  /** collision height for the melee sweep (m) */
  h: number;
}
const FOOT: Partial<Record<KnockKind, FootSpec>> = {
  sledge: { need: 0.8, heavy: false, heat: 1, h: 0.5 },
  bin: { need: 2.0, heavy: false, heat: 2, h: 1.0 },
  snowman: { need: 2.0, heavy: false, heat: 3, h: 1.8 },
  heater: { need: 4.0, bend: 2.0, heavy: false, heat: 3, h: 2.3 },
  sign: { need: 4.5, bend: 2.0, heavy: true, heat: 4, h: 2.4 },
  fence: { need: 3.2, heavy: true, heat: 3, h: 1.2 },
  bench: { need: 4.5, heavy: true, heat: 3, h: 0.9 },
  rack: { need: 5.5, heavy: true, heat: 3, h: 1.3 },
  lamp: { need: Infinity, heavy: true, heat: 5, h: 5 },
};
/** yards / future kinds without a row: a middling prop */
const DEFAULT_SPEC: FootSpec = { need: 3.5, heavy: true, heat: 2, h: 1.2 };
export const footSpec = (k: KnockKind): FootSpec => FOOT[k] ?? DEFAULT_SPEC;

/** what a move does to a prop (independent of what it does to people: kicks are good at bins) */
const PROP_PUSH: Record<MoveId, number> = {
  jab: 1.1,
  cross: 1.4,
  hook: 1.9,
  haymaker: 2.6,
  shove: 2.8,
  lowkick: 2.2,
  pushkick: 3.4,
  dropkick: 5.2,
  stomp: 1.0,
};
const RUNUP = 0.5;
const isPunch = (m: string): boolean => m === "jab" || m === "cross" || m === "hook" || m === "haymaker" || m === "punch";

const POW: Partial<Record<KnockKind, string[]>> = {
  bench: ["CRACK!", "KRAK!"],
  bin: ["KOLINA!", "BONG!", "CLANG!"],
  snowman: ["POOF!", "FLUMPH!", "R.I.P. FROSTY"],
  sign: ["BOINNG!", "TWANG!"],
  rack: ["KLANG!", "SKI-SPLOSION!"],
  fence: ["SNAP!", "CRACK!"],
  sledge: ["BONK!", "WHEE!"],
  heater: ["PLINK!", "BOINK!"],
  lamp: ["KLONK!"],
};
const KID_CRY = ["Waaaah! My snowmaaan!", "*sobs* He had a NAME!", "ÄITIII! They broke Lumiukko!", "Why would you DO that?!"];
const OWNER_SHOUT = ["Hey! HEY! That took us all morning!", "Perkele! The kids built that!", "Are you serious?! Vandal!", "I've got your face on my phone!"];
const WITNESS = ["Hey!", "Oi! Leave that alone!", "Vandal!", "Seriously?", "I'm calling someone."];
const OUCH = [
  "OW. That {k} is bolted to Finland. Your foot files a complaint.",
  "You kick the {k}. The {k} wins. Your toes go quiet.",
  "THUNK. The {k} doesn't move. Your foot will remember this.",
];
const HEAD_LINE = ["The head rolls off. The body stands there, judging you.", "One punch, one headless snowman. Cold."];

const pick = <T>(a: readonly T[]): T => a[Math.floor(Math.random() * a.length)];
const NEAR: Knockable[] = [];
const HALF: Knockable[] = [];
const SM: Snowman[] = [];
const TGT: SweepTarget[] = [];

export interface FootKnockOptions {
  scene: THREE.Scene;
  world: World;
  npcs: NpcSystem;
  getState: () => SimState;
  commands: Command[];
  net: Net | null;
  avatar: Avatar;
  /** (snowball) the snowball glue, if any: we chain its balls.onHit */
  snowball?: SnowballGlue | null;
  /** (ride) the reindeer: gait and speed */
  ride?: { riding: boolean; gaitState(): { gait: string; v: number } } | null;
}

export class FootKnock {
  readonly snowmen: Snowmen;
  readonly relay: KnockNet | null;
  private seq = -1;
  /** an outside caller (fight2) uses meleeHitProps(): our strikeSeq watcher stands down */
  private external = false;
  /** applying a remote knock: don't relay it back */
  private applying = false;
  /** recent speed (the run-up), decays */
  private runV = 0;
  /** (freeze) the run-up as it was just before the swing: fight2's shove stops you dead before its impact frame */
  private peakV = 0;
  private peakT = -9;
  /** strain from other players' shoves (heavy props): id -> [amount, time] */
  private strain = new Map<number, [number, number]>();
  private sayT = 0;
  private hitCd = new Map<number, number>();
  /** sim effects to apply on the next fixed step */
  private pending: ((s: SimState) => void)[] = [];
  private known = new Set<number>();
  private time = 0;
  readonly stats = { melee: 0, run: 0, slide: 0, gallop: 0, snowball: 0, remote: 0, ouch: 0, heads: 0, strainSent: 0 };

  constructor(private o: FootKnockOptions) {
    this.relay = o.net ? new KnockNet(o.net) : null;
    this.snowmen = new Snowmen({ scene: o.scene, world: o.world, getState: o.getState, net: this.relay, busy: () => !!o.ride?.riding });
    if (this.relay) this.relay.onMsg = (id, d) => this.receive(id, d);
    // every local knock goes to the room
    const hook = (): boolean => {
      const pp = propPhysicsRegistry.current;
      if (!pp) return false;
      pp.knockListeners.push((id, _kind, dx, dz, speed, how) => {
        if (!this.applying && id >= 0) this.relay?.knock(id, dx, dz, speed, how);
      });
      return true;
    };
    if (!hook()) {
      const t = setInterval(() => hook() && clearInterval(t), 500);
    }
    // the rolling pose
    const prevToss = o.avatar.toss;
    o.avatar.toss = (t, mode) => this.snowmen.pose(t, mode) ?? prevToss?.(t, mode) ?? null;
    // snowballs
    const sb = o.snowball;
    if (sb) {
      const prev = sb.balls.onHit;
      sb.balls.onHit = (b, h) => {
        prev?.(b, h);
        try {
          if (b.mine && (h.kind === "prop" || h.kind === "wall")) this.snowballHit(b.big, b.vx, b.vz, h.x, h.y, h.z);
        } catch (e) {
          console.warn("knock: snowball", e);
        }
      };
    }
  }

  // ------------------------------------------------------------------ the one call for (fight2)

  /**
   * A melee move's live fist / foot volume reached `origin` going along `dir` (horizontal) and touched no body: knock
   * whatever prop is there. reach = how far ahead of origin the limb still sweeps (m), impulse = the blow's push
   * (m/s on a body of mass 1, incl. run-up), kind = the MoveId ("jab" … "dropkick") or a base kind ("punch",
   * "shove", "haymaker"). Returns true if a prop took it. Consequences (heat, lines, sore foot) included.
   */
  meleeHitProps(origin: { x: number; y?: number; z: number }, dir: { x: number; z: number }, reach: number, impulse: number, kind: string): boolean {
    this.external = true;
    const dl = Math.hypot(dir.x, dir.z) || 1;
    const ux = dir.x / dl,
      uz = dir.z / dl;
    const pp = propPhysicsRegistry.current;
    if (!pp) return false;
    // (freeze) the run-up as our own watcher measured it (the recent speed: a shove has already braked you by the impact frame)
    if (kind in PROP_PUSH) impulse = Math.max(impulse, PROP_PUSH[kind as MoveId] + Math.max(this.runV, this.peakV) * RUNUP);
    const tx = origin.x + ux * reach * 0.5,
      tz = origin.z + uz * reach * 0.5;
    const r = reach * 0.5 + 0.15;
    const sm = this.snowmen.near2(tx, tz, r, SM)[0];
    if (sm) return this.hitBuilt(sm, ux, uz, impulse, kind, true);
    let best: Knockable | null = null,
      bd = Infinity;
    for (const k of [...pp.near(tx, tz, r + 0.3, NEAR), ...pp.partial(tx, tz, r + 0.3, HALF)]) {
      const d = knockDist(k, tx, tz);
      if (d < r && d < bd) (bd = d), (best = k);
    }
    if (!best) return this.meleeNear(origin.x, origin.z, ux, uz, reach + 0.25, impulse, kind); // (freeze) as the old watcher: a prop right in front still takes it
    return this.hitProp(best, ux, uz, impulse, kind, true);
  }

  /** a prop / built snowman whose edge is within `reach` straight ahead (±0.35 m) */
  private meleeNear(x: number, z: number, fx: number, fz: number, reach: number, imp: number, move: string): boolean {
    const pp = propPhysicsRegistry.current;
    if (!pp) return false;
    for (let d = 0.3; d <= reach + 1e-6; d += 0.15) {
      const qx = x + fx * d,
        qz = z + fz * d;
      const c = this.snowmen.near2(qx, qz, 0.2, SM)[0];
      if (c) return this.hitBuilt(c, fx, fz, imp, move, true);
      for (const k of [...pp.near(qx, qz, 0.6, NEAR), ...pp.partial(qx, qz, 0.6, HALF)])
        if (knockDist(k, qx, qz) < 0.2) return this.hitProp(k, fx, fz, imp, move, true);
    }
    return false;
  }

  // ------------------------------------------------------------------ hits

  /** impulse on a world prop. local = our own doing (consequences + relay). True if it moved / broke. */
  hitProp(k: Knockable, ux: number, uz: number, impulse: number, kind: string, local: boolean): boolean {
    const pp = propPhysicsRegistry.current;
    if (!pp) return false;
    const now = this.time;
    if ((this.hitCd.get(k.id) ?? -9) > now - 0.25) return false;
    this.hitCd.set(k.id, now);
    const sp = footSpec(k.kind);
    const st = pp.stateOf(k.id);
    const kick = isKick(kind as MoveId);
    const spd = Math.max(2, Math.min(9, impulse * 1.3));
    let how: KnockHow | null = null;
    if (st === "headless") how = impulse >= 0.8 ? "collapse" : null;
    else if (st === "bent") how = impulse >= (sp.bend ?? 2) ? "collapse" : null;
    else if (st === "down") return false;
    else if (k.kind === "snowman") how = isPunch(kind) ? "head" : impulse >= sp.need ? "full" : impulse >= 1 ? "head" : null;
    else {
      const total = impulse + this.strainOf(k.id);
      if (total >= sp.need) how = "full";
      else if (sp.bend !== undefined && total >= sp.bend) how = "bend";
    }
    if (!how) {
      if (local && sp.heavy && kick && impulse < sp.need) this.ouch(k.kind);
      else if (local && sp.heavy && Number.isFinite(sp.need) && impulse >= 1.5) {
        // a wobble: maybe somebody else is pushing too
        this.relay?.send([5, k.id, Math.round(impulse * 10)]);
        this.stats.strainSent++;
        audio.play("thump", { x: k.x, y: k.y + 0.5, z: k.z }, { gain: 0.5, pitch: 0.8 });
        if (this.sayT <= 0) {
          this.sayT = 3;
          this.o.npcs.pow(k.kind === "bench" ? "*creak*" : "*wobble*", k.x, k.y + 1, k.z, false);
        }
      }
      return false;
    }
    let ok: boolean;
    if (how === "collapse") ok = pp.collapse(k.id, ux, uz, spd);
    else ok = pp.knock(k, ux, uz, spd, how);
    if (!ok) return false;
    this.strain.delete(k.id);
    if (local) this.consequences(k.kind, k.x, k.y, k.z, how, kind, true, spd);
    return true;
  }

  /** a player-built snowman */
  private hitBuilt(c: Snowman, ux: number, uz: number, impulse: number, kind: string, local: boolean): boolean {
    if (impulse < 0.8) return false;
    const keep = c.down === 0 && c.stage >= 3 && (isPunch(kind) || impulse < footSpec("snowman").need) ? 2 : 0;
    const spd = Math.max(2, Math.min(9, impulse * 1.3));
    const r = this.snowmen.knock(c, ux, uz, spd, keep, local);
    if (!r) return false;
    if (local) this.consequences("snowman", c.x, c.y, c.z, r === "head" ? "head" : "full", kind, c.owner !== 0, spd);
    return true;
  }

  private strainOf(id: number): number {
    const e = this.strain.get(id);
    if (!e) return 0;
    const age = this.time - e[1];
    if (age > 2.5) {
      this.strain.delete(id);
      return 0;
    }
    return e[0] * (1 - age / 2.5);
  }

  private ouch(kind: KnockKind): void {
    this.stats.ouch++;
    const name = kind === "rack" ? "ski rack" : kind === "lamp" ? "lamp post" : kind;
    const line = pick(OUCH).split("{k}").join(name);
    audio.play("thump", null, { bus: "ui", gain: 0.4, pitch: 0.6 });
    this.pending.push((s) => {
      s.stats.energy = Math.max(0, s.stats.energy - 2);
      const b = brawlState(s);
      b.dignity = Math.max(0, b.dignity - 1);
      toast(s, line, "bad");
    });
  }

  /** heat, lines, fun: only for what we did ourselves */
  private consequences(kind: KnockKind, x: number, y: number, z: number, how: KnockHow, by: string, others: boolean, spd: number): void {
    const n = this.o.npcs;
    n.pow(how === "head" ? "POP!" : pick(POW[kind] ?? ["THUD!"]), x, y + 1.2, z, spd > 6);
    audio.play(
      kind === "snowman" ? "land" : kind === "bin" || kind === "sign" || kind === "lamp" || kind === "heater" ? "clunk" : "thump",
      { x, y: y + 0.5, z },
      { gain: 0.8 },
    );
    if (how === "head") this.stats.heads++;
    // who saw it
    let kid: Body | null = null,
      adult: Body | null = null,
      seen = false;
    let kd = 26,
      ad = 22;
    for (const b of n.bodies) {
      if (!b.role || b.role === "driver") continue;
      if (b.kind !== "person" && b.kind !== "kid" && b.kind !== "patrol" && b.kind !== "bouncer") continue;
      const d = Math.hypot(b.x - x, b.z - z);
      if (d < 24) seen = true;
      if (b.kind === "kid" && d < kd) (kd = d), (kid = b);
      else if (b.kind !== "kid" && d < ad) (ad = d), (adult = b);
    }
    const sp = footSpec(kind);
    const snowy = kind === "snowman";
    if (this.sayT <= 0 && (kid || adult)) {
      this.sayT = 4;
      if (snowy && others && kid) n.say(pick(KID_CRY), kid.x, kid.y + kid.h + 0.4, kid.z);
      if (snowy && others && adult) n.say(pick(OWNER_SHOUT), adult.x, adult.y + adult.h + 0.4, adult.z);
      else if (!snowy && adult && seen) n.say(pick(WITNESS), adult.x, adult.y + adult.h + 0.4, adult.z);
    }
    const heat = seen && others ? sp.heat : 0;
    if (heat > 0) this.o.commands.push({ type: "crime", cmd: { a: "heat", amount: heat, reason: snowy ? "flattening a snowman" : "vandalism" } });
    const headLine = how === "head" && snowy && Math.random() < 0.5;
    this.pending.push((s) => {
      s.stats.fun += snowy ? 2 : 1;
      if (headLine) toast(s, pick(HEAD_LINE), "info");
    });
    void by;
  }

  // ------------------------------------------------------------------ snowballs

  private snowballHit(big: boolean, vx: number, vz: number, x: number, y: number, z: number): void {
    const v = Math.hypot(vx, vz) || 1;
    const ux = vx / v,
      uz = vz / v;
    const sm = this.snowmen.near2(x, z, 0.25, SM)[0];
    if (sm) {
      if (big && sm.down === 0 && sm.stage >= 3 && y > sm.y + this.snowmen.height(sm) * 0.7) {
        this.stats.snowball++;
        this.hitBuilt(sm, ux, uz, 1.2, "jab", true);
      }
      return;
    }
    const pp = propPhysicsRegistry.current;
    if (!pp) return;
    for (const k of pp.near(x, z, 0.35, NEAR)) {
      if (k.kind === "sledge") {
        this.stats.snowball++;
        this.hitProp(k, ux, uz, 1.5, "throw", true);
        return;
      }
      if (k.kind === "snowman" && big && y > k.y + 1.2) {
        this.stats.snowball++;
        this.hitProp(k, ux, uz, 1.2, "jab", true);
        return;
      }
    }
  }

  // ------------------------------------------------------------------ relay

  private receive(id: number, d: number[]): void {
    this.stats.remote++;
    if (d[0] === 1) {
      const pp = propPhysicsRegistry.current;
      const list = propsRegistry.current?.knockables();
      if (!pp || !list) return;
      this.applying = true;
      try {
        for (let i = 1; i + 2 < d.length; i += 3) {
          const k = list[d[i]];
          if (!k) continue;
          const [dx, dz] = dirOf(d[i + 1]);
          const spd = (d[i + 2] % 1000) / 10;
          const how = HOW_NAME[Math.floor(d[i + 2] / 1000)] ?? "full";
          if (how === "collapse") pp.collapse(k.id, dx, dz, spd);
          else pp.knock(k, dx, dz, spd, how);
        }
      } finally {
        this.applying = false;
      }
    } else if (d[0] === 5 && d.length >= 3) {
      const e = this.strain.get(d[1]);
      this.strain.set(d[1], [Math.min(6, (e ? this.strainOf(d[1]) : 0) + d[2] / 10), this.time]);
    } else this.snowmen.receive(id, d);
  }

  // ------------------------------------------------------------------ per step / per frame

  /** fixed step (main.ts, after the sim step) */
  tick(s: SimState, dt: number): void {
    this.time += dt;
    for (const f of this.pending.splice(0)) f(s);
    this.snowmen.tick(s, dt);
    const p = s.player;
    if (s.interior || p.mode === "inside") return;
    const v = Math.hypot(p.vx, p.vz);
    this.runV = Math.max(v, this.runV * Math.exp(-dt / 0.35));
    if (v >= this.peakV || this.time - this.peakT > 0.5) (this.peakV = v), (this.peakT = this.time); // (freeze) top speed of the last half second
    const downT = s.brawl?.downT ?? 0;
    // a reindeer at the gallop
    const ride = this.o.ride;
    if (ride?.riding) {
      const g = ride.gaitState();
      if (g.gait === "gallop" && g.v > 6.5) {
        const fx = -Math.sin(p.yaw),
          fz = -Math.cos(p.yaw);
        if (this.sweepAt(p.x + fx * 1.1, p.z + fz * 1.1, 0.7, fx, fz, g.v * 0.8, Infinity)) this.stats.gallop++;
      }
      return;
    }
    if (p.mode === "drive") {
      // built snowmen are not Knockables: our own car goes through them here (impacts.ts handles the rest)
      const car = currentVehicle(s);
      if (car && Math.abs(car.speed) > 2) {
        const cl = Math.hypot(car.vx, car.vz) || 1;
        for (const c of this.snowmen.near2(car.x, car.z, 1.6, SM)) this.hitBuilt(c, car.vx / cl, car.vz / cl, Math.abs(car.speed), "car", true);
      }
      return;
    }
    if (v < 1.5 && this.runV < 4.5) return;
    const sliding = p.mode === "crashed" || (p.mode === "ski" && (p.butt || v < 4.2));
    const ux = v > 0.1 ? p.vx / v : -Math.sin(p.yaw),
      uz = v > 0.1 ? p.vz / v : -Math.cos(p.yaw);
    if (sliding && downT <= 0 && v > 1.6) {
      if (this.sweepAt(p.x + ux * 0.35, p.z + uz * 0.35, 0.45, ux, uz, v * 0.9, 2.2)) {
        this.stats.slide++;
        p.vx *= 0.7;
        p.vz *= 0.7;
      }
    } else if (p.mode === "ski" && v >= 4.2) {
      // fast skiing into a built snowman (world props: src/drive/impacts.ts)
      for (const c of this.snowmen.near2(p.x + ux * 0.4, p.z + uz * 0.4, 0.4, SM)) this.hitBuilt(c, ux, uz, v * 0.8, "ski", true);
    } else if (p.mode === "walk" && downT <= 0 && this.runV >= 5) {
      // sprinting into light things (the prop's solid stopped us: use the recent speed and where we face)
      const fx = -Math.sin(p.yaw),
        fz = -Math.cos(p.yaw);
      if (this.sweepAt(p.x + fx * 0.4, p.z + fz * 0.4, 0.4, fx, fz, this.runV * 0.6, 2.2)) this.stats.run++;
    }
  }

  /** knock what's at (x, z) within r: props with need <= maxNeed (built snowmen always). */
  private sweepAt(x: number, z: number, r: number, ux: number, uz: number, impulse: number, maxNeed: number): boolean {
    const c = this.snowmen.near2(x, z, r, SM)[0];
    if (c) return this.hitBuilt(c, ux, uz, impulse, "tackle", true);
    const pp = propPhysicsRegistry.current;
    if (!pp) return false;
    for (const k of pp.near(x, z, r, NEAR)) {
      const sp = footSpec(k.kind);
      if (sp.need > maxNeed || !Number.isFinite(sp.need)) continue;
      if (this.hitProp(k, ux, uz, Math.max(impulse, sp.need), "tackle", true)) return true;
    }
    return false;
  }

  /** per frame (main.ts, after impacts.update) */
  frame(dt: number, paused: boolean): void {
    if (paused) return;
    this.sayT -= dt;
    const s = this.o.getState();
    this.watchStrikes(s);
    this.snowmen.frame(dt);
    this.relay?.flush();
    this.headlessSolids(s); // (freeze)
    // somebody new in the room: show them our snowmen
    const net = this.o.net;
    if (net && net.client.isOnline) {
      let fresh = false;
      for (const id of net.remotes.map.keys()) if (!this.known.has(id)) this.known.add(id), (fresh = true);
      if (fresh) this.snowmen.announceAll();
    }
  }

  /** (freeze) a beheaded village snowman's body still stands: keep it solid (its static obstacle went with the knock) */
  private headSig = "";
  private headlessSolids(s: SimState): void {
    const pp = propPhysicsRegistry.current;
    if (!pp) return;
    const p = s.player,
      sol: number[] = [];
    for (const k of pp.partial(p.x, p.z, 80, HALF))
      if (k.kind === "snowman" && pp.stateOf(k.id) === "headless") sol.push(k.x, k.z, Math.max(0.25, Math.min(0.6, k.r * 0.85)), 0, 0);
    const sig = sol.map((v) => v.toFixed(2)).join(",");
    if (sig === this.headSig) return;
    this.headSig = sig;
    setThinSolids("knock:headless", sol);
  }

  /** (temporary until fight2 calls meleeHitProps) a swing reached its impact frame: did the limb meet a prop? */
  private watchStrikes(s: SimState): void {
    const b = s.brawl;
    if (!b) return;
    if (this.seq < 0) this.seq = b.strikeSeq;
    if (b.strikeSeq === this.seq) return;
    this.seq = b.strikeSeq;
    if (this.external || b.strikeMiss) return;
    const p = s.player;
    if (s.interior || (p.mode !== "walk" && p.mode !== "ski")) return;
    if (s.crime?.weapon && !isKick(b.strikeMove ?? "jab")) return; // a weapon swing: (crime) resolves that
    const move: MoveId = b.strikeMove ?? DEFAULT_MOVE[b.strikeKind];
    const pp = propPhysicsRegistry.current;
    if (!pp) return;
    TGT.length = 0;
    // people first (BrawlGlue hits them): they block the prop behind them
    for (const q of this.o.npcs.bodies) {
      if (!q.role || q.role === "driver" || Math.abs(q.x - p.x) > 3 || Math.abs(q.z - p.z) > 3) continue;
      TGT.push({ x: q.x, y: q.y, z: q.z, r: Math.max(0.22, Math.min(0.45, q.r)), h: Math.max(0.8, q.h), ref: q });
    }
    const near = [...pp.near(p.x, p.z, 2.8, NEAR), ...pp.partial(p.x, p.z, 2.8, HALF)]; // beheaded / bent ones too
    for (const k of near) {
      // the closest point of the prop's centre line to us
      let cx = k.x,
        cz = k.z;
      if (k.hw > 0) {
        const c = Math.cos(k.yaw),
          sn = Math.sin(k.yaw);
        const t = Math.max(-k.hw, Math.min(k.hw, (p.x - k.x) * c - (p.z - k.z) * sn));
        cx = k.x + c * t;
        cz = k.z - sn * t;
      }
      TGT.push({ x: cx, y: k.y, z: cz, r: Math.max(0.2, k.r), h: footSpec(k.kind).h, ref: k });
    }
    for (const c of this.snowmen.near2(p.x, p.z, 2.8, SM)) TGT.push({ x: c.x, y: c.y, z: c.z, r: this.snowmen.radius(c), h: this.snowmen.height(c), ref: c });
    if (TGT.length === 0) return;
    const fx = -Math.sin(p.yaw),
      fz = -Math.cos(p.yaw);
    const run = move === "dropkick" ? Math.max(0, p.vx * fx + p.vz * fz) * (MOVES.dropkick.post + MOVES.dropkick.pre) + 0.5 : 0;
    const h = sweep(move, p.x, p.y, p.z, p.yaw, TGT, { slow: b.swing?.slow ?? 1, advance: MOVES[move].lunge * 0.05 + run });
    const imp = PROP_PUSH[move] + this.runV * RUNUP;
    if (!h) {
      // the drawn limb just missed (props are boxes and posts, not capsules): a prop right in front still takes it,
      // unless somebody stands in between
      const reach = reachOf(move) + 0.25 + run;
      for (const t of TGT) {
        if (near.includes(t.ref as Knockable) || this.snowmen.list.includes(t.ref as Snowman)) continue;
        const ahead = (t.x - p.x) * fx + (t.z - p.z) * fz;
        if (ahead > 0 && ahead < reach + t.r && Math.abs((t.x - p.x) * fz - (t.z - p.z) * fx) < t.r + 0.3) return;
      }
      if (this.meleeNear(p.x, p.z, fx, fz, reach, imp, move)) this.stats.melee++;
      return;
    }
    const ref = h.ref as Knockable | Snowman | Body;
    if (near.includes(ref as Knockable)) {
      if (this.hitProp(ref as Knockable, fx, fz, imp, move, true)) this.stats.melee++;
    } else if (this.snowmen.list.includes(ref as Snowman)) {
      if (this.hitBuilt(ref as Snowman, fx, fz, imp, move, true)) this.stats.melee++;
    }
  }
}
