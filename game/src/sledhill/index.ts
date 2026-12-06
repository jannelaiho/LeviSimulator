/**
 * (sled) The sled hill glue: builds the hill (src/sledhill/models.ts) and its people (npc.ts), and lets the player
 * take a toboggan or a snow tube from the rack, carry it anywhere, sit on it anywhere and ride it.
 *
 * Riding is sim mode "ski" with p.butt (so the HUD, the wire's F.seated, impacts with people / trees / remote players
 * and the crash tumble all work as for a butt-slide); src/sim/physics.ts stepSki hands the step to stepSled through
 * src/sledhill/simHook.ts. Spills use the existing crash() tumble; the sled slides on empty as a loose sled.
 *
 * Keys: E take (hold: a tube) / put back at the rack, sit down (carrying), get up / bail out (riding), pick up a loose
 * sled, sit behind another player on their toboggan. Riding: A/D lean (toboggan: weak steering by dragging a hand;
 * tube: only turns you round), S heels in (weak brake), W scoot when slow, Space lie back (toboggan) / spin (tube).
 * Q at the top: take a kid along (toboggan), then race a kid down the other lane. Q while carrying: put it down.
 *
 * Multiplayer: vcol SLED_TAG 0x600000 (wire.ts) in mode "ski" (riding) / "walk" (carrying); remotes draw the sled and
 * the seated pose through the remoteSled hook in src/net/remotes.ts. No worker change.
 */
import * as THREE from "three";
import type { Command, SimInput, SimState, SimWorld } from "../sim";
import { hourOfDay } from "../sim";
import { crash } from "../sim/physics";
import { flattened } from "../sim/impacts";
import type { World } from "../types";
import type { NpcSystem } from "../npc";
import type { Net } from "../net";
import type { Look, Pose } from "../npc/rig";
import { remoteSled } from "../net/remotes";
import { registerAction, PRIORITY, aimAt } from "../player/actions";
import { reportScore } from "../scores/report";
import { audio } from "../audio";
import { FENCE_E, FENCE_W, GATE_S, LANES, RACK, TRAP_S, YAW_DOWN, D, laneAt, onSite, sOf, toWorld, uOf, CARPET } from "./site";
import { angDiff, bounceSleds, newCtl, newEvents, newSled, SLED_R, stepSled, TOBOGGAN, TUBE, type Sled, type SledCtl, type SledKind } from "./physics";
import { HillView, SledPool, TOBOGGAN_COLORS, TUBE_COLORS, groundTilt, hillSolids } from "./models";
import { riderPose, towPose } from "./pose";
import { SledNpcs, hillLife, hillLit, type LooseSled, type Sledder } from "./npc";
import { sledFromWire, sledToWire } from "./wire";
import { BUMP_MAX, bumpPush, SLED_QID } from "./proto";
import { sledSim } from "./simHook";

export interface SledOptions {
  scene: THREE.Scene;
  world: World;
  simWorld: SimWorld;
  npcs: NpcSystem;
  net: Net;
  avatar: { emote: ((t: Pose, mode: string, time: number) => number | null) | null; root: THREE.Object3D };
  commands: Command[];
  getState: () => SimState;
  toast: (text: string, kind?: "info" | "good" | "bad") => void;
  /** something else has the player (a reindeer, a tour sled, a conga line…): no sitting down */
  busy: () => boolean;
}

interface Ride {
  sled: Sled;
  ctl: SledCtl;
  color: number;
  /** started at the top of a lane: the trap / run-out count for the boards */
  fromTop: boolean;
  trapped: boolean;
  kmh: number;
  t: number;
  moved: boolean;
  still: number;
  jumpWas: boolean;
  /** an NPC kid sitting behind */
  passenger: Sledder | null;
  /** we sit behind this remote player (their toboggan); our own sled stays where it was */
  behind: number | null;
  behindT: number;
  /** held at the gate until the race starts */
  hold: boolean;
  /** W was already held when the hold started (a push needs a fresh press) */
  jumpHold: boolean;
  piste: number;
}

interface Carry {
  sled: Sled;
  color: number;
  /** towed toboggan: where it trails */
  tx: number;
  tz: number;
}

interface Race {
  kid: Sledder;
  lane: number;
  t: number;
  go: boolean;
  mine: number;
  theirs: number;
  done: boolean;
  falseStart: boolean;
}

interface RemoteSled {
  spin: number;
  tx: number;
  tz: number;
  seen: number;
  sled: Sled;
}

const PATROL = [
  "SKI PATROL: 'Sledges on a piste? €20, and walk it back up.'",
  "SKI PATROL: 'This is a ski run, not a toboggan run. €20.'",
  "SKI PATROL: 'Sir. SIR. That is a snow tube. On a red. €20.'",
];
const SKIER_MAD = [
  "Get that thing off the piste!",
  "Sledge hill's over THERE!",
  "Are you kidding me?!",
  "Ski patrol!! SKI PATROL!",
  "Nearly took my legs out!",
];
const BAIL = ["You bail out. The sled carries on without you.", "You roll off. Your sled goes on to have a better day than you.", "Abandon ship!"];
const SPILL_LINE: Record<string, string[]> = {
  slide: ["Too much lean. Over you go, sled on top.", "The sled went sideways. So did you."],
  landing: ["Big air, small landing. FLUMP.", "That kicker had other plans for your spine."],
  hit: ["BONK. The fence wins.", "Straight into it. The sled stops. You don't."],
  bank: ["Into the snow bank, face first. Soft, at least.", "The snow bank eats you whole."],
  person: ["Pile-up!", "Sled meets sled. Everyone loses."],
};
const NAMES = ["toboggan", "snow tube"] as const;
const HINT_KEY = "levi.sled.hint";
const POS = new THREE.Vector3();
const EV = newEvents();
const NEAR: Sledder[] = [];
const pick = <T>(a: readonly T[]): T => a[Math.floor(Math.random() * a.length)];
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
/** a bump with the same player within this many seconds is the same bump (both clients can see it) */
const BUMP_SAME_S = 0.6;
const colorOf = (kind: SledKind, i: number): THREE.Color => (kind === TUBE ? TUBE_COLORS[i % TUBE_COLORS.length] : TOBOGGAN_COLORS[i % TOBOGGAN_COLORS.length]);

export class SledHill {
  readonly hill: HillView;
  readonly pool = new SledPool();
  readonly npc: SledNpcs;
  ride: Ride | null = null;
  carry: Carry | null = null;
  private race: Race | null = null;
  private remotes = new Map<number, RemoteSled>();
  private time = 0;
  /** player id -> this.time of the last bounce with their sled (ours or reported by them) */
  private bumpT = new Map<number, number>();
  /** a bump another player's client reported: applied in the next step */
  private bumpIn: { dvx: number; dvz: number } | null = null;
  private patrolWarned = -999;
  private pisteT = 0;
  private skierT = 0;
  private lastSpeedShown = -99;
  private sayT = 0;
  /** counters for tests */
  readonly stats = {
    takes: 0,
    rides: 0,
    spills: 0,
    pileups: 0,
    lastKmh: 0,
    lastDist: 0,
    bestKmh: 0,
    bestDist: 0,
    fines: 0,
    warns: 0,
    remoteBounces: 0,
    bumpsHeard: 0,
    bumpsIn: 0,
    npcHits: 0,
    races: 0,
    raceResult: "",
    passengers: 0,
    behindRides: 0,
    lastSpill: "",
  };

