import type { QuestOp } from "../net/protocol";
import { keyText } from "../ui/keyLayout";
import { artMaterial } from "../art/hooks";
import { boardGeometry } from "../world/signFace";
import * as THREE from "three";
import { flightDrop, lyingAt } from "../world/drawnRoofs";
import { landingY } from "../world/landing";
import { meshSolidToWalkers } from "../world/walkerSolids";
import type { World } from "../types";
import type { NpcSystem, Body } from "../npc";
import type { Command, SimState, SimInput } from "../sim";
import type { Net } from "../net";
import type { Avatar } from "../player/avatar";
import { aimDots } from "../player/aimDots";
import type { CrimeGlue } from "../player/crime";
import type { ThrowGlue } from "../player/throwables";
import type { CameraRig } from "../player/cameraRig";
import type { Places } from "../events/places";
import type { Pose } from "../npc/rig";
import type { Look } from "../npc/rigTypes";
import { crashPose } from "../npc/anim";
import { tossPose } from "../player/throwables";
import { senderNear } from "../net/heard";
import { remoteToss, type RemotePlayer } from "../net/remotes";
import { audio } from "../audio";
import { PUFF_UP_M, SnowPuffs } from "../fx/snowPuff";
import { weather, weatherAt } from "../render/weather";
import { PRIORITY, registerAction } from "../player/actions";
import { ladderClimbing } from "../sim/climb";
import { TOUCH } from "../ui/device";
import { escapeHtml } from "../ui/escapeHtml.ts";
import { stripEmoji } from "../ui/theme";
import { racePanel } from "../ui/racePanel";
import { roundScoop } from "./roundScoop";
import { reportScore } from "../scores/report";
import { WORLD_EPOCH_MIN } from "../net/worldClock";
import { TIME_SCALE } from "../sim/state";
import { seedT, type Happening } from "../events/schedule";
import { hash01 } from "../npc/rng";
import { BIG, Balls, H, leavesMark, SMALL, qPos, qVel, stepBall, type Ball, type BallHit } from "./balls";
import { CamSnow, Splats } from "./splats";
import type { Wearer } from "./stuckSnow";
import { Reactions } from "./reactions";
import { Forts } from "./forts";
import { BREAK_S, Fight, GATHER_S, RESULT_S, ROUNDS, ROUND_S, SEEN_M, SIDE, TEAM_COL, TEAM_NAMES, aimAt, type Match } from "./fight";
import { FightSync } from "./history";
import { FIGHT_QID, SNOW_QID, modT, unwrapT } from "./proto";
import { WEAPONS } from "../combat/weapons";
import { filmPlaying } from "../cutscene/holdSkip";

/** seconds: longer than a ball is in the air */
const MUTED_FLIGHT_S = 4;
/** metres beside its path: wind, and a change of speed while it flies */
const MUTED_ASIDE = 6;
const THROW_EARLY_MS = 1500;
const THROW_LATE_MS = 5000;
const HIT_LATE_MS = 20_000;
const THROWS_EACH = 12;
const STRUCK_KEPT = 32;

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
  active: (now: number, kind: string) => Happening | null;
  commands: Command[];
  getState: () => SimState;
  hudRoot: HTMLElement;
  toast: (text: string, kind?: "info" | "good" | "bad" | "drunk") => void;
  clockOffset: () => number;
  characterId: () => string;
  camera: THREE.Camera;
}

const SCOOP_S = 0.8,
  PILE_S = 0.45,
  BIG_S = 1.9;
const THROW_GAP = 0.35;
const BUILT_BLOCK = 100_000;

export interface BuiltFortTarget {
  hit(x: number, y: number, z: number, r: number, n: THREE.Vector3): number;
  inFort(x: number, z: number): boolean;
  damage(idx: number, dmg: number, fx: number, fz: number, mine: boolean): boolean;
}
const QUEUE_MAX = 8;

interface Scoop {
  t: number;
  dur: number;
  holding: boolean;
  big: boolean;
  packing: boolean;
}

const _v = new THREE.Vector3(),
  _v2 = new THREE.Vector3();
const DOTS = 36;

const UP = new THREE.Vector3(0, 1, 0);

/** Which side of somebody at `who` a ball struck: where it is, and where it came from. */
function struckSide(h: BallHit, who: { x: number; z: number }): { x: number; z: number } {
  const dx = h.x - who.x,
    dz = h.z - who.z,
    d = Math.hypot(dx, dz) || 1;
  return { x: dx / d + h.nx, z: dz / d + h.nz };
}

