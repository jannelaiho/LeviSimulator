/**
 * (snowball) Snowballs anywhere + the Lumisota snowball fight. Glue between the game and src/snowball/*:
 *
 *  Making one: on snow, on foot (or standing still on skis), hands free. R (or E) = a quick scoop (~0.8 s, you
 *  crouch and pack it); keep R held (or hold E) to pack a big one (~2 s; slower, flies flatter, hits harder).
 *  Touch: the HANDS fan's snowball slot runs the same action ("crime:snowball"); "snowball:pack" packs a big one.
 *  No scooping indoors, on cleared roads or while moving on skis.
 *
 *  Throwing: R / LMB as before (src/player/throwables.ts + crime.ts hand the snowball over to us): a real
 *  ballistic arc (drag, wind from the shared weather, drunk aim wobble), no sideways aim assist: lead moving
 *  targets. It bursts into a puff with a soft thud and leaves a fading splat on walls, cars and clothing.
 *
 *  Multiplayer (quest relay, src/snowball/proto.ts): the thrower relays launch point + velocity + launch time on
 *  the shared server clock; every client flies the identical arc (fixed-step integrator from that instant), so
 *  the ball is at the same place on every screen at the same moment. Hits on players are decided by the victim
 *  (their own true position, so dodging works) and relayed; others draw a predicted burst meanwhile. Hits on
 *  NPCs are decided by the thrower. Spam: the throw needs a scoop first (~0.8 s), plus the relay's rate limit.
 */
import * as THREE from "three";
import type { World } from "../types";
import type { NpcSystem, Body } from "../npc";
import type { Command, SimState, SimInput } from "../sim";
import type { Net } from "../net";
import type { Avatar } from "../player/avatar";
import type { CrimeGlue } from "../player/crime";
import type { ThrowGlue } from "../player/throwables";
import type { CameraRig } from "../player/cameraRig";
import type { Places } from "../events/places";
import type { Pose } from "../npc/rig";
import { crashPose } from "../npc/anim";
import { tossPose } from "../player/throwables";
import { remoteToss } from "../net/remotes";
import { audio } from "../audio";
import { SnowPuffs } from "../fx/snowPuff";
import { weather, weatherAt } from "../render/weather";
import { PRIORITY, registerAction } from "../player/actions";
import { TOUCH } from "../ui/device";
import { escapeHtml } from "../ui/hud";
import { stripEmoji } from "../ui/theme";
import { reportScore } from "../scores/report";
import { WORLD_EPOCH_MIN } from "../net/worldClock";
import { TIME_SCALE } from "../sim/state";
import { seedT, type Happening } from "../events/schedule";
import { hash01 } from "../npc/rng";
import { BIG, Balls, H, SMALL, qPos, qVel, stepBall, type Ball, type BallHit } from "./balls";
import { CamSnow, Splats } from "./splats";
import { Reactions } from "./reactions";
import { Forts } from "./forts";
import { BREAK_S, Fight, GATHER_S, RESULT_S, ROUNDS, ROUND_S, SIDE, TEAM_COL, TEAM_NAMES, aimAt, type Match } from "./fight"; // (lumifix) RESULT_S
import { FIGHT_QID, SNOW_QID, modT, unwrapT } from "./proto";
import { WEAPONS } from "../combat/weapons";

export interface SnowballOptions {
  scene: THREE.Scene;
  world: World;
  npcs: NpcSystem;
  avatar: Avatar;
  crime: CrimeGlue;
  throws: ThrowGlue;
  rig: CameraRig;
  net: Net;
  places: Places;
  /** happenings: the daily Lumisota at the square */
  active: (now: number, kind: string) => Happening | null;
  commands: Command[];
  getState: () => SimState;
  hudRoot: HTMLElement;
  toast: (text: string, kind?: "info" | "good" | "bad" | "drunk") => void;
  /** (cards) a card pack for the winners (CARDS_ENABLED) */
  grantPacks?: ((n: number) => number) | null;
  /** (clock) debug fast-forward of the shared clock (ms), WorldClock.debugOffsetMs */
  clockOffset: () => number;
  camera: THREE.Camera;
}

/** quick scoop (s), at a fort's snow pile (s), a big packed one (s) */
const SCOOP_S = 0.8,
  PILE_S = 0.45,
  BIG_S = 1.9;
/** min time between two throws (s) */
const THROW_GAP = 0.35;
/** relay messages waiting for budget at most */
const QUEUE_MAX = 8;

interface Scoop {
  t: number;
  dur: number;
  holding: boolean;
  big: boolean;
  /** packing past the quick scoop (towards a big one) */
  packing: boolean;
}

const _v = new THREE.Vector3(),
  _v2 = new THREE.Vector3();
const DOTS = 36;

export class SnowballGlue {
  readonly balls: Balls;
  readonly splats: Splats;
  readonly fight: Fight;
  readonly forts: Forts;
  readonly reactions: Reactions;
  private puffs: SnowPuffs;
  private camSnow: CamSnow;
  private local = 0;
  private wasOnline = false;
  private scoop: Scoop | null = null;
  /** the snowball in hand is a big packed one */
  private big = false;
  private firstScoop = true;
  private lastThrow = -1e9;
  private paused = false;
  /** other players: scooping until / threw at (clock ms) */
  private remoteAnim = new Map<number, { scoop: number; scoopFrom: number; thr: number }>();
  private hud: HTMLDivElement | null = null;
  private hudHtml = "";
  private arcDots: THREE.InstancedMesh;
  private hitToastT = -1e9;
  private leaveT = 0;
  private roundSeen = new Map<number, number>();
  private schedBase = new Map<string, number>();
  private signs: THREE.Group;
  /** test counters */
  readonly stats = { scoops: 0, bigScoops: 0, thrown: 0, sent: 0, recvThrows: 0, recvHits: 0, myHitsOnPlayers: 0, hitBy: 0, headHits: 0, out: 0, rewards: 0 };
  /** last hits on the local player (tests) */
  readonly lastHits: { by: number; head: boolean; t: number; npc: number }[] = [];