  constructor(private o: SledOptions) {
    this.hill = new HillView(o.world);
    o.scene.add(this.hill.group, this.pool.group);
    for (const b of hillSolids())
      (o.world as World & { placement?: { addBox(x: number, z: number, hw: number, hd: number, yaw: number): void } }).placement?.addBox(
        b.x,
        b.z,
        b.hw,
        b.hd,
        b.yaw,
      );
    this.npc = new SledNpcs(o.world, o.npcs, this.pool);
    o.npcs.extras.push(this.npc.update);
    this.npc.hooks.onTrap = (kmh, who) => {
      if (this.time - this.lastSpeedShown > 2.5) this.hill.showSpeed(kmh, who);
    };
    this.npc.hooks.onRaceTime = (s, t) => {
      const r = this.race;
      if (r && r.kid === s) r.theirs = t;
    };
    sledSim.step = (s, inp, w, dt) => this.step(s, inp, w, dt);
    this.registerActions();
    o.net.sledBits = () => this.wireBits();
    const prevEm = o.avatar.emote;
    o.avatar.emote = (t, mode, time) => {
      const r = this.ride;
      const s = o.getState();
      if (r && mode === "ski" && s.player.butt) {
        const b = r.sled;
        riderPose(t, {
          kind: r.behind != null ? TOBOGGAN : b.kind,
          speed: s.player.speed,
          lean: r.ctl.lean,
          brake: r.ctl.brake,
          flat: r.ctl.flat,
          back: r.behind != null,
          time,
          seed: 0.4,
          spin: b.kind === TUBE && r.behind == null ? angDiff(b.heading, b.spin) : 0,
        });
        return b.kind === TUBE ? 1000 : 14; // a tube's spin wraps: no smoothing across the wrap
      }
      const em = prevEm?.(t, mode, time) ?? null;
      if (this.carry && mode === "walk" && em == null) towPose(t, this.carry.sled.kind);
      return em;
    };
    remoteSled.pose = (id, smp, mode, down, tp, y, time, dt) => this.remotePose(id, smp, mode, down, tp, y, time, dt);
    // sled bumps reported by the player who bounced off us (see remoteContacts)
    const prevQ = o.net.onQuest;
    o.net.onQuest = (id, nick, op, qid, data) => {
      if (qid === SLED_QID) {
        if (op === "mark") this.bumpFrom(id, data);
      } else prevQ?.(id, nick, op, qid, data);
    };
  }

  /** player `from` bounced off our sled on their screen: we take the other half of it, unless we felt it already */
  private bumpFrom(from: number, data: unknown[]): void {
    const r = this.ride;
    if (data[0] !== this.o.net.selfId || !r || r.behind != null) return;
    // an old server relays this unchecked: only a sled we can see riding right next to ours can push us
    const rp = this.o.net.remotes.map.get(from);
    const push = bumpPush(
      rp?.visible ? rp.cur : null,
      rp?.velocityX ?? 0,
      rp?.velocityZ ?? 0,
      rp?.delay ?? 0,
      r.sled.x,
      r.sled.z,
      r.sled.vx,
      r.sled.vz,
      r.sled.kind,
      data[1],
      data[2],
    );
    if (!push) return;
    this.stats.bumpsHeard++;
    const last = this.bumpT.get(from);
    this.bumpT.set(from, this.time);
    if (last !== undefined && this.time - last < BUMP_SAME_S) return;
    this.bumpIn = push;
  }

  get riding(): boolean {
    return !!this.ride;
  }

  // ---------------------------------------------------------------- actions
  private nearRack(s: SimState, r = 3.2): boolean {
    const p = toWorld(RACK.s, RACK.u);
    return Math.hypot(s.player.x - p.x, s.player.z - p.z) < r;
  }
  private looseNear(s: SimState): LooseSled | null {
    let best: LooseSled | null = null,
      bd = 1.8;
    for (const l of this.npc.loose) {
      if (l.owner) continue;
      if (Math.hypot(l.sled.vx, l.sled.vz) > 1.2) continue;
      const d = Math.hypot(l.sled.x - s.player.x, l.sled.z - s.player.z);
      if (d < bd) (bd = d), (best = l);
    }
    return best;
  }
  private driverNear(s: SimState): { id: number; nick: string; x: number; z: number } | null {
    const net = this.o.net;
    for (const [id, r] of net.remotes.map) {
      const c = r.cur;
      if (!r.visible || !c || c.interior || c.mode !== "ski") continue;
      const w = sledFromWire(c.vcol);
      if (!w || w.kind !== TOBOGGAN || w.passenger || w.carry || c.speed > 1.2) continue;
      if (Math.hypot(c.x - s.player.x, c.z - s.player.z) > 2.4) continue;
      // nobody behind them yet
      let taken = false;
      for (const q of net.remotes.map.values()) {
        const qw = q.cur ? sledFromWire(q.cur.vcol) : null;
        if (qw?.passenger && qw.driver === id) taken = true;
      }
      if (!taken) return { id, nick: r.nick, x: c.x, z: c.z };
    }
    return null;
  }
  private canSit(s: SimState): boolean {
    const p = s.player;
    return p.mode === "walk" && !s.interior && !s.blackout && !this.o.busy() && !(s.brawl && s.brawl.downT > 0) && !p.bench;
  }