/** The player's own figure, in the space of the avatar's root. */
class OwnFigure implements Wearer {
  private readonly at = { x: 0, y: 0, z: 0, yaw: 0 };
  constructor(private avatar: Avatar) {}
  get held() {
    this.at.yaw = this.avatar.renderedYaw;
    return this.at;
  }
  get drawnPose() {
    return this.avatar.pose;
  }
  get renderedLook() {
    return this.avatar.renderedLook;
  }
  get headless() {
    return this.avatar.headless;
  }
}

export class SnowballGlue {
  private readonly me: OwnFigure;
  readonly balls: Balls;
  readonly splats: Splats;
  readonly fight: Fight;
  private sync: FightSync;
  readonly forts: Forts;
  builtForts: BuiltFortTarget | null = null;
  readonly reactions: Reactions;
  private puffs: SnowPuffs;
  private camSnow: CamSnow;
  private local = 0;
  private wasOnline = false;
  private scoop: Scoop | null = null;
  private big = false;
  private firstScoop = true;
  private lastThrow = -1e9;
  private paused = false;
  private remoteAnim = new Map<number, { scoop: number; scoopFrom: number; thr: number }>();
  /** Balls that hit a friend on this screen, before the friend's own word of the hit came. */
  private struck: Ball[] = [];
  private hud: HTMLDivElement | null = null;
  private hudHtml = "";
  private arcDots: THREE.InstancedMesh;
  private hitToastT = -1e9;
  private leaveT = 0;
  private fighterId = "";
  private roundSeen = new Map<number, number>();
  private schedBase = new Map<string, number>();
  private signs: THREE.Group;
  readonly stats = { scoops: 0, bigScoops: 0, thrown: 0, sent: 0, recvThrows: 0, recvHits: 0, myHitsOnPlayers: 0, hitBy: 0, headHits: 0, out: 0, rewards: 0 };
  readonly lastHits: { by: number; head: boolean; t: number; npc: number }[] = [];

  get field(): { x: number; z: number } | undefined {
    return this.fight.spots[0];
  }

