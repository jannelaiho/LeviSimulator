import * as THREE from "three";
import type { SimState } from "../sim";
import type { World } from "../types";
import { inTheWay, type WayWorld } from "../world/wayFree";
import type { Pose } from "../npc/rig";
import { rollPose } from "./pose";
import { registerAction, actionById } from "../player/actions";
import { RoundSolids } from "../world/thinSolids";
import { propPhysicsRegistry } from "../world/propPhysics";
import { toast } from "../sim/state";
import { reportScore } from "../scores/report";
import { audio } from "../audio";
import { angOf, KEPT_LIFE_S, type KnockNet } from "../props/knockNet";
import { SNOW_ROOM_CAP, SNOW_ROOM_ID } from "./keep";

type Told = "no" | "small" | "kept";
const toldBy = (d: number[]): Told => ((d[4] & 3) === 3 ? "kept" : "small");

export interface Snowman {
  key: string;
  owner: number;
  sid: number;
  x: number;
  z: number;
  y: number;
  stage: number;
  prog: number;
  size: number;
  lean: number;
  decor: number;
  down: number;
  born: number;
  melt: boolean;
  told: Told;
  listed: boolean;
  mySid: number;
  turn: number;
}

const R = [0.45, 0.33, 0.24];
const ROLL_S = [2.0, 1.6, 1.3];
/** seconds a rolled ball takes from the snow up to its place */
const LIFT_S = 0.4;
const _ball = new THREE.Vector3();
const MAX_MINE = 3;
/** less than the room a builder needs: the wire rounds positions */
const HEARD_R = 0.3;
const MAX_ALL = 30;
const SNOW = new THREE.MeshLambertMaterial({ color: 0xf4f7fb });
const BALL = new THREE.IcosahedronGeometry(1, 2);
const STONE = new THREE.MeshLambertMaterial({ color: 0x222428 });
const STICK = new THREE.MeshLambertMaterial({ color: 0x4a3020 });
const CARROT = new THREE.MeshLambertMaterial({ color: 0xff7a12 });
const PAPER = new THREE.MeshLambertMaterial({ color: 0xf2efe6 });
const PEB = new THREE.SphereGeometry(1, 5, 4);
const ROD = new THREE.CylinderGeometry(1, 1, 1, 4);
const NOSE = new THREE.ConeGeometry(0.04, 0.26, 6).rotateX(Math.PI / 2);
const N = new THREE.Vector3();

export interface SnowmenOptions {
  scene: THREE.Scene;
  world: WayWorld;
  getState: () => SimState;
  net: KnockNet | null;
  busy: () => boolean;
}

function stackTop(size: number, balls: number): number {
  let top = R[0] * 1.9;
  for (let i = 1; i < Math.min(balls, R.length); i++) top += R[i] * 1.85 - R[i - 1] * 0.15;
  return top * size;
}
export function stackY(size: number): [number, number, number] {
  const [a, b, c] = R.map((r) => r * size);
  const y0 = a * 0.9;
  const y1 = y0 + a * 0.85 + b * 0.85;
  const y2 = y1 + b * 0.85 + c * 0.85;
  return [y0, y1, y2];
}

interface View {
  root: THREE.Group;
  balls: THREE.Mesh[];
  head: THREE.Group;
  body: THREE.Group;
  sig: string;
}

export class Snowmen {
  readonly list: Snowman[] = [];
  private views = new Map<string, View>();
  private cur: Snowman | null = null;
  rolling = false;
  private gone: number[] = [];
  /** in the room's list but not shown; they take up its places all the same */
  private readonly unseen = new Set<string>();
  private nextSid = 1 + Math.floor(Math.random() * 1e6);
  private roll = { x: 0, z: 0, spin: 0, lift: 0 };
  private readonly inHands = { up: 0, r: 0, away: 0 };
  private nextHandle = -10;
  private solids = new RoundSolids("knock:snowmen");
  private group = new THREE.Group();
  readonly stats = { built: 0, knocked: 0, melted: 0 };