  private registerActions(): void {
    const rackAt = () => toWorld(RACK.s, RACK.u);
    registerAction({
      id: "sled:take",
      priority: PRIORITY.vehicle - 40,
      label: (s) => (this.canSit(s) && !this.carry && !this.ride && this.nearRack(s) ? "Take a toboggan" : null),
      holdLabel: (s) => (this.canSit(s) && !this.carry && !this.ride && this.nearRack(s) ? "Take a snow tube" : null),
      at: () => rackAt(),
      run: (s) => this.take(s, TOBOGGAN),
      hold: (s) => void this.take(s, TUBE),
    });
    registerAction({
      id: "sled:return",
      priority: PRIORITY.vehicle - 35,
      label: (s) => (this.carry && s.player.mode === "walk" && this.nearRack(s) ? `Put the ${NAMES[this.carry.sled.kind]} back` : null),
      at: () => rackAt(),
      run: () => {
        if (!this.carry) return false;
        this.carry = null;
        audio.play("clunk", this.o.getState().player, { gain: 0.5 });
      },
    });
    registerAction({
      id: "sled:pickup",
      priority: PRIORITY.pickUp - 60,
      label: (s) => {
        if (!this.canSit(s) || this.carry || this.ride) return null;
        const l = this.looseNear(s);
        return l ? `Pick up the ${NAMES[l.sled.kind]}` : null;
      },
      aim: (s) => {
        const l = this.looseNear(s);
        return l ? aimAt(s.player.x, s.player.z, s.player.yaw, l.sled.x, l.sled.z) : 0;
      },
      at: (s) => {
        const l = this.looseNear(s);
        return l ? { x: l.sled.x, z: l.sled.z } : null;
      },
      run: (s) => {
        const l = this.looseNear(s);
        if (!l) return false;
        this.npc.removeLoose(l);
        const col = Math.max(0, (l.sled.kind === TUBE ? TUBE_COLORS : TOBOGGAN_COLORS).indexOf(l.color));
        l.sled.vx = l.sled.vz = l.sled.vy = 0;
        this.carry = { sled: l.sled, color: col, tx: s.player.x, tz: s.player.z };
      },
    });
    // sit on the sled you carry: anywhere (on the hill it beats talking to the kids queueing)
    for (const onHill of [true, false])
      registerAction({
        id: onHill ? "sled:sit-hill" : "sled:sit",
        priority: onHill ? PRIORITY.talk + 5 : PRIORITY.lift - 50,
        label: (s) => {
          if (!this.carry || !this.canSit(s)) return null;
          if (onSite(s.player.x, s.player.z) !== onHill) return null;
          return `Sit on the ${NAMES[this.carry.sled.kind]}`;
        },
        run: (s) => this.sit(s),
      });
    registerAction({
      id: "sled:behind",
      priority: PRIORITY.vehicle - 20,
      focus: "mobile",
      label: (s) => {
        if (!this.canSit(s) || this.ride) return null;
        const d = this.driverNear(s);
        return d ? `Sit behind ${d.nick}` : null;
      },
      aim: (s) => {
        const d = this.driverNear(s);
        return d ? aimAt(s.player.x, s.player.z, s.player.yaw, d.x, d.z) : 0;
      },
      run: (s) => {
        const d = this.driverNear(s);
        if (!d) return false;
        this.sitBehind(s, d.id);
      },
    });
    registerAction({
      id: "sled:off",
      priority: PRIORITY.seat + 4,
      label: (s) => (this.ride && s.player.mode === "ski" ? (s.player.speed > 3 ? "Bail out" : "Get up") : null),
      run: (s) => {
        if (!this.ride) return false;
        this.getOff(s);
      },
    });
    // Q: put it down (carrying) / take a kid along, race a kid (at the top) / otherwise get up
    registerAction({
      id: "sled:drop",
      key: "Q",
      priority: PRIORITY.skis + 15,
      label: (s) => (this.carry && s.player.mode === "walk" ? `Put the ${NAMES[this.carry.sled.kind]} down` : null),
      run: (s) => {
        if (!this.carry) return false;
        this.dropCarry(s);
      },
    });
    registerAction({
      id: "sled:q",
      key: "Q",
      priority: PRIORITY.skis + 20,
      label: (s) => {
        const r = this.ride;
        if (!r || s.player.mode !== "ski") return null;
        const kid = this.kidNear(s);
        if (kid) return `Take ${kid.name || "the kid"} along`;
        if (this.raceLane(s) >= 0) return "Race a kid down";
        return "";
      },
      run: (s) => {
        const r = this.ride;
        if (!r) return false;
        const kid = this.kidNear(s);
        if (kid) {
          this.npc.takePassenger(kid);
          r.passenger = kid;
          this.stats.passengers++;
          this.sayAt(kid.name ? `${kid.name}: YESSS!` : "YESSS!", kid.x, kid.z, 1.6);
          return;
        }
        const lane = this.raceLane(s);
        if (lane >= 0) return void this.startRace(s, lane);
        this.getOff(s);
      },
    });
  }

  private kidNear(s: SimState): Sledder | null {
    const r = this.ride;
    if (!r || r.passenger || r.behind != null || r.sled.kind !== TOBOGGAN || s.player.speed > 0.6 || this.race) return null;
    if (!onSite(s.player.x, s.player.z) || sOf(s.player.x, s.player.z) > GATE_S + 6) return null;
    const k = this.npc.hitchhiker(s.player.x, s.player.z, 4.5, true); // (freeze) the nearest kid, not the nearest person
    return k && k.kid && !k.race ? k : null;
  }
  private raceLane(s: SimState): number {
    const r = this.ride;
    if (!r || r.behind != null || this.race || s.player.speed > 0.6) return -1;
    const ss = sOf(s.player.x, s.player.z),
      u = uOf(s.player.x, s.player.z);
    if (ss < GATE_S - 4 || ss > GATE_S + 3) return -1;
    return laneAt(ss, u);
  }

  private take(s: SimState, kind: SledKind): boolean | void {
    if (!this.canSit(s) || this.carry || this.ride) return false;
    const col = Math.floor(Math.random() * (kind === TUBE ? TUBE_COLORS.length : TOBOGGAN_COLORS.length)) % 8;
    this.carry = { sled: newSled(kind, s.player.x, s.player.y, s.player.z, s.player.yaw), color: col, tx: s.player.x, tz: s.player.z };
    this.stats.takes++;
    audio.play("clunk", s.player, { gain: 0.4 });
    try {
      if (!localStorage.getItem(HINT_KEY)) {
        localStorage.setItem(HINT_KEY, "1");
        this.o.toast(
          kind === TUBE
            ? "Snow tube: E sit down · W push off · it steers itself · Space spin · E get up"
            : "Toboggan: E sit down · W push off · A/D lean · S heels in · Space lie back · E get up",
          "info",
        );
      }
    } catch {
      /* private mode */
    }
  }

  private dropCarry(s: SimState): void {
    const c = this.carry;
    if (!c) return;
    this.carry = null;
    const p = s.player;
    const sl = c.sled;
    if (sl.kind === TOBOGGAN) {
      sl.x = c.tx;
      sl.z = c.tz;
    } else {
      sl.x = p.x + Math.cos(p.yaw) * 0.7;
      sl.z = p.z - Math.sin(p.yaw) * 0.7;
    }
    sl.y = this.o.world.heightAt(sl.x, sl.z);
    sl.vx = sl.vz = sl.vy = 0;
    sl.grounded = true;
    this.npc.addLoose(sl, colorOf(sl.kind, c.color), true);
  }

  private newRide(sl: Sled, color: number): Ride {
    // a bump that came in as the last ride ended (a spill, Q, a teleport) belongs to that ride
    this.bumpIn = null;
    return {
      sled: sl,
      ctl: newCtl(),
      color,
      fromTop: false,
      trapped: false,
      kmh: 0,
      t: 0,
      moved: false,
      still: 0,
      jumpWas: false,
      passenger: null,
      behind: null,
      behindT: 0,
      hold: false,
      jumpHold: false,
      piste: 0,
    };
  }