  constructor(private o: SnowballOptions) {
    this.me = new OwnFigure(o.avatar);
    this.splats = new Splats(o.scene);
    o.npcs.setOnDrawn(this.splats.drawnVillager);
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
        return { x: p.x, y: s.player.y, z: p.z };
      },
      watched: (at) => this.fight.joined !== 0 || Math.hypot(at.x - o.camera.position.x, at.z - o.camera.position.z) <= SEEN_M,
      near: (id, at, metres) => {
        const r = o.net.remotes.map.get(id);
        return !(r?.cur || r?.samples.length) || senderNear(o.net.remotes.map, id, at.x, at.z, metres);
      },
      other: (id) => {
        const r = o.net.remotes.map.get(id);
        const c = r?.cur;
        return r && r.visible && c && !c.interior ? { x: c.x, y: c.y, z: c.z } : null;
      },
      say: (t, x, y, z) => o.npcs.say(t, x, y, z),
    });
    this.sync = new FightSync({
      fight: this.fight,
      now: () => this.now(),
      selfId: () => this.selfId(),
      online: () => o.net.client.isOnline,
      others: () => o.net.remotes.map,
      send: (op, data) => this.send(op, FIGHT_QID, data, 1),
      tell: (op, data) => !this.queue.length && o.net.sendCatchUp(op, FIGHT_QID, data),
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
        fortHit: (x, y, z, r, n) => {
          const i = this.forts.hit(x, y, z, r, n);
          if (i >= 0 || !this.builtForts) return i;
          const j = this.builtForts.hit(x, y, z, r, n);
          return j >= 0 ? BUILT_BLOCK + j : -1;
        },
        inFort: (x, z) => this.forts.inFort(x, z) || !!this.builtForts?.inFort(x, z),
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
    this.arcDots = aimDots(DOTS, 0.035);
    o.scene.add(this.arcDots);
    this.signs = this.makeSigns();
    o.scene.add(this.signs);
    (o.npcs as { extras: ((c: import("../npc/common").Ctx) => void)[] }).extras.push((c) => this.fight.draw(c));
    this.hook();
    this.registerActions();
  }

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

  private tok = 4;
  private tokT = 0;
  private queue: { op: QuestOp; qid: string; data: (number | string)[]; until: number }[] = [];
  private refill(): void {
    const t = performance.now();
    this.tok = Math.min(4, this.tok + ((t - (this.tokT || t)) / 1000) * 2.2);
    this.tokT = t;
  }
  private send(op: QuestOp, qid: string, data: (number | string)[], prio: 0 | 1): boolean {
    if (!this.o.net.client.isOnline) return false;
    this.refill();
    if (this.queue.length === 0 && this.tok >= (prio ? 1 : 2.5)) {
      if (this.o.net.sendQuest(op, qid, data)) {
        this.tok -= 1;
        return true;
      }
      if (!prio) return false;
    }
    if (!prio) return false;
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
      if (!this.o.net.sendQuest(q.op, q.qid, q.data)) break;
      this.queue.shift();
      this.tok -= 1;
    }
  }
  private starved(): boolean {
    if (!this.o.net.client.isOnline) return false;
    this.refill();
    return this.tok < 1 || this.queue.length > 0;
  }

  private hook(): void {
    const o = this.o;
    o.throws.snowball = {
      velocity: (s, charge, from, yaw, out) => this.velocity(s, charge, from, yaw, out),
      fire: (s, from, v, charge) => {
        void charge;
        return this.fire(s, from, v);
      },
      busy: () => this.busy(),
    };
    o.crime.snowballThrow = (s, from, yaw) => {
      const v = this.velocity(s, 0.55, from, yaw, new THREE.Vector3());
      return this.fire(s, from, v);
    };
    o.crime.snowballBusy = () => this.busy();
    o.crime.ghostSnowballs = false;
    o.crime.snowballArc = true;
    const prevToss = o.avatar.toss;
    o.avatar.toss = (t, mode) => this.localPose(t, mode) ?? prevToss?.(t, mode) ?? null;
    const prevRemote = remoteToss.pose;
    remoteToss.pose = (id, p) => this.remotePose(id, p) ?? prevRemote?.(id, p) ?? null;
    o.net.listenQuest(SNOW_QID, (id, _nick, op, data) => this.recvSnow(id, op, data));
    o.net.listenQuest(FIGHT_QID, (id, _nick, op, data) => {
      if (id === o.net.selfId || !Array.isArray(data)) return;
      const unwrap = (t: number) => unwrapT(t, this.now());
      if (this.sync.receive(id, op, data as (number | string)[], unwrap)) return;
      if (data.every((v) => typeof v === "number")) this.fight.receive(id, op, data as number[], unwrap);
    });
    const prevWelcome = o.net.onWelcome;
    o.net.onWelcome = (room, resumed) => {
      prevWelcome?.(room, resumed);
      this.sync.welcome(room, resumed);
    };
  }

  private registerActions(): void {
    registerAction({
      id: "crime:snowball",
      priority: 120,
      minor: true,
      label: (s) => (this.canScoop(s) ? "" : null),
      holdLabel: (s) => (this.canScoop(s) && !TOUCH ? "Scoop a snowball" : null),
      // on desktop a tap on open snow is not a scoop, it reaches whatever else E has here; holding scoops
      run: (s) => (TOUCH ? this.startScoop(s, false, false) : false),
      hold: (s) => void this.startScoop(s, false, true),
      release: () => this.release(),
      latches: () => !!this.scoop?.holding,
    });
    registerAction(
      roundScoop(
        () => TOUCH && this.inRound(),
        (s) => this.canScoop(s),
        (s) => this.startScoop(s, false, false),
      ),
    );
    registerAction({
      id: "snowball:fight",
      priority: PRIORITY.event,
      label: (s) => this.fightLabel(s),
      run: (s) => this.fightRun(s),
    });
  }

  canScoop(s: SimState): boolean {
    const p = s.player;
    if (s.interior || s.blackout || ladderClimbing(s) || (s.brawl?.downT ?? 0) > 0 || this.scoop || filmPlaying()) return false;
    if (p.mode !== "walk" && !(p.mode === "ski" && p.speed < 0.8)) return false;
    if (p.mode === "walk" && p.speed > 2.5) return false;
    if (s.crime?.weapon || s.carry?.hand || p.bench || p.butt) return false;
    if (p.onRoad || this.o.world.isOnRoad(p.x, p.z)) return false;
    if (this.outNow() > 0) return false;
    return true;
  }

  startScoop(s: SimState, big: boolean, holding: boolean): boolean {
    if (!this.canScoop(s)) return false;
    const pile = this.nearPile(s);
    this.scoop = { t: 0, dur: pile ? PILE_S : SCOOP_S, holding, big, packing: false };
    const p = s.player;
    audio.play("crunch", { x: p.x, y: p.y + 0.3, z: p.z }, { gain: 0.5, pitch: 1.2 });
    this.send("pass", SNOW_QID, [4, Math.round(p.x * 100), Math.round(p.z * 100), big ? 19 : 8], 0);
    return true;
  }

  press(): boolean {
    const s = this.o.getState();
    return this.startScoop(s, false, true);
  }
  release(): void {
    if (this.scoop) this.scoop.holding = false;
  }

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
    if (ladderClimbing(s) || s.interior || (s.brawl?.downT ?? 0) > 0 || (p.mode !== "walk" && p.mode !== "ski") || s.crime?.weapon || s.carry?.hand) {
      this.scoop = null;
      return;
    }
    sc.t += dt;
    if (sc.t >= sc.dur && !sc.packing) {
      if (sc.big || sc.holding) sc.packing = true;
      else return this.finishScoop(s, false);
    }
    if (sc.packing) {
      if (!sc.big && !sc.holding) return this.finishScoop(s, false);
      if (sc.t >= BIG_S) return this.finishScoop(s, true);
      if (Math.floor(sc.t * 3) !== Math.floor((sc.t - dt) * 3)) audio.play("crunch", { x: p.x, y: p.y + 0.4, z: p.z }, { gain: 0.35, pitch: 0.9 });
    }
  }

  private finishScoop(s: SimState, big: boolean): void {
    this.scoop = null;
    const how = TOUCH ? "Throw button: throw it." : "Q: throw it (hold for power).";
    const text = this.firstScoop ? (big ? `It could knock over a drunk. ${how}` : `A handful of snow. ${how}`) : undefined;
    this.firstScoop = false;
    if (!text && s.crime && !s.crime.weapon && !s.carry?.hand) s.crime.weapon = { id: "snowball", dur: WEAPONS.snowball.dur };
    else this.o.commands.push({ type: "crime", cmd: { a: "take", w: "snowball", ...(text ? { text } : {}) } });
    this.big = big;
    this.stats.scoops++;
    if (big) this.stats.bigScoops++;
    const p = s.player;
    audio.play("crunch", { x: p.x, y: p.y + 0.5, z: p.z }, { gain: 0.45, pitch: big ? 0.8 : 1.4 });
  }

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

  private fire(s: SimState, from: THREE.Vector3, v: THREE.Vector3): boolean {
    if (s.interior) return false;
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
      (m || !this.mutedAhead(x, z, vx, vz)) &&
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

  /** The one who is hit works out the hit, so a ball on its way to a muted player is not told to the others. */
  private mutedAhead(x: number, z: number, vx: number, vz: number): boolean {
    return this.o.net.remotes.list.some((r) => {
      if (!r.muted || !r.cur || r.cur.interior) return false;
      const dx = r.cur.x - x,
        dz = r.cur.z - z;
      const rx = vx - r.velocityX,
        rz = vz - r.velocityZ;
      const v = Math.hypot(rx, rz) || 1;
      const along = (dx * rx + dz * rz) / v;
      return along > -MUTED_ASIDE && along < v * MUTED_FLIGHT_S && Math.abs(dx * rz - dz * rx) / v < MUTED_ASIDE;
    });
  }

  private inMyFight(id: number): boolean {
    const m = this.myMatch();
    return !!m && this.fight.teamOf(m, id) >= 0;
  }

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

  private selfBody(): { x: number; y: number; z: number; h: number } | null {
    const s = this.o.getState();
    const p = s.player;
    if (s.interior || (p.mode !== "walk" && p.mode !== "ski" && p.mode !== "crashed") || this.outNow() > 0) return null;
    const r = this.o.avatar.root.position;
    const down = (s.brawl?.downT ?? 0) > 0 || p.mode === "crashed";
    return { x: r.x, y: p.y, z: r.z, h: down ? 0.5 : this.scoop ? 1.2 : 1.8 };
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
      this.others.push({ id, x: r.held.x, y: c.y, z: r.held.z, h: c.mode === "crashed" ? 0.5 : 1.8 });
    }
  }

  private onHit(b: Ball, h: BallHit): void {
    const at = { x: h.x, y: h.y, z: h.z };
    const fx = -h.nx,
      fz = -h.nz;
    const size = b.big ? 0.55 : 0.36;
    const soft = (g = 0.4) => audio.play("thump", at, { gain: g * (b.big ? 1.3 : 1), pitch: b.big ? 1.25 : 1.7 });
    switch (h.kind) {
      case "snow":
        this.puffs.spawn(h.x, h.z, b.big ? 0.7 : 0.45, b.vx * 0.05, b.vz * 0.05, lyingAt(h.x, h.y, h.z) + PUFF_UP_M);
        soft(0.25);
        break;
      case "ground":
        this.puffs.spawn(h.x, h.z, 0.35, b.vx * 0.05, b.vz * 0.05, lyingAt(h.x, h.y, h.z) + PUFF_UP_M);
        this.splats.surface(h.x, h.y + 0.01, h.z, _v.set(h.nx, h.ny, h.nz), size * 0.8, "ground");
        soft(0.3);
        break;
      case "wall":
      case "car":
      case "police":
      case "prop":
        this.puffs.spawn(h.x, h.z, b.big ? 0.6 : 0.4, h.nx * 2, h.nz * 2, h.y);
        if (leavesMark(h)) this.splats.surface(h.x, h.y, h.z, _v.set(h.nx, h.ny, h.nz), size, h.kind === "wall" ? "wall" : "car");
        soft(h.kind === "wall" ? 0.45 : 0.5);
        if (h.kind === "car" || h.kind === "police") audio.play("clunk", at, { gain: 0.18, pitch: 0.7 });
        if (h.kind === "police") this.reactions.policeCar(h.x, h.y, h.z, b.mine);
        break;
      case "fort":
        this.puffs.spawn(h.x, h.z, b.big ? 0.8 : 0.5, h.nx * 2, h.nz * 2, h.y);
        if (h.block !== undefined && h.block >= BUILT_BLOCK) this.builtForts?.damage(h.block - BUILT_BLOCK, b.big ? 2 : 1, -h.nx, -h.nz, b.mine);
        else if (h.block !== undefined && this.forts.damage(h.block, b.big ? 2 : 1, -h.nx, -h.nz)) audio.play("crunch", at, { gain: 0.6, pitch: 0.7 });
        soft(0.45);
        break;
      case "body": {
        const bd = h.body!;
        this.puffs.spawn(h.x, h.z, 0.4, fx * 1.5, fz * 1.5, h.y);
        this.splatBody(bd, bd.look, h, size);
        soft(0.5);
        if (b.npc !== -2) this.reactions.hit(bd, h.head, fx, fz, b.mine, b.big);
        break;
      }
      case "fighter": {
        const m = this.fight.matchOfFighter(h.x, h.z);
        this.puffs.spawn(h.x, h.z, 0.4, fx * 1.5, fz * 1.5, h.y);
        if (m && h.slot !== undefined) {
          this.splatBody(m.bodies[h.slot], m.looks[h.slot], h, size);
          if (b.mine) this.fight.npcHit(m, h.slot, this.selfId(), h.head, b.t0 + b.steps * H * 1000, true);
          this.fight.fighterSays(m, h.slot);
        }
        soft(0.5);
        break;
      }
      case "remote": {
        const r = this.o.net.remotes.map.get(h.remote!);
        this.puffs.spawn(h.x, h.z, 0.45, fx * 1.5, fz * 1.5, h.y);
        if (r?.cur) {
          const side = struckSide(h, r.held);
          this.splats.onPlayer(r, h.y, side.x, side.z, size * 0.8);
        }
        this.struck.push(b);
        if (this.struck.length > STRUCK_KEPT) this.struck.shift();
        soft(0.55);
        break;
      }
      case "self":
        this.hitMe(b, h);
        break;
    }
  }

  private splatBody(bd: Body, look: Look | null | undefined, h: BallHit, size: number): void {
    if (look) {
      const side = struckSide(h, bd);
      this.splats.onVillager(look, h.y - bd.y, side.x, side.z, size * 0.8);
      return;
    }
    const up = h.y - bd.y;
    const at = new THREE.Vector3(h.x - bd.x, 0, h.z - bd.z).applyAxisAngle(UP, -bd.yaw);
    const out = new THREE.Vector3(h.nx, 0, h.nz).applyAxisAngle(UP, -bd.yaw);
    this.splats.animal(size * 0.75, (m) => {
      m.position.copy(at).applyAxisAngle(UP, bd.yaw);
      m.position.x += bd.x;
      m.position.y = bd.y + up;
      m.position.z += bd.z;
      _v2.copy(out).applyAxisAngle(UP, bd.yaw).add(m.position);
      m.lookAt(_v2);
      return this.o.npcs.bodies.includes(bd);
    });
  }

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
    const { root } = this.o.avatar;
    const side = struckSide(h, root.position);
    this.splats.onPlayer(this.me, h.y - root.position.y, side.x, side.z, b.big ? 0.44 : 0.29, root);
    if (h.head) this.camSnow.hit(b.big ? 1.4 : 1);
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
          text: b.big ? "A snowball the size of a grapefruit. Down you go." : "A snowball to the goggles. Yard sale.",
        },
      });
    } else {
      const k = (b.big ? 1.5 : 0.8) * (h.head ? 1.2 : 1) * (p.mode === "ski" ? 0.5 : 1);
      p.stumbleX += fx * k + (s.carry?.hand ? fx * 1.6 : 0);
      p.stumbleZ += fz * k + (s.carry?.hand ? fz * 1.6 : 0);
      p.vx += fx * k * 0.5;
      p.vz += fz * k * 0.5;
    }
    const fl = Math.max(0, Math.min(150, Math.round((b.steps * H * 1000) / 50)));
    const tHit = Math.round(b.t0) + fl * 50;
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

  private recvSnow(id: number, op: string, data: unknown[]): void {
    if (id === this.o.net.selfId || !Array.isArray(data) || !data.every((v) => typeof v === "number")) return;
    const d = data as number[];
    const now = this.now();
    if (op === "prog" && (d[0] === 1 || d[0] === 2) && d.length >= 8) {
      const t0 = unwrapT(d[7], now);
      if (t0 > now + THROW_EARLY_MS || t0 < now - THROW_LATE_MS || this.balls.list.filter((b) => b.owner === id && !b.done).length >= THROWS_EACH) return;
      const x = d[1] / 100,
        y = d[2] / 100,
        z = d[3] / 100;
      const s = this.o.getState();
      if (s.interior || Math.hypot(x - s.player.x, z - s.player.z) > 300) return;
      const [wx, wz] = this.wind(t0);
      const m = this.fight.matchOfFighter(x, z);
      if (this.o.net.isMuted(id) && !this.inMyFight(id)) return;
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
      const me = d[1] !== 0 && d[1] === this.selfId();
      if (me && this.local - Math.max(0, this.lastThrow) > HIT_LATE_MS) return;
      this.stats.recvHits++;
      const t0 = unwrapT(d[2], now);
      const slot = (d[7] & 15) - 1;
      const tHit = t0 + (d[7] >> 4) * 50;
      const b = this.balls.find(d[1], t0) ?? (slot >= 0 ? (this.balls.list.find((q) => q.npc === slot && Math.abs(q.t0 - t0) < 3) ?? null) : null);
      const x = d[4] / 100,
        y = d[5] / 100,
        z = d[6] / 100;
      const predicted = this.struck.some((q) => q.hit?.remote === id && q.owner === d[1] && Math.abs(q.t0 - t0) <= 2 && (slot < 0 || q.npc === slot));
      if (b && !b.done) b.done = true;
      const r = this.o.net.remotes.map.get(id);
      if (!predicted && r?.cur && r.visible) {
        this.puffs.spawn(x, z, 0.5, 0, 0, y);
        if (b) this.splats.onPlayer(r, y, -b.vx, -b.vz, 0.3);
        else {
          const from = slot >= 0 ? null : me ? this.o.getState().player : this.o.net.remotes.map.get(d[1])?.held;
          this.splats.onPlayer(r, y, (from?.x ?? x) - r.held.x, (from?.z ?? z) - r.held.z, 0.3);
        }
        audio.play("thump", { x, y, z }, { gain: 0.5, pitch: 1.6 });
      }
      if (me) {
        this.stats.myHitsOnPlayers++;
        const tnow = performance.now();
        if (tnow - this.hitToastT > 4000) {
          this.hitToastT = tnow;
          this.o.toast(`Direct hit on ${this.nickOf(id)}${d[3] ? ". In the face" : ""}!`, "good");
        }
      }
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

  private scoopPose(t: Pose, u: number, time: number): void {
    const dig = Math.min(1, u * 2.5);
    t.boardCarry = false;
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

  private leaveFightOfAnother(): void {
    const m = this.myMatch();
    if (m && this.o.characterId() !== this.fighterId) this.fight.leave(m);
  }

  private joinFight(m: Match): number {
    this.fighterId = this.o.characterId();
    return this.fight.join(m);
  }

  private inRound(): boolean {
    const m = this.myMatch();
    return !!m && this.fight.phase(m, this.now()) === "round";
  }

  private myMatch(): Match | null {
    return this.fight.joined ? (this.fight.matches.get(this.fight.joined) ?? null) : null;
  }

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
    return this.flagInReach(s, m, team, now) ? `Grab the ${TEAM_NAMES[1 - team]} flag` : null;
  }

  private flagInReach(s: SimState, m: Match, team: number, now: number): boolean {
    const p = s.player;
    const enemy = 1 - team;
    if (s.interior || (p.mode !== "walk" && p.mode !== "ski") || !this.forts.active) return false;
    if (this.fight.phase(m, now) !== "round" || m.flag[enemy] || this.outNow() > 0 || m.flag[team] === this.selfId()) return false;
    const f = this.forts.flagAt(enemy, [0, 0]);
    return Math.hypot(f[0] - p.x, f[1] - p.z) < 2.4;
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
      this.o.toast(`Lumisota! A hit puts you out for a moment. Bring their flag home for ${3} points.`, "good");
      this.joinFight(m);
      return true;
    }
    const me = this.selfId();
    const team = this.fight.teamOf(m, me, now);
    if (team < 0) {
      const t = this.joinFight(m);
      this.o.toast(`You're on team ${TEAM_NAMES[t]}. Scoop with R, throw with R.`, "good");
      return true;
    }
    if (this.flagInReach(s, m, team, now)) {
      this.fight.event(m, "grab", 1 - team);
      this.o.toast(`You've got the ${TEAM_NAMES[1 - team]} flag! Run it home.`, "good");
      audio.play("whoosh", null, { gain: 0.4, pitch: 0.8 });
      return true;
    }
    return false;
  }

  private result(m: Match, won: boolean, draw: boolean, hits: number): void {
    const [a, b] = m.score;
    const line = draw ? `a ${a}–${b} draw` : `Team ${TEAM_NAMES[a > b ? 0 : 1]} wins ${Math.max(a, b)}–${Math.min(a, b)}`;
    this.stats.rewards++;
    if (hits > 0) reportScore("town.snowball", hits, `${m.spot.name}`);
    if (won) {
      this.o.commands.push({
        type: "crime",
        cmd: {
          a: "gain",
          amount: 40,
          text: `🏆 Lumisota: ${line}! €40 for you, ${hits} hit${hits === 1 ? "" : "s"}.`,
          kind: "good",
        },
      });
    } else if (draw)
      this.o.commands.push({
        type: "crime",
        cmd: {
          a: "gain",
          amount: 20,
          text: `Lumisota: ${line}. €20 for you, ${hits} hit${hits === 1 ? "" : "s"}.`,
          kind: "info",
        },
      });
    else
      this.o.commands.push({
        type: "crime",
        cmd: {
          a: "gain",
          amount: 10,
          text: `Lumisota: ${line}. €10 for turning up, ${hits} hit${hits === 1 ? "" : "s"}.`,
          kind: "info",
        },
      });
    this.o.getState().stats.fun += won ? 25 : 15;
  }

  private readonly outside = (w: Wearer): boolean => {
    if (w === this.me) return true;
    const r = w as RemotePlayer;
    return this.o.net.remotes.map.get(r.id) === r && !!r.cur && !r.cur.interior && r.cur.mode !== "inside";
  };

  followPlayers(): void {
    this.splats.followPlayers(this.outside);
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
            : `LUMISOTA · round ${r + 2}/${m.rounds} in ${mmss(rs + (m.roundS + BREAK_S) * 1000 - now)}`;
        const out = this.outNow();
        const carry = m.flag[1 - team] === this.selfId();
        sub =
          out > 0
            ? `<b>You're out!</b> Back in ${Math.ceil(out)} s`
            : carry
              ? `<b>You have the ${TEAM_NAMES[1 - team]} flag</b>: run it home!`
              : `You: team ${TEAM_NAMES[team]} · ${mine} hit${mine === 1 ? "" : "s"}`;
      } else if (ph === "result") {
        const [a, b] = m.score;
        head = a === b ? `LUMISOTA · draw ${a}–${b}` : `LUMISOTA · TEAM ${TEAM_NAMES[a > b ? 0 : 1].toUpperCase()} WINS`;
        sub = `You landed ${mine} hit${mine === 1 ? "" : "s"}`;
      }
      if (head)
        html = `<div style="font-size:18px;font-weight:700">${escapeHtml(head)}</div><div style="font-size:17px;font-weight:700">${sc}</div><div>${sub}</div>`;
    }
    this.hud ??= racePanel(this.o.hudRoot, "sb-hud");
    const show = !!html && !s.interior;
    this.hud.style.display = show ? "" : "none";
    if (show && html !== this.hudHtml) {
      this.hudHtml = html;
      this.hud.innerHTML = keyText(stripEmoji(html));
    }
  }

  private scheduled(s: SimState): void {
    const h = this.o.active(s.time, "snowfight");
    if (!h || !this.fight.spots[0]) return;
    const now = this.now();
    let startMs: number;
    if (this.o.net.client.isOnline) startMs = ((seedT(h) - WORLD_EPOCH_MIN) / TIME_SCALE) * 1000;
    else {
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
        this.fight.scheduled(0, key, Math.floor(hash01(Math.round(seedT(h)), k, 77) * 1e6));
    }
  }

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
    x.fillText("snowball fight", 128, 104);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const board = artMaterial("signs", new THREE.MeshLambertMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.45 }));
    const wood = new THREE.MeshLambertMaterial({ color: "#6b4a2e" });
    for (const sp of this.fight.spots) {
      const s = new THREE.Group();
      const px = sp.x - sp.az * 8.5,
        pz = sp.z + sp.ax * 8.5;
      s.position.set(px, this.o.world.heightAt(px, pz), pz);
      s.rotation.y = Math.atan2(sp.az, -sp.ax) + Math.PI / 2;
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.1, 1.6, 0.1), wood);
      post.position.y = 0.8;
      const b = new THREE.Mesh(boardGeometry(1.2, 0.6, 0.12), board);
      b.position.y = 1.55;
      s.add(post, b);
      g.add(s);
      meshSolidToWalkers(s, (x, z) => this.o.world.heightAt(x, z));
    }
    return g;
  }

  private previewArc(s: SimState): void {
    const p = s.player;
    const w = s.crime?.weapon?.id;
    if (w !== "snowball" || this.paused || s.interior || this.o.throws.winding || (p.mode !== "walk" && p.mode !== "ski") || this.outNow() > 0) {
      this.arcDots.count = 0;
      return;
    }
    const from = this.o.crime.view.handPos(_v, this.o.crime.attackYaw());
    from.y = Math.max(from.y, p.y + 1.5);
    const v = this.velocity(s, 0.55, from, this.o.rig.yaw, _v2);
    const [wx, wz] = this.wind(this.now());
    const b = { x: from.x, y: from.y, z: from.z, vx: v.x, vy: v.y, vz: v.z };
    const k = (this.big ? BIG : SMALL).k;
    const m = new THREE.Matrix4();
    let n = 0;
    for (let i = 1; i < 3 / H && n < DOTS; i++) {
      stepBall(b, k, wx, wz);
      if (b.y <= landingY(this.o.world, b.x, b.z, b.y - b.vy * H)) break;
      if (i % 4 === 0) this.arcDots.setMatrixAt(n++, m.makeTranslation(b.x, b.y - flightDrop(b.x, b.y, b.z), b.z));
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
      this.wasOnline = online;
      this.balls.clear();
    }
    if (s.crime?.weapon?.id !== "snowball") this.big = false;
    this.tickScoop(s, step);
    this.gatherOthers();
    const now = this.now();
    this.flushQueue();
    if (!paused) {
      this.leaveFightOfAnother();
      this.scheduled(s);
      this.sync.update(step);
      this.fight.update(step);
      this.balls.update(now);
    }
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
          this.o.toast(r === 0 ? "Lumisota: GO!" : `Round ${r + 1}: GO!`, "good");
        }
      }
      for (let t = 0; t < 2; t++) this.forts.showFlag(t, !arena.flag[t]);
    } else if (this.forts.active) this.forts.sinkAway();
    this.forts.update(step, cam.x, cam.z);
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
          this.o.toast("A local takes your place in the fort.", "info");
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
    const held = this.o.crime.view.heldItem;
    if (held?.id === "snowball")
      for (const c of held.holder.children) {
        c.userData.sbBase ??= c.scale.x;
        c.scale.setScalar(c.userData.sbBase * (this.big ? 1.7 : 1));
      }
    const me = this.selfBody();
    this.reactions.update(step, s.player.x, s.player.y, s.player.z, !!me);
    this.splats.update(step);
    this.splats.beforeCrowd();
    this.puffs.update(step);
    this.camSnow.update(dt);
    this.previewArc(s);
    this.hudPanel(s);
  }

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