  constructor(private o: SnowmenOptions) {
    this.group.name = "snowmen";
    o.scene.add(this.group);
    o.net?.onRejoin.push((same) => this.rejoin(same));
    o.net?.onListed.push(() => this.listed());
    o.net?.onEcho.push((d) => this.echo(d));
    registerAction({
      id: "snowman:roll",
      priority: 125,
      ground: true,
      label: (s) => {
        if (!this.canBuild(s) || this.rolling) return this.rolling ? "" : null;
        const sc = actionById("crime:snowball");
        let l: string | null = null;
        try {
          l = sc ? sc.label(s) : null;
        } catch {
          l = null;
        }
        return l ?? "";
      },
      holdLabel: (s) => (this.canBuild(s) ? this.holdText(s) : null),
      run: (s, commands) => actionById("crime:snowball")?.run(s, commands) ?? false,
      hold: (s) => void this.start(s),
      release: () => void (this.rolling = false),
      latches: () => this.rolling,
      at: (s) => {
        const c = this.near(s);
        return c ? { x: c.x, z: c.z, r: R[0] * c.size } : null;
      },
    });
  }

  private rename(c: Snowman, owner: number, sid: number, mySid: number): void {
    this.killView(c.key);
    c.owner = owner;
    c.sid = sid;
    c.mySid = mySid;
    c.key = owner === 0 ? `me:${sid}` : `${owner}:${sid}`;
  }

  private rejoin(sameRoom: boolean): void {
    this.unseen.clear();
    for (const c of this.list.slice()) {
      if (c.mySid) this.rename(c, 0, c.mySid, 0);
      if (c.owner !== 0) this.drop(c, false);
      c.listed = false;
      // only a resume finds what the room does not keep still there, also after a second drop
      if (!sameRoom || (!this.o.net?.resumed && c.told !== "kept")) c.told = "no";
    }
  }

  private listed(): void {
    this.gone.length = 0;
    // a full room shows a new snowman without keeping it, so a missing one may still be standing
    const full = this.list.length + this.unseen.size >= SNOW_ROOM_CAP;
    for (const c of this.list.slice()) {
      if (c.owner !== 0 || c.listed) continue;
      if (!full && (c.told === "kept" || (c.told === "small" && this.o.net?.resumed))) this.drop(c, false);
      else c.told = "no";
    }
    this.announceAll();
  }

  private echo(d: number[]): void {
    if (d[0] !== 2) return;
    const c = this.list.find((m) => (m.owner === 0 ? m.sid : m.mySid) === d[1]);
    if (!c) {
      if (this.gone.includes(d[1])) this.o.net?.send([4, d[1]], undefined, KEPT_LIFE_S);
      return;
    }
    c.told = toldBy(d);
    if (c.mySid) this.rename(c, 0, c.mySid, 0);
  }

  // the room's copy of an own snowman goes by the room's id until the room has given it back
  private listedOwn(id: number, d: number[]): Snowman | undefined {
    const net = this.o.net;
    if (!net?.listing) return undefined;
    const c = this.list.find(
      (m) => m.owner === 0 && (id === net.selfId ? m.sid === d[1] : id === SNOW_ROOM_ID && Math.round(m.x * 100) === d[2] && Math.round(m.z * 100) === d[3]),
    );
    if (!c) return undefined;
    c.listed = true;
    c.told = toldBy(d);
    if ((d[4] >> 2) & 8) c.down = 1;
    if (id === SNOW_ROOM_ID) this.rename(c, SNOW_ROOM_ID, d[1], c.sid);
    return c;
  }

  private tellGone(sid: number): void {
    this.gone.push(sid);
    this.o.net?.send([4, sid], undefined, KEPT_LIFE_S);
  }

  canBuild(s: SimState): boolean {
    const p = s.player;
    if (s.interior || s.blackout || p.mode !== "walk" || (s.brawl?.downT ?? 0) > 0 || s.brawl?.swing) return false;
    if (p.bench || p.butt || s.crime?.weapon || s.carry?.hand || p.speed > 3.6 || !p.grounded) return false;
    if (this.o.busy()) return false;
    const w = this.o.world;
    if (p.onRoad || w.isOnRoad(p.x, p.z) || w.pisteAt(p.x, p.z)) return false;
    if (w.normalAt(p.x, p.z, N).y < 0.94) return false;
    return true;
  }

  private near(s: SimState): Snowman | null {
    const c = this.cur;
    if (!c || c.stage >= 3) return null;
    return Math.hypot(c.x - s.player.x, c.z - s.player.z) < 3 ? c : null;
  }