  private sit(s: SimState): boolean | void {
    const c = this.carry;
    if (!c || !this.canSit(s)) return false;
    const p = s.player;
    this.carry = null;
    const sl = c.sled;
    const ss = sOf(p.x, p.z),
      u = uOf(p.x, p.z);
    const atTop = ss > GATE_S - 5 && ss < GATE_S + 4 && laneAt(ss, u) >= 0;
    sl.x = p.x;
    sl.z = p.z;
    sl.y = this.o.world.heightAt(p.x, p.z);
    sl.vx = sl.vz = sl.vy = 0;
    sl.grounded = true;
    sl.air = 0;
    sl.spinRate = 0;
    // face down the hill (the lanes), else the fall line here, else where you look
    let yaw = p.yaw;
    if (atTop) yaw = YAW_DOWN;
    else {
      this.o.world.normalAt(p.x, p.z, POS);
      if (Math.hypot(POS.x, POS.z) > 0.05) yaw = Math.atan2(-POS.x, -POS.z);
    }
    sl.heading = yaw;
    sl.spin = yaw;
    const r = this.newRide(sl, c.color);
    r.fromTop = atTop;
    r.hold = atTop; // heels in at the gate: W pushes off
    this.ride = r;
    p.mode = "ski";
    p.butt = true;
    p.buttMoved = false;
    p.buttStill = 0;
    p.steer = 0;
    p.vx = p.vy = p.vz = 0;
    p.yaw = yaw;
    p.speed = 0;
    this.stats.rides++;
    audio.play("scrape", p, { gain: 0.4 });
  }

  private sitBehind(s: SimState, id: number): void {
    const p = s.player;
    if (this.carry) this.dropCarry(s);
    const r = this.newRide(newSled(TOBOGGAN, p.x, p.y, p.z, p.yaw), 0);
    r.behind = id;
    this.ride = r;
    p.mode = "ski";
    p.butt = true;
    p.buttMoved = false;
    p.buttStill = 0;
    p.vx = p.vy = p.vz = 0;
    this.stats.behindRides++;
  }

  /** E / Q while riding: get up (slow) or bail out (fast) */
  private getOff(s: SimState): void {
    const r = this.ride;
    if (!r) return;
    const p = s.player;
    if (r.behind != null) {
      this.ride = null;
      if (p.speed > 3) crash(s, "You let go and roll off the back. Graceful.");
      else this.standUp(s, false);
      return;
    }
    if (p.speed > 3) {
      this.spillPlayer(s, pick(BAIL), "bail", 0.55);
      return;
    }
    this.finish(s, true);
    this.standUp(s, true);
  }

  private standUp(s: SimState, keep: boolean): void {
    const p = s.player;
    const r = this.ride;
    if (r && keep && r.behind == null) {
      r.sled.vx = r.sled.vz = r.sled.vy = 0;
      this.carry = { sled: r.sled, color: r.color, tx: p.x + D.x * 1.2, tz: p.z + D.z * 1.2 };
    }
    if (r?.passenger) this.npc.dropPassenger(r.passenger, 0, 0, false);
    this.ride = null;
    p.mode = "walk";
    p.butt = false;
    p.buttStill = 0;
    p.vx = p.vy = p.vz = 0;
  }

  /** the ride is over: the run-out distance for the board (clean stops only) */
  private finish(s: SimState, clean: boolean): void {
    const r = this.ride;
    if (!r || !r.trapped || !clean) return;
    const d = sOf(s.player.x, s.player.z) - TRAP_S;
    if (d < 1) return;
    this.stats.lastDist = d;
    this.stats.bestDist = Math.max(this.stats.bestDist, d);
    reportScore("sled.dist", Math.round(d * 10) / 10, NAMES[r.sled.kind]);
    this.o.toast(`Run-out: ${d.toFixed(1)} m${r.passenger ? " (two-up)" : ""}.`, "info");
  }

  /** off the sled: the sim's tumble, the sled slides on by itself */
  private spillPlayer(s: SimState, line: string, why: string, keep = 0.75): void {
    const r = this.ride;
    if (!r) return;
    const p = s.player;
    const b = r.sled;
    this.stats.spills++;
    this.stats.lastSpill = why;
    crash(s, line);
    p.vx = b.vx * keep;
    p.vz = b.vz * keep;
    p.vy = Math.max(p.vy, 1.2);
    this.release(s, true);
    audio.play("tumble", p, { gain: 0.8 });
  }

  /** the ride ended in a crash (ours, or impacts'): sled goes loose with its speed, the passenger flies too */
  private release(s: SimState, thrown: boolean): void {
    const r = this.ride;
    if (!r) return;
    this.ride = null;
    if (this.race && !this.race.done && this.race.mine < 0) this.race.mine = -2;
    if (r.behind != null) return;
    const b = r.sled;
    b.grounded = true;
    b.y = this.o.world.heightAt(b.x, b.z);
    this.npc.addLoose(b, colorOf(b.kind, r.color), true);
    if (r.passenger) this.npc.dropPassenger(r.passenger, b.vx * 0.7, b.vz * 0.7, thrown);
    void s;
  }

  // ---------------------------------------------------------------- the sim step (stepSki hook)
  private step(s: SimState, inp: SimInput, w: SimWorld, dt: number): boolean {
    const r = this.ride;
    const p = s.player;
    if (!r) return false;
    if (r.behind != null) return this.stepBehind(s, r, w, dt);
    const b = r.sled;
    // impacts may have nudged the player since the last step
    b.x = p.x;
    b.z = p.z;
    b.vx = p.vx;
    b.vz = p.vz;
    const c = r.ctl;
    c.lean = clamp(inp.right, -1, 1);
    c.brake = inp.forward < -0.1 ? clamp(-inp.forward, 0, 1) : 0;
    c.push = inp.forward > 0.1 ? clamp(inp.forward, 0, 1) : 0;
    const jump = !!(inp.jump || inp.jumpHeld);
    c.flat = b.kind === TOBOGGAN && jump;
    if (b.kind === TUBE && jump && !r.jumpWas) b.spinRate += (b.spinRate >= 0 ? 1 : -1) * 3.2;
    r.jumpWas = jump;
    c.load = r.passenger ? 1.45 : 1;
    if (r.hold) {
      // at the top: heels dug in until you push off (W), or until GO in a race
      if (c.push > 0.3 && !r.jumpHold) {
        if (this.race && !this.race.go) this.falseStart();
        else if (!this.race) r.hold = false;
      }
      b.vx = b.vz = b.vy = 0;
      b.spinRate *= 0.9;
    }
    r.jumpHold = c.push > 0.3;
    if (!r.hold) stepSled(b, c, w, dt, EV);
    else {
      EV.spill = EV.hit = EV.landed = 0;
      b.y = this.o.world.heightAt(b.x, b.z);
    }
    p.x = b.x;
    p.y = b.y;
    p.z = b.z;
    p.vx = b.vx;
    p.vy = b.vy;
    p.vz = b.vz;
    p.yaw = b.heading;
    p.grounded = b.grounded;
    p.steer = c.lean;
    p.plough = c.brake > 0.3;
    p.tuck = false;
    p.pisteId = w.pisteAt(p.x, p.z)?.id ?? null;
    p.onRoad = w.isOnRoad(p.x, p.z);
    const v = Math.hypot(b.vx, b.vz);
    p.speed = Math.hypot(b.vx, b.vy, b.vz);
    s.record.topSpeed = Math.max(s.record.topSpeed, p.speed);
    if (v > 5) s.stats.fun += v * 0.012 * dt;
    r.t += dt;
    if (EV.hit > 2.5) audio.play(b.kind === TUBE ? "thump" : "clunk", p, { gain: clamp(EV.hit / 8, 0.2, 0.9) });
    if (EV.landed > 2) audio.play("thump", p, { gain: clamp(EV.landed / 6, 0.2, 0.8) });
    if (EV.spill > 0) {
      this.spillPlayer(s, pick(SPILL_LINE[EV.spillWhy] ?? SPILL_LINE.hit), EV.spillWhy);
      return true;
    }
    // stopped after a run: stand up with the sled (not while sitting at the top making up your mind)
    if (v > 2.5) r.moved = true;
    r.still = v < 0.3 && b.grounded ? r.still + dt : 0;
    if (r.moved && r.still > 1.4 && !r.hold) {
      this.finish(s, true);
      this.standUp(s, true);
    }
    return true;
  }