  constructor(private o: SnowballOptions) {
    this.splats = new Splats(o.scene);
    this.puffs = new SnowPuffs(o.scene, (x, z) => o.world.heightAt(x, z));
    this.camSnow = new CamSnow(o.hudRoot);
    this.forts = new Forts(o.scene, o.world);
    this.fight = new Fight({
      world: o.world,
      npcs: o.npcs,
      places: o.places,
      forts: this.forts,
      now: () => this.now(),
      selfId: () => this.selfId(),
      online: () => o.net.client.isOnline,
      nick: (id) => this.nickOf(id),
      send: (op, data) => this.send(op, FIGHT_QID, data, 1),
      npcThrow: (m, slot, x, y, z, vx, vy, vz, t0, lob, aim) => {
        this.balls.launch({
          owner: 0,
          npc: slot,
          big: false,
          t0,
          x,
          y,
          z,
          vx,
          vy,
          vz,
          wx: 0,
          wz: 0,
          mine: false,
          lob,
          aim,
          match: m.key,
          from: m.bodies[slot],
        });
      },
      me: () => {
        const s = o.getState();
        if (s.interior || s.player.mode === "inside") return null;
        const p = o.avatar.root.position;
        return { x: p.x, y: p.y, z: p.z };
      },
      other: (id) => {
        const r = o.net.remotes.map.get(id);
        const c = r?.cur;
        return r && r.visible && c && !c.interior ? { x: c.x, y: c.y, z: c.z } : null;
      },
      say: (t, x, y, z) => o.npcs.say(t, x, y, z),
    });
    this.fight.onResult = (m, won, draw, hits) => this.result(m, won, draw, hits);
    this.fight.onLine = (text, kind) => o.toast(text, kind);
    this.balls = new Balls({
      scene: o.scene,
      world: o.world,
      npcs: o.npcs,
      getState: o.getState,
      self: () => this.selfBody(),
      others: () => this.othersDrawn(),
      selfId: () => this.selfId(),
      targets: {
        fortHit: (x, y, z, r, n) => this.forts.hit(x, y, z, r, n),
        inFort: (x, z) => this.forts.inFort(x, z),
        fighterHit: (x, y, z, r, skip, only, out) => this.fight.fighterHit(x, y, z, r, skip, only, out),
      },
    });
    this.balls.onHit = (b, h) => this.onHit(b, h);
    this.reactions = new Reactions({
      world: o.world,
      npcs: o.npcs,
      commands: o.commands,
      getState: o.getState,
      toast: o.toast,
      throwFrom: (b, tx, ty, tz, err) => this.npcThrowBack(b, tx, ty, tz, err),
    });
    // aim preview for the snowball in hand (our own ballistics, wind included)
    this.arcDots = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.04, 6, 4),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.4, depthWrite: false }),
      DOTS,
    );
    this.arcDots.frustumCulled = false;
    this.arcDots.count = 0;
    this.arcDots.renderOrder = 5;
    o.scene.add(this.arcDots);
    this.signs = this.makeSigns();
    o.scene.add(this.signs);
    (o.npcs as unknown as { extras: ((c: import("../npc/common").Ctx) => void)[] }).extras.push((c) => this.fight.draw(c));
    this.hook();
    this.registerActions();
  }

  // ------------------------------------------------------------------ clock / ids

  /** shared clock (ms): the server clock online, our own (paused with the game) offline */
  now(): number {
    return this.o.net.client.isOnline ? this.o.net.remotes.serverNow() + this.o.clockOffset() : this.local;
  }
  selfId(): number {
    return this.o.net.selfId || 1;
  }
  private nickOf(id: number): string {
    if (id === this.selfId()) return this.o.net.id.nick;
    return this.o.net.remotes.map.get(id)?.nick ?? "Someone";
  }
  private wind(t0: number): [number, number] {
    if (this.o.net.client.isOnline) {
      const w = weatherAt(t0);
      return [w.windX, w.windZ];
    }
    return [weather.windX, weather.windZ];
  }

  // ------------------------------------------------------------------ relay rate limit

  /**
   * Our own budget under the server's quest limit (3/s, burst 6, shared with other quests; going over costs
   * strikes and eventually the connection): 2.2/s, burst 4. prio 0 (scoop animation) only with spare budget;
   * prio 1 (throws, hits, match events) waits a moment in a short queue. Throws also wait: busy() while empty.
   */
  private tok = 4;
  private tokT = 0;
  private queue: { op: string; qid: string; data: number[]; until: number }[] = [];
  private refill(): void {
    const t = performance.now();
    this.tok = Math.min(4, this.tok + ((t - (this.tokT || t)) / 1000) * 2.2);
    this.tokT = t;
  }
  private send(op: string, qid: string, data: number[], prio: 0 | 1): boolean {
    if (!this.o.net.client.isOnline) return false;
    this.refill();
    if (this.queue.length === 0 && this.tok >= (prio ? 1 : 2.5)) {
      // The shared quest budget (net.sendQuest, every quest-relay user) can say no even when ours has room: a match
      // message then waits in the queue like any other instead of being lost.
      if (this.o.net.sendQuest(op, qid, data)) {
        this.tok -= 1;
        return true;
      }
      if (!prio) return false;
    }
    if (!prio) return false;
    // Lumisota messages (open / join / leave / marks) are match state: a dropped join left the other
    // screens without that player in the roster for the whole match, so they wait as long as it takes, and a full
    // queue makes room for one by dropping the oldest throw or hit report (only worth sending within a moment).
    const fight = qid === FIGHT_QID;
    if (this.queue.length >= QUEUE_MAX && fight) {
      const i = this.queue.findIndex((q) => q.qid !== FIGHT_QID);
      if (i >= 0) this.queue.splice(i, 1);
    }
    if (this.queue.length >= QUEUE_MAX) return false;
    this.queue.push({ op, qid, data, until: fight ? Infinity : performance.now() + 2500 });
    return true;
  }
  private flushQueue(): void {
    if (!this.queue.length) return;
    // what waited through a disconnect is stale (a match message is about a match the room may have moved on from)
    if (!this.o.net.client.isOnline) {
      this.queue.length = 0;
      return;
    }
    this.refill();
    const t = performance.now();
    while (this.queue.length && this.tok >= 1) {
      const q = this.queue[0];
      if (q.until < t) {
        this.queue.shift();
        continue;
      }
      // the shared budget is out: try again next frame
      if (!this.o.net.sendQuest(q.op, q.qid, q.data)) break;
      this.queue.shift();
      this.tok -= 1;
    }
  }
  /** no budget for a throw right now (online) */
  private starved(): boolean {
    if (!this.o.net.client.isOnline) return false;
    this.refill();
    return this.tok < 1 || this.queue.length > 0;
  }

  // ------------------------------------------------------------------ hooks into the game

  private hook(): void {
    const o = this.o;
    // R throws (src/player/throwables.ts): our velocity model + flight for snowballs
    o.throws.snowball = {
      velocity: (s, charge, from, yaw, out) => this.velocity(s, charge, from, yaw, out),
      fire: (s, from, v, charge) => {
        void charge;
        return this.fire(s, from, v);
      },
      busy: () => this.busy(),
    };
    // LMB throws (src/player/crime.ts)
    o.crime.snowballThrow = (s, from, yaw) => {
      const v = this.velocity(s, 0.55, from, yaw, new THREE.Vector3());
      return this.fire(s, from, v);
    };
    o.crime.snowballBusy = () => this.busy();
    o.crime.ghostSnowballs = false;
    o.crime.snowballArc = true;
    // poses: scooping / sitting out / carrying a flag (local and remote)
    const prevToss = o.avatar.toss;
    o.avatar.toss = (t, mode) => this.localPose(t, mode) ?? prevToss?.(t, mode) ?? null;
    const prevRemote = remoteToss.pose;
    remoteToss.pose = (id, p) => this.remotePose(id, p) ?? prevRemote?.(id, p) ?? null;
    // relayed messages
    const prevQ = o.net.onQuest;
    o.net.onQuest = (id, nick, op, qid, data) => {
      if (qid === SNOW_QID) this.recvSnow(id, op, data);
      else if (qid === FIGHT_QID) {
        if (id !== o.net.selfId && Array.isArray(data) && data.every((v) => typeof v === "number"))
          this.fight.receive(id, op, data as number[], (t) => unwrapT(t, this.now()));
      } else prevQ?.(id, nick, op, qid, data);
    };
  }

  private registerActions(): void {
    // replaces crime.ts's instant E scoop: the same id, so the touch HANDS fan slot (wheels.ts) runs this too
    registerAction({
      id: "crime:snowball",
      priority: 120,
      minor: true,
      label: (s) => (this.canScoop(s) ? (TOUCH ? "" : "Scoop a snowball") : null),
      holdLabel: (s) => (this.canScoop(s) && !TOUCH ? "Pack a big one" : null),
      run: (s) => this.startScoop(s, false, false),
      hold: (s) => void this.startScoop(s, true, false),
    });
    // (touch) a big one in one go (for a HANDS button; silent on E)
    registerAction({
      id: "snowball:pack",
      priority: 110,
      minor: true,
      label: (s) => (this.canScoop(s) ? "" : null),
      run: (s) => this.startScoop(s, true, false),
    });
    // the arena: start / join a match, grab the other team's flag
    registerAction({
      id: "snowball:fight",
      priority: PRIORITY.event,
      label: (s) => this.fightLabel(s),
      run: (s) => this.fightRun(s),
    });
  }

  // ------------------------------------------------------------------ scooping

  /** hands free, on snow, on foot (or standing on skis), outdoors, not down / out / busy */
  canScoop(s: SimState): boolean {
    const p = s.player;
    if (s.interior || s.blackout || (s.brawl?.downT ?? 0) > 0 || this.scoop) return false;
    if (p.mode !== "walk" && !(p.mode === "ski" && p.speed < 0.8)) return false;
    if (p.mode === "walk" && p.speed > 2.5) return false;
    if (s.crime?.weapon || s.carry?.hand || p.bench || p.butt) return false;
    if (p.onRoad || this.o.world.isOnRoad(p.x, p.z)) return false;
    if (this.outNow() > 0) return false;
    return true;
  }

  /** start scooping (R / E / touch). holding: keep packing while the key is held. big: pack a big one regardless */
  startScoop(s: SimState, big: boolean, holding: boolean): boolean {
    if (!this.canScoop(s)) return false;
    const pile = this.nearPile(s);
    this.scoop = { t: 0, dur: pile ? PILE_S : SCOOP_S, holding, big, packing: false };
    const p = s.player;
    audio.play("crunch", { x: p.x, y: p.y + 0.3, z: p.z }, { gain: 0.5, pitch: 1.2 });
    this.send("pass", SNOW_QID, [4, Math.round(p.x * 100), Math.round(p.z * 100), big ? 19 : 8], 0);
    return true;
  }

  /** R down: scoop with empty hands (throws.press() already took it if something is in hand) */
  press(): boolean {
    const s = this.o.getState();
    return this.startScoop(s, false, true);
  }
  release(): void {
    if (this.scoop) this.scoop.holding = false;
  }

  /** scooping / sitting out: no walking */
  steer(input: SimInput): void {
    if (!this.scoop && this.outNow() <= 0) return;
    input.forward = 0;
    input.right = 0;
    input.run = false;
    input.jump = false;
  }

  busy(): boolean {
    return !!this.scoop || this.outNow() > 0 || this.local - this.lastThrow < THROW_GAP * 1000 || this.starved();
  }

  private nearPile(s: SimState): boolean {
    const m = this.myMatch();
    if (!m || this.fight.phase(m, this.now()) === "gone") return false;
    const team = this.fight.teamOf(m, this.selfId());
    if (team < 0 || this.forts.active === null) return false;
    const pp = this.forts.pileAt(team, [0, 0]);
    return Math.hypot(pp[0] - s.player.x, pp[1] - s.player.z) < 2.6;
  }

  private tickScoop(s: SimState, dt: number): void {
    const sc = this.scoop;
    if (!sc) return;
    const p = s.player;
    // knocked over / went in / mode change: lose it
    if (s.interior || (s.brawl?.downT ?? 0) > 0 || (p.mode !== "walk" && p.mode !== "ski") || s.crime?.weapon || s.carry?.hand) {
      this.scoop = null;
      return;
    }
    sc.t += dt;
    if (sc.t >= sc.dur && !sc.packing) {
      if (sc.big || sc.holding) sc.packing = true;
      else return this.finishScoop(s, false);
    }
    if (sc.packing) {
      if (!sc.big && !sc.holding) return this.finishScoop(s, false); // let go before it was big: a normal one
      if (sc.t >= BIG_S) return this.finishScoop(s, true);
      if (Math.floor(sc.t * 3) !== Math.floor((sc.t - dt) * 3)) audio.play("crunch", { x: p.x, y: p.y + 0.4, z: p.z }, { gain: 0.35, pitch: 0.9 });
    }
  }

  private finishScoop(s: SimState, big: boolean): void {
    this.scoop = null;
    const how = TOUCH ? "Throw button: throw it." : "R: throw (hold for power) · LMB: quick throw.";
    const text = this.firstScoop
      ? big
        ? `You pack a big, dense snowball. It could knock over a drunk. ${how}`
        : `You scoop up a handful of Lapland and pack it tight. ${how}`
      : undefined;
    this.firstScoop = false;
    // after the first one: straight into the hand (the take command would toast "You pick up a snowball" every time)
    if (!text && s.crime && !s.crime.weapon && !s.carry?.hand) s.crime.weapon = { id: "snowball", dur: WEAPONS.snowball.dur };
    else this.o.commands.push({ type: "crime", cmd: { a: "take", w: "snowball", ...(text ? { text } : {}) } });
    this.big = big;
    this.stats.scoops++;
    if (big) this.stats.bigScoops++;
    const p = s.player;
    audio.play("crunch", { x: p.x, y: p.y + 0.5, z: p.z }, { gain: 0.45, pitch: big ? 0.8 : 1.4 });
  }

  // ------------------------------------------------------------------ throwing

  /** launch velocity for the snowball in hand: camera pitch sets the elevation, a target in a narrow cone the range */
  private velocity(s: SimState, charge: number, from: THREE.Vector3, yaw: number, out: THREE.Vector3): THREE.Vector3 {
    const spec = this.big ? BIG : SMALL;
    const speed = spec.vmin + (spec.vmax - spec.vmin) * Math.pow(Math.min(1, Math.max(0, charge)), 0.85);
    const fx = -Math.sin(yaw),
      fz = -Math.cos(yaw);
    let elev = Math.max(-0.2, Math.min(0.85, 0.2 + (0.3 - this.o.rig.pitch) * 0.9));
    const t = this.rangeTarget(s, from, fx, fz);
    if (t) elev = this.solveElev(from, speed, spec.k, t[0], t[1]);
    out.set(fx * speed * Math.cos(elev), speed * Math.sin(elev), fz * speed * Math.cos(elev));
    const p = s.player;
    if (Number.isFinite(p.vx + p.vz)) {
      out.x += p.vx * 0.7;
      out.z += p.vz * 0.7;
    }
    return out;
  }

  /** a person dead ahead (narrow cone): [distance, chest height] for the range assist (no sideways help: lead them yourself) */
  private rangeTarget(s: SimState, from: THREE.Vector3, fx: number, fz: number): [number, number] | null {
    let best: [number, number] | null = null,
      bd = 32;
    const consider = (x: number, y: number, z: number) => {
      const dx = x - from.x,
        dz = z - from.z,
        d = Math.hypot(dx, dz);
      if (d < 2 || d > bd || (dx * fx + dz * fz) / d < 0.985) return;
      bd = d;
      best = [d, y];
    };
    for (const b of this.o.npcs.bodies) if (b.role || (b as { slot?: number }).slot !== undefined) consider(b.x, b.y + b.h * 0.7, b.z);
    for (const o of this.othersDrawn()) consider(o.x, o.y + 1.25, o.z);
    void s;
    return best;
  }

  private solveElev(from: THREE.Vector3, speed: number, k: number, d: number, ty: number): number {
    const b = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };
    const reach = (el: number) => {
      b.x = b.z = b.vz = 0;
      b.y = from.y;
      b.vx = speed * Math.cos(el);
      b.vy = speed * Math.sin(el);
      for (let i = 0; i < 4 / H; i++) {
        stepBall(b, k, 0, 0);
        if (b.vy < 0 && b.y <= ty) return b.x;
      }
      return b.x;
    };
    let lo = -0.4,
      hi = 0.75;
    if (reach(hi) < d) return hi;
    for (let i = 0; i < 12; i++) {
      const mid = (lo + hi) / 2;
      if (reach(mid) < d) lo = mid;
      else hi = mid;
    }
    return (lo + hi) / 2;
  }

  /** a snowball leaves our hand: drunk wobble, quantise, fly it, tell the room. true = handled */
  private fire(s: SimState, from: THREE.Vector3, v: THREE.Vector3): boolean {
    if (s.interior) return false;
    // drunk: the arm doesn't quite do what you meant
    const dr = Math.min(1, s.stats.intox / 100);
    if (dr > 0.05) {
      const g = () => (Math.random() + Math.random() + Math.random() - 1.5) * 0.11 * dr;
      const sp = v.length(),
        hz = Math.hypot(v.x, v.z) || 1;
      const yaw = Math.atan2(v.x, v.z) + g(),
        el = Math.atan2(v.y, hz) + g();
      const k = 1 + g();
      v.set(Math.sin(yaw) * Math.cos(el) * sp * k, Math.sin(el) * sp * k, Math.cos(yaw) * Math.cos(el) * sp * k);
    }
    const t0 = Math.round(this.now());
    const x = qPos(from.x),
      y = qPos(from.y),
      z = qPos(from.z);
    const vx = qVel(v.x),
      vy = qVel(v.y),
      vz = qVel(v.z);
    const [wx, wz] = this.wind(t0);
    const big = this.big;
    const m = this.myMatch();
    this.balls.launch({ owner: this.selfId(), npc: -1, big, t0, x, y, z, vx, vy, vz, wx, wz, mine: true, lob: false, aim: -1, match: m?.key ?? 0, from: null });
    this.big = false;
    this.lastThrow = this.local;
    this.stats.thrown++;
    audio.play("whoosh", { x, y, z }, { gain: 0.45, pitch: big ? 1 : 1.3 });
    if (
      this.send(
        "prog",
        SNOW_QID,
        [
          big ? 2 : 1,
          Math.round(x * 100),
          Math.round(y * 100),
          Math.round(z * 100),
          Math.round(vx * 100),
          Math.round(vy * 100),
          Math.round(vz * 100),
          modT(t0),
        ],
        1,
      )
    )
      this.stats.sent++;
    return true;
  }

  /** an NPC throws one back at us (imperfectly: aimed `err` m off to one side); local only */
  private npcThrowBack(b: Body, tx: number, ty: number, tz: number, err: number): void {
    const fy = b.y + Math.min(1.55, b.h * 0.88);
    const dx = tx - b.x,
      dz = tz - b.z,
      d = Math.hypot(dx, dz) || 1;
    const side = Math.random() < 0.5 ? -1 : 1;
    const ax = tx + (-dz / d) * err * side,
      az = tz + (dx / d) * err * side;
    const v = aimAt(b.x, fy, b.z, ax, ty + (Math.random() - 0.5) * err * 0.5, az, 11 + Math.random() * 3);
    this.balls.launch({
      owner: 0,
      npc: -2,
      big: false,
      t0: this.now(),
      x: b.x + (dx / d) * 0.4,
      y: fy,
      z: b.z + (dz / d) * 0.4,
      vx: v[0],
      vy: v[1],
      vz: v[2],
      wx: 0,
      wz: 0,
      mine: false,
      lob: false,
      aim: -1,
      match: 0,
      from: b,
    });
    audio.play("whoosh", { x: b.x, y: fy, z: b.z }, { gain: 0.3, pitch: 1.4 });
  }

  // ------------------------------------------------------------------ bodies for the balls

  private selfBody(): { x: number; y: number; z: number; h: number } | null {
    const s = this.o.getState();
    const p = s.player;
    if (s.interior || (p.mode !== "walk" && p.mode !== "ski" && p.mode !== "crashed") || this.outNow() > 0) return null;
    const r = this.o.avatar.root.position;
    const down = (s.brawl?.downT ?? 0) > 0 || p.mode === "crashed";
    return { x: r.x, y: r.y, z: r.z, h: down ? 0.5 : this.scoop ? 1.2 : 1.8 };
  }

  private others: { id: number; x: number; y: number; z: number; h: number }[] = [];
  private othersDrawn(): { id: number; x: number; y: number; z: number; h: number }[] {
    return this.others;
  }
  private gatherOthers(): void {
    this.others.length = 0;
    const now = this.now();
    for (const [id, r] of this.o.net.remotes.map) {
      const c = r.cur;
      if (!r.visible || !c || c.interior || (c.mode !== "walk" && c.mode !== "ski" && c.mode !== "crashed")) continue;
      if (this.remoteOut(id, now) > 0) continue;
      this.others.push({ id, x: c.x, y: c.y, z: c.z, h: c.mode === "crashed" ? 0.5 : 1.8 });
    }
  }

  // ------------------------------------------------------------------ impacts

  private onHit(b: Ball, h: BallHit): void {
    const at = { x: h.x, y: h.y, z: h.z };
    const fx = -h.nx,
      fz = -h.nz;
    const size = b.big ? 0.55 : 0.36;
    const soft = (g = 0.4) => audio.play("thump", at, { gain: g * (b.big ? 1.3 : 1), pitch: b.big ? 1.25 : 1.7 });
    switch (h.kind) {
      case "snow":
        this.puffs.spawn(h.x, h.z, b.big ? 0.7 : 0.45, b.vx * 0.05, b.vz * 0.05);
        soft(0.25);
        break;
      case "ground":
        this.puffs.spawn(h.x, h.z, 0.35, b.vx * 0.05, b.vz * 0.05);
        this.splats.surface(h.x, h.y + 0.01, h.z, _v.set(h.nx, h.ny, h.nz), size * 0.8, "ground");
        soft(0.3);
        break;
      case "wall":
      case "car":
      case "police":
      case "prop":
        this.puffs.spawn(h.x, h.z, b.big ? 0.6 : 0.4, h.nx * 2, h.nz * 2, h.y);
        if (h.kind !== "prop") this.splats.surface(h.x, h.y, h.z, _v.set(h.nx, h.ny, h.nz), size, h.kind === "wall" ? "wall" : "car");
        soft(h.kind === "wall" ? 0.45 : 0.5);
        if (h.kind === "car" || h.kind === "police") audio.play("clunk", at, { gain: 0.18, pitch: 0.7 });
        if (h.kind === "police") this.reactions.policeCar(h.x, h.y, h.z, b.mine);
        break;
      case "fort":
        this.puffs.spawn(h.x, h.z, b.big ? 0.8 : 0.5, h.nx * 2, h.nz * 2, h.y);
        if (h.block !== undefined && this.forts.damage(h.block, b.big ? 2 : 1, -h.nx, -h.nz)) audio.play("crunch", at, { gain: 0.6, pitch: 0.7 });
        soft(0.45);
        break;
      case "body": {
        const bd = h.body!;
        this.puffs.spawn(h.x, h.z, 0.4, fx * 1.5, fz * 1.5, h.y);
        this.splatBody(bd, h, size);
        soft(0.5);
        if (b.npc !== -2) this.reactions.hit(bd, h.head, fx, fz, b.mine, b.big);
        break;
      }
      case "fighter": {
        const m = this.fight.matchOfFighter(h.x, h.z);
        this.puffs.spawn(h.x, h.z, 0.4, fx * 1.5, fz * 1.5, h.y);
        if (m && h.slot !== undefined) {
          this.splatBody(m.bodies[h.slot], h, size);
          if (b.mine) this.fight.npcHit(m, h.slot, this.selfId(), h.head, b.t0 + b.steps * H * 1000, true);
          this.fight.fighterSays(m, h.slot);
        }
        soft(0.5);
        break;
      }
      case "remote": {
        // predicted on our screen; the victim's client decides (its report follows)
        const r = this.o.net.remotes.map.get(h.remote!);
        this.puffs.spawn(h.x, h.z, 0.45, fx * 1.5, fz * 1.5, h.y);
        if (r?.cur) this.splats.body(r.group, h.x - r.cur.x, h.y - r.cur.y, h.z - r.cur.z, h.nx, h.nz, size * 0.8, null);
        soft(0.55);
        break;
      }
      case "self":
        this.hitMe(b, h);
        break;
    }
  }

  private splatBody(bd: Body, h: BallHit, size: number): void {
    const ly = h.y - bd.y,
      yaw0 = bd.yaw;
    // the point in the body's own frame, so it turns with them
    const dx = h.x - bd.x,
      dz = h.z - bd.z;
    const c = Math.cos(-yaw0),
      s = Math.sin(-yaw0);
    const lx = dx * c - dz * s,
      lz = dx * s + dz * c;
    const ln = Math.hypot(h.nx, h.nz) || 1;
    const nlx = (h.nx / ln) * c - (h.nz / ln) * s,
      nlz = (h.nx / ln) * s + (h.nz / ln) * c;
    this.splats.body(null, 0, 0, 0, h.nx, h.nz, size * 0.75, (m) => {
      if (!this.o.npcs.bodies.includes(bd) && !(bd as { slot?: number }).slot === undefined) return false;
      const cy = Math.cos(bd.yaw),
        sy = Math.sin(bd.yaw);
      const down = bd.fight && (bd.fight.mode === "down" || bd.fight.mode === "air");
      m.position.set(bd.x + lx * cy - lz * sy, bd.y + (down ? 0.3 : ly), bd.z + lx * sy + lz * cy);
      _v2.set(nlx * cy - nlz * sy, 0, nlx * sy + nlz * cy);
      m.lookAt(m.position.x + _v2.x, m.position.y, m.position.z + _v2.z);
      return Math.hypot(bd.x - m.position.x, bd.z - m.position.z) < 3;
    });
  }

  /** a ball (another player's, a fighter's, a throw-back) hit the local player: we decide, we tell the room */
  private hitMe(b: Ball, h: BallHit): void {
    const s = this.o.getState();
    const p = s.player;
    const fx = -h.nx,
      fz = -h.nz;
    const at = { x: h.x, y: h.y, z: h.z };
    this.stats.hitBy++;
    if (h.head) this.stats.headHits++;
    this.lastHits.push({ by: b.owner, head: h.head, t: this.now(), npc: b.npc });
    if (this.lastHits.length > 20) this.lastHits.shift();
    audio.play("thump", at, { gain: 0.8, pitch: b.big ? 1.1 : 1.5 });
    this.puffs.spawn(h.x, h.z, b.big ? 0.8 : 0.55, fx * 2, fz * 2, h.y);
    const r = this.o.avatar.root.position;
    this.splats.body(this.o.avatar.root, h.x - r.x, Math.min(1.75, Math.max(0.5, h.y - r.y)), h.z - r.z, h.nx, h.nz, b.big ? 0.42 : 0.3, null);
    if (h.head) this.camSnow.hit(b.big ? 1.4 : 1);
    // a stagger, not damage: a step back, a drink may slosh; a big one knocks a drunk over; on skis only a head shot / speed
    const fast = p.mode === "ski" && p.speed > 8;
    const drunk = s.stats.intox > 55;
    if ((b.big && drunk) || (p.mode === "ski" && fast && (h.head || b.big))) {
      this.o.commands.push({
        type: "brawl",
        cmd: {
          a: "getHit",
          strength: 2,
          dx: fx,
          dz: fz,
          by: "person",
          text: b.big ? "A packed snowball the size of a grapefruit. Down you go." : "A snowball to the goggles at speed. Yard sale.",
        },
      });
    } else {
      const k = (b.big ? 1.5 : 0.8) * (h.head ? 1.2 : 1) * (p.mode === "ski" ? 0.5 : 1);
      p.stumbleX += fx * k + (s.carry?.hand ? fx * 1.6 : 0);
      p.stumbleZ += fz * k + (s.carry?.hand ? fz * 1.6 : 0);
      p.vx += fx * k * 0.5;
      p.vz += fz * k * 0.5;
    }
    // in a match: you're out for a few seconds
    // the hit's time on the shared clock, as everyone will log it: launch + flight in 50 ms steps
    const fl = Math.max(0, Math.min(150, Math.round((b.steps * H * 1000) / 50)));
    const tHit = b.t0 + fl * 50;
    const m = this.myMatch();
    const now = this.now();
    if (m && this.fight.roundAt(m, tHit) >= 0 && b.npc !== -2) {
      this.fight.playerHit(m, this.selfId(), b.npc >= 0 ? 0 : b.owner, b.npc >= 0 ? b.npc : -1, h.head, tHit);
      this.fight.replay(m, now);
      if (this.fight.playerOut(m, this.selfId()) > 0) {
        this.stats.out++;
        if (this.scoop) this.scoop = null;
      }
    }
    // tell the room (not for an ambient NPC's throw-back: that one only exists here)
    if (b.npc !== -2) {
      const extra = (b.npc >= 0 ? b.npc + 1 : 0) + 16 * fl;
      this.send(
        "mark",
        SNOW_QID,
        [3, b.npc >= 0 ? 0 : b.owner, modT(b.t0), h.head ? 1 : 0, Math.round(h.x * 100), Math.round(h.y * 100), Math.round(h.z * 100), extra],
        1,
      );
    }
    const tnow = performance.now();
    if (tnow - this.hitToastT > 5000 && b.npc === -1) {
      this.hitToastT = tnow;
      this.o.toast(`${this.nickOf(b.owner)} got you with a ${b.big ? "big packed " : ""}snowball${h.head ? " (right in the face)" : ""}.`, "info");
    }
  }

  // ------------------------------------------------------------------ relayed messages

  private recvSnow(id: number, op: string, data: unknown[]): void {
    if (id === this.o.net.selfId || !Array.isArray(data) || !data.every((v) => typeof v === "number")) return;
    const d = data as number[];
    const now = this.now();
    if (op === "prog" && (d[0] === 1 || d[0] === 2) && d.length >= 8) {
      const t0 = unwrapT(d[7], now);
      const x = d[1] / 100,
        y = d[2] / 100,
        z = d[3] / 100;
      const s = this.o.getState();
      if (s.interior || Math.hypot(x - s.player.x, z - s.player.z) > 300) return;
      const [wx, wz] = this.wind(t0);
      const m = this.fight.matchOfFighter(x, z);
      this.balls.launch({
        owner: id,
        npc: -1,
        big: d[0] === 2,
        t0,
        x,
        y,
        z,
        vx: d[4] / 100,
        vy: d[5] / 100,
        vz: d[6] / 100,
        wx,
        wz,
        mine: false,
        lob: false,
        aim: -1,
        match: m?.key ?? 0,
        from: null,
      });
      this.stats.recvThrows++;
      const ra = this.anim(id);
      ra.thr = t0;
      audio.play("whoosh", { x, y, z }, { gain: 0.35, pitch: d[0] === 2 ? 1 : 1.3 });
    } else if (op === "mark" && d[0] === 3 && d.length >= 8) {
      // `id` was hit by thrower d[1]'s ball (launched d[2]); they decided it on their screen
      this.stats.recvHits++;
      const t0 = unwrapT(d[2], now);
      const slot = (d[7] & 15) - 1;
      const tHit = t0 + (d[7] >> 4) * 50;
      const b = this.balls.find(d[1], t0) ?? (slot >= 0 ? (this.balls.list.find((q) => q.npc === slot && Math.abs(q.t0 - t0) < 3) ?? null) : null);
      const x = d[4] / 100,
        y = d[5] / 100,
        z = d[6] / 100;
      const predicted = b?.hit?.kind === "remote" && b.hit.remote === id;
      if (b && !b.done) b.done = true;
      const r = this.o.net.remotes.map.get(id);
      if (!predicted && r?.cur && r.visible) {
        this.puffs.spawn(x, z, 0.5, 0, 0, y);
        this.splats.body(r.group, x - r.cur.x, y - r.cur.y, z - r.cur.z, (b?.vx ?? 0) * -1, (b?.vz ?? 0) * -1, 0.3, null);
        audio.play("thump", { x, y, z }, { gain: 0.5, pitch: 1.6 });
      }
      if (d[1] === this.selfId() && d[1] !== 0) {
        this.stats.myHitsOnPlayers++;
        const tnow = performance.now();
        if (tnow - this.hitToastT > 4000) {
          this.hitToastT = tnow;
          this.o.toast(`Direct hit on ${this.nickOf(id)}${d[3] ? ". In the face" : ""}!`, "good");
        }
      }
      // in a match: it counts
      for (const m of this.fight.matches.values()) {
        if (this.fight.teamOf(m, id, now) < 0) continue;
        this.fight.playerHit(m, id, slot >= 0 ? 0 : d[1], slot, !!d[3], tHit);
      }
    } else if (op === "pass" && d[0] === 4) {
      const ra = this.anim(id);
      ra.scoopFrom = now;
      ra.scoop = now + d[3] * 100;
    }
  }

  private anim(id: number): { scoop: number; scoopFrom: number; thr: number } {
    let a = this.remoteAnim.get(id);
    if (!a) this.remoteAnim.set(id, (a = { scoop: 0, scoopFrom: 0, thr: -1e12 }));
    return a;
  }

  // ------------------------------------------------------------------ poses

  private scoopPose(t: Pose, u: number, time: number): void {
    // crouch, both hands in the snow, then pack it in front of the chest
    const dig = Math.min(1, u * 2.5);
    t.crouch = 0.42 * dig;
    t.hipL = t.hipR = 1.1 * dig;
    t.kneeL = t.kneeR = 1.7 * dig;
    t.torsoPitch = 0.75 * dig;
    t.headPitch = 0.3;
    t.footPitch = -0.25 * dig;
    const pack = u > 0.45 ? Math.sin(time * 14) * 0.15 : 0;
    t.shL = t.shR = (u < 0.45 ? 0.5 : 1.0) * dig + pack;
    t.elbowL = t.elbowR = u < 0.45 ? 0.2 : 1.2;
    t.armOutL = t.armOutR = 0.12;
    t.twistL = t.twistR = 0.3;
  }

  private localPose(t: Pose, mode: string): number | null {
    const s = this.o.getState();
    const m = this.myMatch();
    const me = this.selfId();
    if (m && (m.flag[0] === me || m.flag[1] === me)) t.flag = true;
    if (mode !== "walk" && mode !== "ski") return null;
    if (this.outNow() > 0) {
      crashPose(t, 2, this.local / 1000, 0);
      return 10;
    }
    const sc = this.scoop;
    if (sc) {
      const total = sc.big || sc.packing ? BIG_S : sc.dur;
      this.scoopPose(t, Math.min(1, sc.t / total), this.local / 1000);
      return 12;
    }
    void s;
    return null;
  }

  private remotePose(id: number, p: Pose): number | null {
    const now = this.now();
    for (const m of this.fight.matches.values()) {
      if (m.flag[0] === id || m.flag[1] === id) p.flag = true;
      if (this.fight.playerOut(m, id, now) > 0) {
        crashPose(p, 2, now / 1000, 0);
        return 10;
      }
    }
    const a = this.remoteAnim.get(id);
    if (!a) return null;
    if (now < a.scoop) {
      this.scoopPose(p, Math.min(1, (now - a.scoopFrom) / Math.max(1, a.scoop - a.scoopFrom)), now / 1000);
      return 12;
    }
    const rel = (now - a.thr) / 1000;
    if (rel >= -0.05 && rel < 0.5) {
      tossPose(p, false, -1, Math.max(0, rel));
      return rel < 0.09 ? 30 : 16;
    }
    return null;
  }

  // ------------------------------------------------------------------ the fight: E, HUD, rewards

  private myMatch(): Match | null {
    return this.fight.joined ? (this.fight.matches.get(this.fight.joined) ?? null) : null;
  }

  /** seconds the local player is still out */
  outNow(): number {
    const m = this.myMatch();
    return m ? this.fight.playerOut(m, this.selfId()) : 0;
  }
  private remoteOut(id: number, now: number): number {
    for (const m of this.fight.matches.values()) {
      const o = this.fight.playerOut(m, id, now);
      if (o > 0) return o;
    }
    return 0;
  }

  private fightLabel(s: SimState): string | null {
    const p = s.player;
    if (s.interior || (p.mode !== "walk" && p.mode !== "ski")) return null;
    const spot = this.fight.spotNear(p.x, p.z, 22);
    if (!spot) return null;
    const now = this.now();
    const m = this.fight.at(spot.id, now);
    const me = this.selfId();
    if (!m) return Math.hypot(spot.x - p.x, spot.z - p.z) < 18 ? "Start a snowball fight (Lumisota)" : null;
    const ph = this.fight.phase(m, now);
    if (ph === "result") return null;
    const team = this.fight.teamOf(m, me, now);
    if (team < 0) {
      const c = [0, 0];
      for (const [, tm] of this.fight.players(m, now)) c[tm]++;
      return `Join the snowball fight (team ${TEAM_NAMES[c[0] <= c[1] ? 0 : 1]})`;
    }
    // the other team's flag
    const enemy = 1 - team;
    if (ph === "round" && !m.flag[enemy] && this.outNow() <= 0 && m.flag[team] !== me) {
      const f = this.forts.flagAt(enemy, [0, 0]);
      if (this.forts.active && Math.hypot(f[0] - p.x, f[1] - p.z) < 2.4) return `Grab the ${TEAM_NAMES[enemy]} flag`;
    }
    return null;
  }

  private fightRun(s: SimState): boolean {
    const p = s.player;
    const spot = this.fight.spotNear(p.x, p.z, 22);
    if (!spot) return false;
    const now = this.now();
    let m = this.fight.at(spot.id, now);
    if (!m) {
      m = this.fight.open(spot);
      if (!m) return false;
      this.o.toast(
        `Lumisota! Teams fill up with locals in ${GATHER_S} s. Red vs Blue, ${m.rounds} rounds of ${m.roundS % 60 ? `${m.roundS} s` : `${m.roundS / 60} min`}. A hit puts you out for a moment; bring their flag home for ${3} points.`,
        "good",
      );
      this.fight.join(m);
      return true;
    }
    const me = this.selfId();
    const team = this.fight.teamOf(m, me, now);
    if (team < 0) {
      const t = this.fight.join(m);
      this.o.toast(
        `You're on team ${TEAM_NAMES[t]} (${TEAM_COL[t] === "#ff5a5a" ? "red" : "blue"} hats). Scoop with R, throw with R. Hide behind your fort.`,
        "good",
      );
      return true;
    }
    if (this.fightLabel(s)?.startsWith("Grab")) {
      this.fight.event(m, "grab", 1 - team);
      this.o.toast(`You've got the ${TEAM_NAMES[1 - team]} flag! Run it back to your fort.`, "good");
      audio.play("whoosh", null, { gain: 0.4, pitch: 0.8 });
      return true;
    }
    return false;
  }

  private result(m: Match, won: boolean, draw: boolean, hits: number): void {
    const [a, b] = m.score;
    const team = this.fight.teamOf(m, this.selfId());
    const line = draw ? `a ${a}–${b} draw` : `Team ${TEAM_NAMES[a > b ? 0 : 1]} wins ${Math.max(a, b)}–${Math.min(a, b)}`;
    this.stats.rewards++;
    if (hits > 0) reportScore("town.snowball", hits, `${m.spot.name}`);
    if (won) {
      const packs = this.o.grantPacks?.(1) ?? 0;
      this.o.commands.push({
        type: "crime",
        cmd: {
          a: "gain",
          amount: 40,
          text: `🏆 Lumisota: ${line}! Your team splits the prize: €40${packs ? " and a Bufo card pack" : ""}. You landed ${hits} hit${hits === 1 ? "" : "s"}.`,
          kind: "good",
        },
      });
    } else if (draw)
      this.o.commands.push({
        type: "crime",
        cmd: {
          a: "gain",
          amount: 20,
          text: `Lumisota: ${line}. €20 each and a lot of snow down your collar. ${hits} hit${hits === 1 ? "" : "s"} from you.`,
          kind: "info",
        },
      });
    else
      this.o.commands.push({
        type: "crime",
        cmd: {
          a: "gain",
          amount: 10,
          text: `Lumisota: ${line}. Team ${TEAM_NAMES[team]} gets €10 each for turning up. ${hits} hit${hits === 1 ? "" : "s"} from you.`,
          kind: "info",
        },
      });
    this.o.getState().stats.fun += won ? 25 : 15;
  }

  private hudPanel(s: SimState): void {
    const m = this.myMatch();
    const now = this.now();
    let html = "";
    if (m) {
      const ph = this.fight.phase(m, now);
      const team = this.fight.teamOf(m, this.selfId(), now);
      const sc = `<span style="color:${TEAM_COL[0]}">RED ${m.score[0]}</span> – <span style="color:${TEAM_COL[1]}">${m.score[1]} BLUE</span>`;
      const mine = m.hits.get(this.selfId()) ?? 0;
      const mmss = (ms: number) => {
        const sec = Math.max(0, Math.ceil(ms / 1000));
        return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;
      };
      let head = "",
        sub = "";
      if (ph === "gather") {
        const c = [0, 0];
        for (const [, tm] of this.fight.players(m, now)) c[tm]++;
        head = `LUMISOTA · starts in ${Math.ceil((m.key - now) / 1000)} s`;
        sub = `You: team ${TEAM_NAMES[team]} · Red ${c[0]} + ${Math.max(0, Math.max(SIDE, c[0], c[1]) - c[0])} locals · Blue ${c[1]} + ${Math.max(0, Math.max(SIDE, c[0], c[1]) - c[1])} locals`;
      } else if (ph === "round" || ph === "break") {
        const r = Math.min(m.rounds - 1, Math.floor((now - m.key) / ((m.roundS + BREAK_S) * 1000)));
        const rs = this.fight.roundStart(m, r);
        head =
          ph === "round"
            ? `LUMISOTA · round ${r + 1}/${m.rounds} · ${mmss(rs + m.roundS * 1000 - now)}`
            : `LUMISOTA · round ${r + 2}/${m.rounds} in ${mmss(rs + (m.roundS + BREAK_S) * 1000 - now)} · forts rebuilt`;
        const out = this.outNow();
        const carry = m.flag[1 - team] === this.selfId();
        sub =
          out > 0
            ? `<b>You're out!</b> Back in ${Math.ceil(out)} s`
            : carry
              ? `<b>You have the ${TEAM_NAMES[1 - team]} flag</b> — run it home!`
              : `You: team ${TEAM_NAMES[team]} · ${mine} hit${mine === 1 ? "" : "s"}`;
      } else if (ph === "result") {
        const [a, b] = m.score;
        head = a === b ? `LUMISOTA · draw ${a}–${b}` : `LUMISOTA · TEAM ${TEAM_NAMES[a > b ? 0 : 1].toUpperCase()} WINS`;
        sub = `You landed ${mine} hit${mine === 1 ? "" : "s"}`;
      }
      if (head)
        html = `<div style="font-size:18px;font-weight:700">${escapeHtml(head)}</div><div style="font-size:17px;font-weight:700">${sc}</div><div>${sub}</div>`;
    }
    if (!this.hud) {
      const e = (this.hud = document.createElement("div"));
      e.className = "panel ev-race sb-hud";
      e.style.cssText =
        "position:absolute;top:64px;left:50%;transform:translateX(-50%);padding:8px 18px;text-align:center;font-size:14px;pointer-events:none;min-width:300px;max-width:540px;display:none";
      this.o.hudRoot.append(e);
    }
    const show = !!html && !s.interior;
    this.hud.style.display = show ? "" : "none";
    if (show && html !== this.hudHtml) {
      this.hudHtml = html;
      this.hud.innerHTML = stripEmoji(html);
    }
  }

  /** the daily happening's matches at the square (world clock: the same for everyone online) */
  private scheduled(s: SimState): void {
    const h = this.o.active(s.time, "snowfight");
    if (!h || !this.fight.spots[0]) return;
    const now = this.now();
    let startMs: number;
    if (this.o.net.client.isOnline) startMs = ((seedT(h) - WORLD_EPOCH_MIN) / TIME_SCALE) * 1000;
    else {
      // offline: our clock and the trip clock run together; pin it once (re-pin after a sleep / skip)
      const guess = now - ((s.time - h.start) / TIME_SCALE) * 1000;
      const have = this.schedBase.get(h.id);
      startMs = have !== undefined && Math.abs(have - guess) < 3000 ? have : guess;
      this.schedBase.set(h.id, startMs);
    }
    const len = (ROUNDS * ROUND_S + (ROUNDS - 1) * BREAK_S) * 1000;
    const cycle = len + (GATHER_S + 30) * 1000;
    const endMs = startMs + ((h.end - h.start) / TIME_SCALE) * 1000;
    for (let k = 0; k < 6; k++) {
      const key = Math.round(startMs + GATHER_S * 1000 + k * cycle);
      if (key + len > endMs) break;
      if (now >= key - GATHER_S * 1000 && now < key + len + RESULT_S * 1000)
        this.fight.scheduled(0, key, Math.floor(hash01(Math.round(seedT(h)), k, 77) * 1e6)); // (lumifix) was a hard 14 s
    }
  }

  // ------------------------------------------------------------------ arena signs

  private makeSigns(): THREE.Group {
    const g = new THREE.Group();
    g.name = "snowfight-signs";
    const c = document.createElement("canvas");
    c.width = 256;
    c.height = 128;
    const x = c.getContext("2d")!;
    x.fillStyle = "#f4efe2";
    x.fillRect(0, 0, 256, 128);
    x.fillStyle = "#c8202a";
    x.fillRect(0, 0, 128, 14);
    x.fillStyle = "#2050c8";
    x.fillRect(128, 0, 128, 14);
    x.fillStyle = "#222";
    x.font = "bold 44px sans-serif";
    x.textAlign = "center";
    x.fillText("LUMISOTA", 128, 66);
    x.font = "22px sans-serif";
    x.fillText("snowball fight · E", 128, 104);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const board = new THREE.MeshLambertMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.45 }); // readable in the polar night
    const wood = new THREE.MeshLambertMaterial({ color: "#6b4a2e" });
    for (const sp of this.fight.spots) {
      const s = new THREE.Group();
      const px = sp.x - sp.az * 8.5,
        pz = sp.z + sp.ax * 8.5;
      s.position.set(px, this.o.world.heightAt(px, pz), pz);
      s.rotation.y = Math.atan2(sp.az, -sp.ax) + Math.PI / 2;
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.6, 0.1), wood);
      post.position.y = 0.8;
      const b = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.6, 0.05), board);
      b.position.y = 1.55;
      s.add(post, b);
      g.add(s);
    }
    return g;
  }

  // ------------------------------------------------------------------ per frame

  private previewArc(s: SimState): void {
    const p = s.player;
    const w = s.crime?.weapon?.id;
    if (w !== "snowball" || this.paused || s.interior || this.o.throws.winding || (p.mode !== "walk" && p.mode !== "ski") || this.outNow() > 0) {
      this.arcDots.count = 0;
      return;
    }
    const yaw = this.o.crime.attackYaw();
    const from = this.o.crime.view.handPos(_v, yaw);
    from.y = Math.max(from.y, p.y + 1.5);
    const v = this.velocity(s, 0.55, from, yaw, _v2);
    const [wx, wz] = this.wind(this.now());
    const b = { x: from.x, y: from.y, z: from.z, vx: v.x, vy: v.y, vz: v.z };
    const k = (this.big ? BIG : SMALL).k;
    const m = new THREE.Matrix4();
    let n = 0;
    for (let i = 1; i < 3 / H && n < DOTS; i++) {
      stepBall(b, k, wx, wz);
      if (b.y <= this.o.world.heightAt(b.x, b.z)) break;
      if (i % 4 === 0) this.arcDots.setMatrixAt(n++, m.makeTranslation(b.x, b.y, b.z));
    }
    this.arcDots.count = n;
    this.arcDots.instanceMatrix.needsUpdate = true;
  }

  update(dt: number, paused: boolean): void {
    const s = this.o.getState();
    this.paused = paused;
    const step = paused ? 0 : dt;
    this.local += step * 1000;
    const online = this.o.net.client.isOnline;
    if (online !== this.wasOnline) {
      // the clock changes under us: whatever was flying is gone
      this.wasOnline = online;
      this.balls.clear();
    }
    if (s.crime?.weapon?.id !== "snowball") this.big = false;
    this.tickScoop(s, step);
    this.gatherOthers();
    const now = this.now();
    this.flushQueue();
    if (!paused) {
      this.scheduled(s);
      this.fight.update(step);
      this.balls.update(now);
    }
    // forts at the nearest arena; rebuilt for each round
    const cam = this.o.camera.position;
    const arena = this.fight.arena(cam.x, cam.z);
    if (arena) {
      const site = this.forts.active;
      if (!site || Math.abs(site.x - arena.spot.x) > 0.01 || Math.abs(site.z - arena.spot.z) > 0.01)
        this.forts.build({ x: arena.spot.x, z: arena.spot.z, ax: arena.spot.ax, az: arena.spot.az });
      const r = this.fight.roundAt(arena, now);
      if (r >= 0 && this.roundSeen.get(arena.key) !== r) {
        if (this.roundSeen.has(arena.key)) this.forts.rebuild();
        this.roundSeen.set(arena.key, r);
        if (this.fight.teamOf(arena, this.selfId(), now) >= 0) {
          audio.play("whistle", null, { bus: "ui", gain: 0.5 });
          this.o.toast(r === 0 ? "Lumisota: GO!" : `Round ${r + 1}: GO! The forts are back up.`, "good");
        }
      }
      for (let t = 0; t < 2; t++) this.forts.showFlag(t, !arena.flag[t]);
    } else if (this.forts.active) this.forts.sinkAway(); // (lumifix) was clear(): popped out in view
    this.forts.update(step, cam.x, cam.z);
    // my match: leaving the arena, flag home
    const m = this.myMatch();
    if (m) {
      const p = s.player;
      const ph = this.fight.phase(m, now);
      const d = Math.hypot(p.x - m.spot.x, p.z - m.spot.z);
      if ((d > 48 || s.interior) && ph !== "result") {
        this.leaveT += step;
        if (this.leaveT > 3) {
          this.leaveT = 0;
          this.fight.leave(m);
          this.o.toast("You leave the snowball fight. A local takes your place in the fort.", "info");
        }
      } else this.leaveT = 0;
      const team = this.fight.teamOf(m, this.selfId(), now);
      if (team >= 0 && m.flag[1 - team] === this.selfId() && ph === "round") {
        const f = this.forts.flagAt(team, [0, 0]);
        if (Math.hypot(f[0] - p.x, f[1] - p.z) < 2.6) {
          this.fight.event(m, "cap", 1 - team);
          this.fight.stats.caps++;
          audio.play("cheer", null, { bus: "ui", gain: 0.35 });
          this.o.toast(`Flag captured! +3 for ${TEAM_NAMES[team]}.`, "good");
        }
      }
    }
    // big snowball in hand: a bigger ball
    const held = (this.o.crime.view as unknown as { held: { id: string; holder: THREE.Group } | null }).held;
    if (held?.id === "snowball")
      for (const c of held.holder.children) {
        c.userData.sbBase ??= c.scale.x;
        c.scale.setScalar(c.userData.sbBase * (this.big ? 1.7 : 1));
      }
    const me = this.selfBody();
    this.reactions.update(step, s.player.x, s.player.y, s.player.z, !!me);
    this.splats.update(step);
    this.puffs.update(step);
    this.camSnow.update(dt);
    this.previewArc(s);
    this.hudPanel(s);
  }

  /** debug / tests: window.__leviSnow */
  debug(): Record<string, unknown> {
    const now = this.now();
    const m = this.myMatch();
    return {
      now,
      scoop: this.scoop ? { ...this.scoop } : null,
      big: this.big,
      out: this.outNow(),
      stats: this.stats,
      balls: this.balls.list.map((b) => ({ owner: b.owner, npc: b.npc, t0: b.t0, x: +b.x.toFixed(3), y: +b.y.toFixed(3), z: +b.z.toFixed(3), steps: b.steps })),
      ballStats: this.balls.stats,
      splats: this.splats.active,
      splatStats: this.splats.stats,
      reactions: this.reactions.stats,
      forts: { standing: this.forts.standing, ...this.forts.stats },
      camSnow: this.camSnow.shown,
      spots: this.fight.spots.map((s) => ({ id: s.id, name: s.name, x: +s.x.toFixed(1), z: +s.z.toFixed(1) })),
      fight: this.fight.stats,
      match: m
        ? {
            key: m.key,
            phase: this.fight.phase(m, now),
            score: m.score,
            hits: [...m.hits],
            flag: m.flag,
            players: [...this.fight.players(m, now)],
            log: m.log.length,
          }
        : null,
      matches: [...this.fight.matches.values()].map((q) => ({ key: q.key, spot: q.spot.id, phase: this.fight.phase(q, now), score: q.score, sched: q.sched })),
    };
  }
}