  private holdText(s: SimState): string {
    const c = this.near(s);
    if (!c) return "Roll a snowball (snowman)";
    return c.stage === 0 ? "Roll the base bigger" : c.stage === 1 ? "Roll the middle ball" : "Roll the head";
  }

  private front(s: SimState, d: number): [number, number] {
    const p = s.player;
    return [p.x - Math.sin(p.yaw) * d, p.z - Math.cos(p.yaw) * d];
  }

  private spotFree(x: number, z: number, r: number, except: Snowman | null): boolean {
    const w = this.o.world;
    const pl = (w as World & { placement?: { obstacleNear(x: number, z: number, r: number): boolean; nearBuilding(x: number, z: number, m: number): boolean } })
      .placement;
    if (pl && (pl.obstacleNear(x, z, r) || pl.nearBuilding(x, z, r))) return false;
    if (w.isOnRoad(x, z) || w.pisteAt(x, z) || inTheWay(w, x, z, r)) return false;
    for (const m of this.list) if (m !== except && Math.hypot(m.x - x, m.z - z) < R[0] * m.size + r + 0.2) return false;
    return true;
  }

  private start(s: SimState): void {
    if (!this.canBuild(s)) return;
    let c = this.near(s);
    if (!c) {
      const [x, z] = this.front(s, 0.95);
      if (!this.spotFree(x, z, 0.5, null)) {
        toast(s, "No room for a snowman.", "info");
        return;
      }
      if (this.cur && this.cur.stage === 0) this.drop(this.cur, false);
      const drunk = s.stats.intox / 100;
      c = {
        key: `me:${this.nextSid}`,
        owner: 0,
        sid: this.nextSid++,
        x,
        z,
        y: this.o.world.heightAt(x, z),
        stage: 0,
        prog: 0,
        size: 0.8,
        lean: drunk > 0.3 ? Math.max(-0.5, Math.min(0.5, (Math.random() - 0.5) * drunk * 1.4)) : 0,
        decor: 0,
        down: 0,
        born: performance.now(),
        melt: false,
        told: "no",
        listed: false,
        mySid: 0,
        turn: 0,
      };
      c.turn = c.sid;
      this.list.push(c);
      this.cur = c;
      this.capMine();
    }
    this.rolling = true;
    const [rx, rz] = this.front(s, 0.9);
    this.roll.x = rx;
    this.roll.z = rz;
    this.roll.lift = this.liftsNow(this.cur!) ? 1 : 0;
    audio.play("crunch", { x: c.x, y: c.y + 0.2, z: c.z }, { gain: 0.45, pitch: 0.8 });
  }

  /** The second and third ball go up when they are almost ready, or grow in their place when there is no room beside the first. */
  private liftsNow(c: Snowman): boolean {
    if (c.stage === 0) return false;
    const room = (R[0] + R[c.stage]) * c.size;
    return Math.hypot(this.roll.x - c.x, this.roll.z - c.z) < room || (1 - c.prog) * ROLL_S[c.stage] < LIFT_S;
  }

  private holdBall(s: SimState, c: Snowman): void {
    const { x, y, z } = s.player;
    const r = R[c.stage] * c.size * (0.3 + 0.7 * c.prog);
    const k = this.roll.lift * this.roll.lift * (3 - 2 * this.roll.lift);
    const ground = this.o.world.heightAt(this.roll.x, this.roll.z) + r * 0.9;
    const top = c.y + stackY(c.size)[c.stage] - R[c.stage] * c.size + r;
    _ball.set(this.roll.x + (c.x - this.roll.x) * k, c.stage === 0 ? ground : ground + (top - ground) * k, this.roll.z + (c.z - this.roll.z) * k);
    const h = this.inHands;
    h.r = r;
    h.up = _ball.y - y;
    h.away = Math.hypot(_ball.x - x, _ball.z - z);
  }