  /** sitting behind a remote player: pinned behind them; thrown off when they crash */
  private stepBehind(s: SimState, r: Ride, w: SimWorld, dt: number): boolean {
    const p = s.player;
    const rp = this.o.net.remotes.map.get(r.behind!);
    const c = rp?.cur;
    const code = c && c.mode === "ski" ? sledFromWire(c.vcol) : null;
    r.behindT += dt;
    if (!c || !code || code.passenger || code.carry) {
      const vx = p.vx,
        vz = p.vz;
      this.ride = null;
      if (c?.mode === "crashed" || Math.hypot(vx, vz) > 3) {
        crash(s, c?.mode === "crashed" ? "Your driver crashed. So did you." : "Your driver's gone. You roll off.");
        p.vx = vx * 0.8;
        p.vz = vz * 0.8;
      } else this.standUp(s, false);
      return true;
    }
    const fx = -Math.sin(c.yaw),
      fz = -Math.cos(c.yaw);
    const nx = c.x - fx * 0.62,
      nz = c.z - fz * 0.62;
    const k = Math.min(1, dt * 20);
    const ox = p.x,
      oz = p.z;
    p.x += (nx - p.x) * k;
    p.z += (nz - p.z) * k;
    p.y = w.heightAt(p.x, p.z);
    p.vx = (p.x - ox) / dt;
    p.vz = (p.z - oz) / dt;
    p.vy = 0;
    p.yaw = c.yaw;
    p.grounded = true;
    p.speed = Math.hypot(p.vx, p.vz);
    p.steer = 0;
    p.pisteId = w.pisteAt(p.x, p.z)?.id ?? null;
    if (p.speed > 5) s.stats.fun += p.speed * 0.012 * dt;
    return true;
  }

  private falseStart(): void {
    const rc = this.race;
    if (!rc || rc.go) return;
    rc.falseStart = true;
    rc.go = true;
    rc.t = 0;
    if (this.ride) this.ride.hold = false;
    this.npc.go(rc.kid);
    this.o.toast("False start! The kid goes anyway. Shameless.", "bad");
  }

  private startRace(s: SimState, lane: number): void {
    const other = lane === 0 ? 1 : 0;
    const c = this.npc.ctx;
    if (!c || !this.ride) return;
    const kid = this.npc.racer(other, c);
    if (!kid) return void this.o.toast("No kids free to race right now.", "info");
    this.race = { kid, lane, t: -3, go: false, mine: -1, theirs: -1, done: false, falseStart: false };
    this.ride.hold = true;
    this.ride.fromTop = true;
    this.stats.races++;
    this.sayAt(`${kid.name}: You're going DOWN!`, kid.x, kid.z, 1.5);
    this.o.toast("Race! 3…", "info");
    void s;
  }

  private tickRace(s: SimState, dt: number): void {
    const rc = this.race;
    if (!rc) return;
    const prevT = rc.t;
    rc.t += dt;
    if (!rc.go) {
      if (prevT < -2 && rc.t >= -2) this.o.toast("2…", "info");
      if (prevT < -1 && rc.t >= -1) this.o.toast("1…", "info");
      if (rc.t >= 0) {
        rc.go = true;
        rc.t = 0;
        if (this.ride) this.ride.hold = false;
        this.npc.go(rc.kid);
        this.o.toast("GO!", "good");
        audio.play("cheer", s.player, { gain: 0.5 });
      }
      return;
    }
    const kidOut = !rc.kid.on || (rc.kid.race !== null && rc.kid.race.done === false && rc.kid.st !== "ride" && rc.t > 2);
    const mineDone = rc.mine >= 0 || rc.mine === -2 || (!this.ride && rc.mine === -1);
    const theirsDone = rc.theirs >= 0 || kidOut;
    if ((mineDone && theirsDone) || rc.t > 40) {
      rc.done = true;
      this.race = null;
      const me = rc.mine >= 0 ? rc.mine : Infinity,
        them = rc.theirs >= 0 ? rc.theirs : Infinity;
      let res: string;
      if (me === Infinity && them === Infinity) res = "Nobody finished. A draw, of sorts.";
      else if (me < them && !rc.falseStart)
        res = `You win! ${me.toFixed(2)} s vs ${them === Infinity ? "a spill" : them.toFixed(2) + " s"}. ${rc.kid.name} demands a rematch.`;
      else if (me < them) res = `First down, but you jumped the start. ${rc.kid.name} is telling everyone.`;
      else res = `${rc.kid.name} wins: ${them.toFixed(2)} s vs ${me === Infinity ? "your spill" : me.toFixed(2) + " s"}. Beaten by a seven-year-old.`;
      this.stats.raceResult = res;
      this.o.toast(res, me < them && !rc.falseStart ? "good" : "info");
      if (rc.kid.race) rc.kid.race = null;
    }
  }