  tick(s: SimState, dt: number): void {
    let c = this.cur;
    if (c && Math.hypot(c.x - s.player.x, c.z - s.player.z) > 30 && c.stage < 3) {
      // walked off: the unfinished one stays as it is (a lone lump that never became a ball is forgotten)
      if (c.stage === 0) this.drop(c, false);
      this.cur = null;
      this.rolling = false;
      c = null;
    }
    if (!this.rolling || !c) return;
    if (!this.canBuild(s) || c.down) {
      this.rolling = false;
      return;
    }
    const p = s.player;
    const [fx, fz] = this.front(s, 0.9);
    const moved = Math.hypot(fx - this.roll.x, fz - this.roll.z);
    this.roll.spin += moved / Math.max(0.1, R[c.stage] * c.size * (0.3 + 0.7 * c.prog));
    this.roll.x = fx;
    this.roll.z = fz;
    if (c.stage === 0) {
      const [bx, bz] = this.front(s, 0.95);
      if (this.spotFree(bx, bz, 0.4, c)) {
        if (moved > 1e-4) c.size = Math.min(1.25, c.size + moved * 0.2);
        c.x = bx;
        c.z = bz;
        c.y = this.o.world.heightAt(bx, bz);
      }
    } else if (Math.hypot(c.x - p.x, c.z - p.z) > 3) {
      this.rolling = false;
      return;
    }
    this.roll.lift = Math.min(1, Math.max(0, this.roll.lift + (this.liftsNow(c) ? dt : -dt) / LIFT_S));
    this.holdBall(s, c);
    const drunk = s.stats.intox / 100;
    c.prog += (dt / ROLL_S[c.stage]) * (1 - drunk * 0.25) * (1 + Math.min(0.6, moved / dt / 3) * (c.stage === 0 ? 1 : 0));
    if (c.prog >= 1) {
      c.prog = 0;
      c.stage++;
      this.rolling = false;
      audio.play("thump", { x: c.x, y: c.y + 1, z: c.z }, { gain: 0.5, pitch: 0.7 });
      if (c.stage >= 3) this.finish(s, c);
      else toast(s, c.stage === 1 ? "Hold E again: the middle." : "Hold E once more: the head.", "info");
      this.announce(c);
    }
  }

  private finish(s: SimState, c: Snowman): void {
    if ((s.stats.carrots ?? 0) > 0) {
      s.stats.carrots = (s.stats.carrots ?? 0) - 1;
      c.decor |= 1;
    }
    if (s.carry && s.carry.cigs > 0 && Math.random() < 0.5) {
      s.carry.cigs--;
      c.decor |= 2;
    }
    this.cur = null;
    this.stats.built++;
    s.stats.fun += 3;
    const h = stackY(c.size)[2] + R[2] * c.size;
    reportScore("town.snowman", Math.round(h * 100) / 100);
    const lop = Math.abs(c.lean) > 0.15;
    toast(
      s,
      lop
        ? "Your snowman leans like it has had a few too."
        : c.decor & 1
          ? "Your carrot for a nose. He looks like he has seen things."
          : "Stick nose, stone eyes. He looks like he has seen things.",
      "good",
    );
    this.capMine();
  }

  private capMine(): void {
    const mine = this.list.filter((m) => m.owner === 0 && !m.melt);
    for (let i = 0; i < mine.length - MAX_MINE; i++) if (mine[i] !== this.cur) mine[i].melt = true;
  }

  announce(c: Snowman): void {
    const net = this.o.net;
    if ((c.owner !== 0 && !c.mySid) || !net || net.listing) return;
    const sid = c.mySid || c.sid;
    net.send(
      () => {
        if (!this.list.includes(c)) return null;
        const pose = c.stage + (c.decor | (c.down ? 8 : 0)) * 4 + Math.round(c.lean * 100 + 50) * 64;
        return [2, sid, Math.round(c.x * 100), Math.round(c.z * 100), pose, Math.round(c.size * 100)];
      },
      `snowman:${sid}`,
      KEPT_LIFE_S,
    );
  }
  announceAll(): void {
    for (const c of this.list) if (c.stage > 0) this.announce(c);
  }

  receive(id: number, d: number[]): void {
    if (d[0] === 2 && d.length >= 6) {
      if (this.listedOwn(id, d)) return;
      const mine = id === this.o.net?.selfId;
      if (mine && this.gone.includes(d[1])) return this.tellGone(d[1]);
      const key = mine ? `me:${d[1]}` : `${id}:${d[1]}`;
      let c = this.list.find((m) => m.key === key);
      const x = d[2] / 100,
        z = d[3] / 100;
      if (!Number.isFinite(x + z)) return;
      if (inTheWay(this.o.world, x, z, HEARD_R)) {
        if (c) this.drop(c, false);
        if (this.o.net?.listing) this.unseen.add(key);
        return;
      }
      if (!c) {
        if (this.list.length >= MAX_ALL) this.dropOldestRemote();
        c = {
          key,
          owner: mine ? 0 : id,
          sid: d[1],
          x,
          z,
          y: this.o.world.heightAt(x, z),
          stage: 0,
          prog: 0,
          size: 1,
          lean: 0,
          decor: 0,
          down: 0,
          born: performance.now(),
          melt: false,
          told: mine ? toldBy(d) : "no",
          listed: mine,
          mySid: 0,
          turn: d[1],
        };
        this.list.push(c);
      }
      c.x = x;
      c.z = z;
      c.y = this.o.world.heightAt(x, z);
      c.stage = Math.max(0, Math.min(3, d[4] & 3));
      c.decor = (d[4] >> 2) & 7;
      c.down = (d[4] >> 2) & 8 ? 1 : 0;
      c.lean = Math.max(-0.5, Math.min(0.5, ((d[4] >> 6) - 50) / 100));
      c.size = Math.max(0.5, Math.min(1.3, d[5] / 100));
    } else if (d[0] === 3 && d.length >= 5) {
      const key = d[1] === this.o.net?.selfId ? `me:${d[2]}` : `${d[1]}:${d[2]}`;
      const c = this.list.find((m) => m.key === key);
      if (!c) return;
      const a = d[3] / 1000;
      this.knock(c, Math.sin(a), Math.cos(a), (d[4] % 1000) / 10, Math.floor(d[4] / 1000) === 2 ? 2 : 0, false);
    } else if (d[0] === 4 && d.length >= 2) {
      const key = `${id}:${d[1]}`;
      this.unseen.delete(key);
      const c = this.list.find((m) => m.key === key);
      if (c) this.drop(c, false);
    } else if (d[0] === 6 && d.length >= 4 && id === SNOW_ROOM_ID) {
      const key = d[1] === this.o.net?.selfId ? `me:${d[2]}` : `${d[1]}:${d[2]}`;
      if (this.unseen.delete(key) && d[3] > 0) this.unseen.add(`${SNOW_ROOM_ID}:${d[3]}`);
      const c = this.list.find((m) => m.key === key);
      if (!c) return;
      if (d[3] <= 0) return this.drop(c, false);
      this.killView(c.key);
      c.key = `${SNOW_ROOM_ID}:${d[3]}`;
      c.owner = SNOW_ROOM_ID;
      c.sid = d[3];
    }
  }

  private dropOldestRemote(): void {
    const p = this.o.getState().player;
    let best: Snowman | null = null;
    for (const m of this.list) if (m.owner !== 0 && Math.hypot(m.x - p.x, m.z - p.z) > 40 && (!best || m.born < best.born)) best = m;
    if (best) this.drop(best, false);
  }

  private drop(c: Snowman, tell: boolean): void {
    const i = this.list.indexOf(c);
    if (i >= 0) this.list.splice(i, 1);
    if (this.cur === c) {
      this.cur = null;
      this.rolling = false;
    }
    this.killView(c.key);
    if (tell && c.owner === 0) this.tellGone(c.sid);
  }

  near2(x: number, z: number, r: number, out: Snowman[] = []): Snowman[] {
    out.length = 0;
    for (const m of this.list) if (m.stage > 0 && Math.hypot(m.x - x, m.z - z) < R[0] * m.size + r) out.push(m);
    return out;
  }

  radius(c: Snowman): number {
    return R[0] * c.size;
  }
  height(c: Snowman): number {
    const n = Math.max(1, c.down ? 2 : c.stage);
    return stackY(c.size)[n - 1] + R[n - 1] * c.size;
  }