  // ---------------------------------------------------------------- after the sim step
  tick(s: SimState, dt: number): void {
    this.time += dt;
    this.sayT -= dt;
    const p = s.player;
    let r = this.ride;
    sledSim.riding = !!r;
    sledSim.label = r
      ? r.behind != null
        ? "Two-up (passenger)"
        : r.sled.kind === TUBE
          ? "Tubing"
          : r.passenger
            ? "Tobogganing, two-up"
            : "Tobogganing"
      : null;
    // the ride ended elsewhere: a crash from impacts (person, tree, remote), Q skis-off, a teleport…
    if (r && !(p.mode === "ski" && p.butt)) {
      if (p.mode === "crashed") {
        this.stats.spills++;
        this.stats.lastSpill = "impact";
        this.release(s, true);
      } else if (p.mode === "walk" && r.behind == null) {
        this.ride = null;
        r.sled.vx = r.sled.vz = 0;
        this.carry = { sled: r.sled, color: r.color, tx: p.x, tz: p.z };
        if (r.passenger) this.npc.dropPassenger(r.passenger, 0, 0, false);
      } else this.release(s, false);
      r = null;
    }
    // carrying: only on foot; skis on / a car / a door leaves it on the ground
    if (this.carry && (p.mode !== "walk" || s.interior)) this.dropCarry(s);
    // the magic carpet carries walkers up
    if (p.mode === "walk" && !s.interior) {
      const ss = sOf(p.x, p.z),
        u = uOf(p.x, p.z);
      if (ss > CARPET.s1 && ss < CARPET.s0 && Math.abs(u - CARPET.u) < CARPET.hw && hillLife(hourOfDay(s)) > 0) {
        p.x -= D.x * CARPET.speed * dt;
        p.z -= D.z * CARPET.speed * dt;
        p.y = Math.max(p.y, this.o.world.heightAt(p.x, p.z));
      }
    }
    this.npc.player.x = p.x;
    this.npc.player.z = p.z;
    this.npc.player.riding = !!r;
    this.npc.player.onLane = r ? laneAt(sOf(p.x, p.z), uOf(p.x, p.z)) : -1;
    if (r) {
      this.trap(s, r);
      if (r.behind == null) {
        this.npcContacts(s, r);
        this.remoteContacts(s, r);
      }
      this.pisteRules(s, r, dt);
    } else if (p.mode === "walk" && !s.interior) this.walkerHits(s);
    this.tickRace(s, dt);
  }

  private trap(s: SimState, r: Ride): void {
    const p = s.player;
    const ss = sOf(p.x, p.z),
      u = uOf(p.x, p.z);
    if (r.trapped || ss < TRAP_S || ss > TRAP_S + 4 || u < FENCE_W - 2 || u > FENCE_E + 2) return;
    r.trapped = true;
    const kmh = Math.hypot(p.vx, p.vz) * 3.6;
    r.kmh = kmh;
    this.hill.showSpeed(kmh, "YOU");
    this.lastSpeedShown = this.time;
    if (this.race && this.race.go && this.race.mine < 0 && r.behind == null) this.race.mine = this.race.t;
    if (!r.fromTop || r.behind != null) return;
    this.stats.lastKmh = kmh;
    this.stats.bestKmh = Math.max(this.stats.bestKmh, kmh);
    if (kmh >= 5) reportScore("sled.speed", Math.round(kmh * 10) / 10, NAMES[r.sled.kind] + (r.passenger ? ", two-up" : ""));
    this.o.toast(`Speed trap: ${kmh.toFixed(1)} km/h on a ${NAMES[r.sled.kind]}.`, kmh > 40 ? "good" : "info");
  }

  /** our sled vs NPC riders and loose sleds */
  private npcContacts(s: SimState, r: Ride): void {
    const p = s.player;
    const b = r.sled;
    const me = SLED_R[b.kind];
    const bump = (o: Sled, mass: number): number => {
      b.x = p.x;
      b.z = p.z;
      b.vx = p.vx;
      b.vz = p.vz;
      const v = bounceSleds(b, r.passenger ? 1.45 : 1, o, mass);
      p.x = b.x;
      p.z = b.z;
      p.vx = b.vx;
      p.vz = b.vz;
      return v;
    };
    if (onSite(p.x, p.z, 20)) {
      for (const n of this.npc.ridersNear(p.x, p.z, 2.5, NEAR)) {
        const sl = n.sled;
        if (Math.hypot(sl.x - p.x, sl.z - p.z) > me + SLED_R[sl.kind]) continue;
        const v = bump(sl, n.kid ? 0.45 : 1);
        if (v < 0.3) continue;
        this.stats.npcHits++;
        audio.play(b.kind === TUBE && sl.kind === TUBE ? "thump" : "clunk", p, { gain: clamp(v / 6, 0.2, 0.9) });
        const hard = v > 3.5;
        if (hard) {
          const npcGoes = sl.kind === TOBOGGAN || v > 6 || Math.random() < 0.35;
          if (npcGoes) this.npc.spillRider(n, null, v);
          else this.npc.sayAt(n, false);
          if (b.kind === TOBOGGAN ? v > 4.2 : v > 7.5) {
            this.stats.pileups++;
            this.spillPlayer(s, pick(SPILL_LINE.person), "pileup", 0.6);
            return;
          }
        } else if (this.sayT <= 0) {
          this.sayT = 2;
          this.npc.sayAt(n, Math.random() < 0.5);
        }
      }
    }
    for (const l of this.npc.loose) {
      const sl = l.sled;
      if (Math.abs(sl.x - p.x) > 2 || Math.abs(sl.z - p.z) > 2) continue;
      if (Math.hypot(sl.x - p.x, sl.z - p.z) > me + SLED_R[sl.kind]) continue;
      const v = bump(sl, 0.25);
      if (v > 2) audio.play("clunk", p, { gain: clamp(v / 8, 0.2, 0.7) });
    }
  }

  /** our sled vs other players' sleds: each client bounces its own (fair: symmetric); hard toboggan hits are impacts' HIT_SKI */
  private remoteContacts(s: SimState, r: Ride): void {
    const p = s.player;
    const b = r.sled;
    // Each client bounces its own sled from where it sees the other one, and the other player's position comes 10
    // times a second, after their bounce: the one sitting still often never saw the contact. So the player who bounces
    // also tells the other one (src/sledhill/proto.ts), who takes it here.
    const bi = this.bumpIn;
    if (bi) {
      this.bumpIn = null;
      p.vx += bi.dvx;
      p.vz += bi.dvz;
      this.stats.remoteBounces++;
      this.stats.bumpsIn++;
      audio.play("thump", p, { gain: clamp(Math.hypot(bi.dvx, bi.dvz) / 6, 0.2, 0.9) });
    }
    for (const [id, rp] of this.o.net.remotes.map) {
      const c = rp.cur;
      if (!rp.visible || !c || c.mode !== "ski" || c.interior) continue;
      const w = sledFromWire(c.vcol);
      if (!w || w.carry || w.passenger) continue;
      const lim = SLED_R[b.kind] + SLED_R[w.kind];
      const d = Math.hypot(c.x - p.x, c.z - p.z);
      if (d > lim) continue;
      const rs = this.remotes.get(id);
      const o = rs?.sled ?? newSled(w.kind, c.x, c.y, c.z, c.yaw);
      o.kind = w.kind;
      o.x = c.x;
      o.z = c.z;
      o.vx = -Math.sin(c.yaw) * c.speed;
      o.vz = -Math.cos(c.yaw) * c.speed;
      b.x = p.x;
      b.z = p.z;
      b.vx = p.vx;
      b.vz = p.vz;
      const ovx = o.vx,
        ovz = o.vz;
      const v = bounceSleds(b, 1, o, 1);
      p.x = b.x;
      p.z = b.z;
      p.vx = b.vx;
      p.vz = b.vz;
      if (v > 0.5) {
        this.stats.remoteBounces++;
        audio.play("thump", p, { gain: clamp(v / 6, 0.2, 0.9) });
        // their half of the bounce, once per bump (they skip it when they felt it themselves)
        const last = this.bumpT.get(id);
        if (last === undefined || this.time - last >= BUMP_SAME_S) {
          const jx = o.vx - ovx,
            jz = o.vz - ovz,
            k = Math.min(1, BUMP_MAX / Math.max(1e-6, Math.hypot(jx, jz)));
          this.o.net.sendQuest("mark", SLED_QID, [id, Math.round(jx * k * 100), Math.round(jz * k * 100)]);
        }
        this.bumpT.set(id, this.time);
      }
      if (v > 7.5 && b.kind === TUBE && Math.random() < 0.5) {
        this.stats.pileups++;
        this.spillPlayer(s, `You and ${rp.nick}: tube pinball. You lose.`, "pileup", 0.6);
        return;
      }
    }
  }

  /** on foot: NPC riders and runaway sleds take you out */
  private walkerHits(s: SimState): void {
    const p = s.player;
    const b = s.brawl;
    if (b && b.downT > 0) return;
    const hit = (sl: Sled, rider: Sledder | null): boolean => {
      const dx = p.x - sl.x,
        dz = p.z - sl.z;
      const d = Math.hypot(dx, dz);
      if (d > SLED_R[sl.kind] + 0.3) return false;
      const v = Math.hypot(sl.vx, sl.vz);
      const closing = -(sl.vx * dx + sl.vz * dz) / (d || 1);
      if (v < 3.2 || closing < 2) {
        // slow: it bumps your shins, you step aside
        if (d > 1e-3) {
          p.x += (dx / d) * 0.05;
          p.z += (dz / d) * 0.05;
        }
        return false;
      }
      flattened(
        s,
        this.o.simWorld,
        sl.vx * 0.55,
        sl.vz * 0.55,
        rider
          ? pick(["Sledded. Right in the shins.", "A kid on a toboggan takes your legs out. Strike!", "Run over by a snow tube. It didn't even slow down."])
          : "A runaway sled takes your legs out. Nobody's on it. Nobody's sorry.",
      );
      sl.vx *= 0.5;
      sl.vz *= 0.5;
      this.stats.npcHits++;
      audio.play("thump", p, { gain: 0.8 });
      if (rider) {
        if (Math.random() < 0.6) this.npc.spillRider(rider, null, v);
        else this.npc.sayAt(rider, true);
      }
      return true;
    };
    if (onSite(p.x, p.z, 10)) for (const n of this.npc.ridersNear(p.x, p.z, 2, NEAR)) if (hit(n.sled, n)) return;
    for (const l of this.npc.loose) if (Math.abs(l.sled.x - p.x) < 2 && Math.abs(l.sled.z - p.z) < 2 && hit(l.sled, null)) return;
  }

  /** a sled on a ski piste: skiers object, then the ski patrol */
  private pisteRules(s: SimState, r: Ride, dt: number): void {
    const p = s.player;
    if (!p.pisteId || onSite(p.x, p.z) || p.speed < 1.5) {
      this.pisteT = Math.max(0, this.pisteT - dt * 0.2);
      return;
    }
    this.pisteT += dt;
    r.piste += dt;
    this.skierT -= dt;
    if (this.skierT <= 0 && p.speed > 4) {
      this.skierT = 3 + Math.random() * 3;
      let best: { x: number; y: number; z: number; h: number } | null = null,
        bd = 30;
      for (const b of this.o.npcs.bodies) {
        if (b.role !== "skier" && b.role !== "boarder" && b.role !== "instructor" && b.kind !== "patrol") continue;
        const d = Math.hypot(b.x - p.x, b.z - p.z);
        if (d < bd) (bd = d), (best = b);
      }
      if (best) this.o.npcs.say(pick(SKIER_MAD), best.x, best.y + best.h + 0.4, best.z);
    }
    if (this.pisteT > 4 && this.time - this.patrolWarned > 240) {
      this.patrolWarned = this.time;
      this.stats.warns++;
      this.o.toast("A ski patrol whistle: sledges belong on the sled hill. Next time it's a fine.", "bad");
      this.pisteT = 4.01;
    } else if (this.pisteT > 22 && s.cooldown.patrol <= 0) {
      this.pisteT = 0;
      this.stats.fines++;
      const fine = Math.min(20, s.stats.money);
      s.stats.money -= fine;
      s.cooldown.patrol = 10;
      this.o.toast(pick(PATROL), "bad");
    }
  }

  private sayAt(text: string, x: number, z: number, h: number): void {
    this.o.npcs.say(text, x, this.o.world.heightAt(x, z) + h, z);
  }

  // ---------------------------------------------------------------- per frame
  frame(root: THREE.Object3D, pos: THREE.Vector3, dt: number): void {
    const s = this.o.getState();
    const p = s.player;
    this.pool.begin();
    const hour = hourOfDay(s);
    const night = hour < 9.5 || hour > 14.5 ? 1 : hour < 10.5 ? 10.5 - hour : hour > 13.5 ? hour - 13.5 : 0;
    this.hill.setNight(night, hillLit(hour) || night > 0.5);
    this.hill.update(dt, hillLife(hour) > 0);
    const hA = (x: number, z: number) => this.o.world.heightAt(x, z);
    const r = this.ride;
    if (r && p.mode === "ski" && r.behind == null) {
      const b = r.sled;
      const yaw = b.kind === TUBE ? b.spin : b.heading;
      const fx = -Math.sin(b.heading),
        fz = -Math.cos(b.heading);
      const back = r.passenger ? 0.28 : 0;
      const x = pos.x - fx * back,
        z = pos.z - fz * back;
      const tl = groundTilt(hA, x, z, yaw);
      this.pool.add(b.kind, x, root.position.y, z, yaw, b.grounded ? tl.pitch : tl.pitch * 0.5, tl.roll, colorOf(b.kind, r.color));
      if (r.passenger) {
        const n = r.passenger;
        this.npc.placePassenger(n, pos.x - fx * 0.68, root.position.y, pos.z - fz * 0.68, b.heading);
        const pr = this.npc.passengerRide;
        pr.kind = b.kind;
        pr.speed = p.speed;
        pr.lean = r.ctl.lean;
        pr.brake = r.ctl.brake;
      }
    } else if (this.carry && p.mode === "walk") this.drawCarried(this.carry, pos.x, root.position.y, pos.z, p.yaw);
    // remote sleds nobody draws any more
    const now = performance.now();
    for (const [id, m] of this.remotes) if (now - m.seen > 3000) this.remotes.delete(id);
  }