  knock(c: Snowman, dx: number, dz: number, speed: number, keep: number, relay: boolean): "head" | "full" | null {
    const pp = propPhysicsRegistry.current;
    const sz = c.size;
    const ys = stackY(sz);
    const rs = R.map((r) => r * sz);
    const head = keep === 2 && c.down === 0 && c.stage >= 3;
    if (pp) {
      if (head) pp.spawnSnowman(this.nextHandle--, c.x + c.lean * 0.16, c.y + ys[2] - rs[2], c.z, [rs[2]], dx, dz, speed, 0, false, !!(c.decor & 1));
      else {
        const n = c.down ? 2 : c.stage;
        if (n > 0) pp.spawnSnowman(this.nextHandle--, c.x, c.y, c.z, rs.slice(0, n), dx, dz, speed, 0, false, n === 3 && !!(c.decor & 1), c.lean);
      }
    }
    const net = this.o.net;
    if (relay && net) {
      const how = Math.min(999, Math.round(speed * 10)) + (head ? 2000 : 0);
      net.send(() => [3, c.owner === 0 ? net.selfId : c.owner, c.sid, angOf(dx, dz), how], undefined, KEPT_LIFE_S);
      if ((c.owner === 0 || c.mySid) && !head) this.gone.push(c.mySid || c.sid);
    }
    this.stats.knocked++;
    if (head) {
      c.down = 1;
      return "head";
    }
    const i = this.list.indexOf(c);
    if (i >= 0) this.list.splice(i, 1);
    if (this.cur === c) {
      this.cur = null;
      this.rolling = false;
    }
    this.killView(c.key);
    return "full";
  }