  private drawCarried(c: Carry, x: number, y: number, z: number, yaw: number): void {
    const sl = c.sled;
    const hA = (qx: number, qz: number) => this.o.world.heightAt(qx, qz);
    if (sl.kind === TOBOGGAN) {
      // towed on its rope: trails 1.5 m behind
      const dx = c.tx - x,
        dz = c.tz - z;
      const d = Math.hypot(dx, dz);
      if (d > 1.5) {
        c.tx = x + (dx / d) * 1.5;
        c.tz = z + (dz / d) * 1.5;
      } else if (d < 0.6) {
        c.tx = x + Math.sin(yaw) * 1.2;
        c.tz = z + Math.cos(yaw) * 1.2;
      }
      const ty = Math.atan2(-(x - c.tx), -(z - c.tz));
      const tl = groundTilt(hA, c.tx, c.tz, ty);
      this.pool.add(0, c.tx, hA(c.tx, c.tz), c.tz, ty, tl.pitch, tl.roll, colorOf(0, c.color));
    } else {
      // under the right arm, on edge
      const rx = Math.cos(yaw),
        rz = -Math.sin(yaw);
      this.pool.add(1, x + rx * 0.5, y + 0.55, z + rz * 0.5, yaw + Math.PI / 2, 0, Math.PI / 2, colorOf(1, c.color));
    }
  }

  // ---------------------------------------------------------------- the wire
  private wireBits(): number {
    const s = this.o.getState();
    const p = s.player;
    const r = this.ride;
    if (r && p.mode === "ski" && p.butt) {
      if (r.behind != null) return sledToWire({ kind: 0, passenger: true, driver: r.behind });
      return sledToWire({
        kind: r.sled.kind,
        brake: r.ctl.brake > 0.3,
        flat: r.ctl.flat,
        color: r.color,
        spinRate: r.sled.kind === TUBE ? r.sled.spinRate : 0,
        lean: r.ctl.lean,
      });
    }
    if (this.carry && p.mode === "walk") return sledToWire({ kind: this.carry.sled.kind, carry: true, color: this.carry.color });
    return 0;
  }

  /** remotes.ts: a remote player's sled (riding / carrying); returns the pose smoothing rate or null */
  private remotePose(
    id: number,
    smp: { x: number; z: number; yaw: number; speed: number; steer: number; vcol: number },
    mode: string,
    down: boolean,
    tp: Pose,
    y: number,
    time: number,
    dt: number,
  ): number | null {
    const w = sledFromWire(smp.vcol);
    if (!w || down) return null;
    let m = this.remotes.get(id);
    if (!m) {
      m = { spin: smp.yaw, tx: smp.x, tz: smp.z, seen: 0, sled: newSled(w.kind, smp.x, y, smp.z, smp.yaw) };
      this.remotes.set(id, m);
    }
    m.seen = performance.now();
    const hA = (qx: number, qz: number) => this.o.world.heightAt(qx, qz);
    if (mode === "ski") {
      if (w.passenger) {
        riderPose(tp, { kind: 0, speed: smp.speed, lean: 0, brake: 0, flat: false, back: true, time, seed: id * 0.37, spin: 0 });
        return 14;
      }
      m.spin += w.spinRate * dt;
      const spinRel = w.kind === TUBE ? angDiff(smp.yaw, m.spin) : 0;
      const yaw = w.kind === TUBE ? m.spin : smp.yaw;
      // a passenger behind them? then the sled sits a little further back
      let two = false;
      for (const q of this.o.net.remotes.map.values()) {
        const qw = q.cur ? sledFromWire(q.cur.vcol) : null;
        if (qw?.passenger && qw.driver === id && q.cur!.mode === "ski") two = true;
      }
      const ownBehind = this.ride?.behind === id;
      const back = two || ownBehind ? 0.28 : 0;
      const x = smp.x + Math.sin(smp.yaw) * back,
        z = smp.z + Math.cos(smp.yaw) * back;
      const tl = groundTilt(hA, x, z, yaw);
      this.pool.add(w.kind, x, y, z, yaw, tl.pitch, tl.roll, colorOf(w.kind, w.color));
      riderPose(tp, { kind: w.kind, speed: smp.speed, lean: w.lean, brake: w.brake ? 1 : 0, flat: w.flat, back: false, time, seed: id * 0.37, spin: spinRel });
      return w.kind === TUBE ? 1000 : 14;
    }
    if (mode === "walk" && w.carry) {
      const c: Carry = { sled: m.sled, color: w.color, tx: m.tx, tz: m.tz };
      m.sled.kind = w.kind;
      this.drawCarried(c, smp.x, y, smp.z, smp.yaw);
      m.tx = c.tx;
      m.tz = c.tz;
      towPose(tp, w.kind);
      return null;
    }
    return null;
  }

  // ---------------------------------------------------------------- tests / debug
  /** put the player at the top of a lane, seated on a fresh sled (tests) */
  start(kind: SledKind, lane = 0): void {
    const s = this.o.getState();
    const p = s.player;
    this.ride = null;
    this.carry = null;
    const g = toWorld(GATE_S + 0.5, LANES[lane].u);
    p.mode = "walk";
    p.butt = false;
    p.fall = null;
    p.crashT = 0;
    if (s.brawl) s.brawl.downT = 0;
    p.x = g.x;
    p.z = g.z;
    p.y = this.o.world.heightAt(g.x, g.z);
    p.vx = p.vy = p.vz = 0;
    this.carry = { sled: newSled(kind, p.x, p.y, p.z, YAW_DOWN), color: 0, tx: p.x, tz: p.z };
    this.sit(s);
  }
  /** carry a fresh sled where you stand (tests) */
  give(kind: SledKind): void {
    const p = this.o.getState().player;
    this.carry = { sled: newSled(kind, p.x, p.y, p.z, p.yaw), color: 1, tx: p.x, tz: p.z };
  }
  sitDown(): void {
    this.sit(this.o.getState());
  }
  debug(): Record<string, unknown> {
    const r = this.ride;
    return {
      riding: !!r,
      carrying: this.carry ? NAMES[this.carry.sled.kind] : null,
      kind: r ? NAMES[r.sled.kind] : null,
      speed: r ? Math.hypot(r.sled.vx, r.sled.vz) : 0,
      s: sOf(this.o.getState().player.x, this.o.getState().player.z),
      u: uOf(this.o.getState().player.x, this.o.getState().player.z),
      race: !!this.race,
      passenger: !!r?.passenger,
      behind: r?.behind ?? null,
      pool: this.pool.drawn,
      remotes: this.remotes.size,
      ...this.stats,
      npc: this.npc.debug(),
    };
  }
}