  private reT = 0;
  frame(dt: number): void {
    const s = this.o.getState();
    if ((this.reT -= dt) <= 0) {
      this.reT = 20;
      this.announceAll();
    }
    const p = s.player;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const m = this.list[i];
      if (m.melt && Math.hypot(m.x - p.x, m.z - p.z) > 35) {
        this.stats.melted++;
        this.drop(m, true);
      }
    }
    for (const m of this.list) this.draw(m, s);
    for (const m of this.list) if (m.stage > 0) this.solids.add(m.x, m.z, R[0] * m.size * 0.85, m.y + stackTop(m.size, m.down ? 2 : m.stage));
    this.solids.publish();
    void dt;
  }

  private killView(key: string): void {
    const v = this.views.get(key);
    if (!v) return;
    this.group.remove(v.root);
    v.root.traverse((o) => {
      const mm = o as THREE.Mesh;
      if (mm.isMesh && mm.material !== SNOW && mm.material !== STONE && mm.material !== STICK && mm.material !== CARROT && mm.material !== PAPER)
        (mm.material as THREE.Material).dispose();
    });
    this.views.delete(key);
  }

  private draw(c: Snowman, s: SimState): void {
    const rolling = c === this.cur && this.rolling;
    const sig = `${c.stage}|${c.size.toFixed(3)}|${c.down}|${c.decor}|${c.x.toFixed(2)}|${c.z.toFixed(2)}|${rolling ? c.prog.toFixed(2) : ""}`;
    let v = this.views.get(c.key);
    if (!v) {
      const root = new THREE.Group();
      const body = new THREE.Group();
      const head = new THREE.Group();
      root.add(body, head);
      const balls = [0, 1, 2].map(() => new THREE.Mesh(BALL, SNOW));
      body.add(balls[0], balls[1]);
      head.add(balls[2]);
      for (const ex of [-1, 1]) head.add(Object.assign(new THREE.Mesh(PEB, STONE), { name: `eye${ex}` }));
      head.add(Object.assign(new THREE.Mesh(NOSE, STICK), { name: "nose" }));
      head.add(Object.assign(new THREE.Mesh(ROD, PAPER), { name: "cig" }));
      for (let i = 0; i < 3; i++) body.add(Object.assign(new THREE.Mesh(PEB, STONE), { name: `btn${i}` }));
      for (const ax of [-1, 1]) body.add(Object.assign(new THREE.Mesh(ROD, STICK), { name: `arm${ax}` }));
      root.rotation.y = (c.turn * 2.399) % (Math.PI * 2);
      this.group.add(root);
      v = { root, balls, head, body, sig: "" };
      this.views.set(c.key, v);
    }
    if (rolling && c.stage > 0) {
      const b = v.balls[c.stage];
      b.visible = true;
      v.root.updateMatrixWorld();
      this.holdBall(s, c);
      v.root.worldToLocal(b.position.copy(_ball));
      b.scale.setScalar(this.inHands.r);
      b.rotation.x = this.roll.spin;
    }
    if (sig === v.sig) return;
    v.sig = sig;
    v.root.position.set(c.x, c.y, c.z);
    const sz = c.size;
    const ys = stackY(sz);
    for (let i = 0; i < 3; i++) {
      const b = v.balls[i];
      if (rolling && i > 0 && i === c.stage) continue;
      const done = i < c.stage;
      const growing = i === c.stage && c === this.cur && i === 0;
      b.visible = done || growing;
      if (!b.visible) continue;
      const r = R[i] * sz * (done ? 1 : 0.3 + 0.7 * c.prog);
      b.scale.set(r, r * (done ? 0.94 : 1), r);
      b.position.set(c.lean * i * 0.08, done ? ys[i] : r * 0.9, 0);
      if (growing) b.rotation.x = this.roll.spin;
    }
    const full = c.stage >= 3;
    v.head.visible = (full && c.down === 0) || (rolling && c.stage === 2);
    const hy = ys[2],
      hr = R[2] * sz,
      hx = c.lean * 0.16;
    for (const o of v.head.children) {
      if (o.name) o.visible = full;
      if (o.name.startsWith("eye")) {
        const ex = o.name === "eye-1" ? -1 : 1;
        o.position.set(hx + ex * 0.08 * sz, hy + 0.06 * sz, hr * 0.92);
        o.scale.setScalar(0.03 * sz);
      } else if (o.name === "nose") {
        const m = o as THREE.Mesh;
        m.material = c.decor & 1 ? CARROT : STICK;
        o.position.set(hx, hy, hr + 0.1 * sz);
        o.scale.set(sz * (c.decor & 1 ? 1 : 0.6), sz * (c.decor & 1 ? 1 : 0.6), sz);
      } else if (o.name === "cig") {
        o.visible = full && !!(c.decor & 2);
        o.position.set(hx + 0.07 * sz, hy - 0.1 * sz, hr * 0.95 + 0.04);
        o.scale.set(0.012, 0.09, 0.012);
        o.rotation.set(Math.PI / 2 - 0.2, 0, 0.3);
      }
    }
    for (const o of v.body.children) {
      if (o.name.startsWith("btn")) {
        const i = Number(o.name.slice(3));
        o.visible = c.stage >= 2;
        const r1 = R[1] * sz;
        o.position.set(c.lean * 0.08, ys[1] + (0.12 - i * 0.12) * sz, r1 * Math.cos((0.12 - i * 0.12) / R[1]) * 0.98);
        o.scale.setScalar(0.035 * sz);
      } else if (o.name.startsWith("arm")) {
        const ax = o.name === "arm-1" ? -1 : 1;
        o.visible = c.stage >= 2;
        const r1 = R[1] * sz;
        o.position.set(c.lean * 0.08 + ax * (r1 + 0.22 * sz), ys[1] + 0.12 * sz, 0);
        o.scale.set(0.02 * sz, 0.55 * sz, 0.02 * sz);
        o.rotation.set(0, 0, ax * (Math.PI / 2 - 0.5) * (ax < 0 && c.lean > 0.15 ? 0.5 : 1));
      }
    }
    void s;
  }

  pose(t: Pose, mode: string, look: { scale: number; bulk: number }): number | null {
    if (!this.rolling || mode !== "walk") return null;
    const { up, r, away } = this.inHands;
    return rollPose(t, performance.now() / 1000, up, r, away, look.scale, look.bulk);
  }

  debug(): { key: string; x: number; z: number; stage: number; down: number; size: number; decor: number }[] {
    return this.list.map((m) => ({ key: m.key, x: m.x, z: m.z, stage: m.stage, down: m.down, size: m.size, decor: m.decor }));
  }
  debugBuild(s: SimState): Snowman | null {
    if (!this.canBuild(s)) return null;
    this.start(s);
    const c = this.cur;
    if (!c) return null;
    while (c.stage < 3) {
      c.prog = 1;
      c.stage++;
      c.prog = 0;
      this.announce(c);
    }
    this.rolling = false;
    this.finish(s, c);
    this.announce(c);
    return c;
  }
}
