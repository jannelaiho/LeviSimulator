/**
 * (knock) Build a snowman. On open snow (not roads, pistes, slopes, indoors), Hold E: "Roll a snowball". Three short
 * holds: the base (walk it a metre or two while holding and it grows bigger), the middle, the head; each ball is
 * lifted onto the stack when it is done. Then it stands: a solid lump (World.collide via setThinSolids, not
 * climbable), knockable like the village's own (src/props/footKnock.ts: a punch takes the head off, a kick / tackle
 * flattens it into snow lumps with the nose left lying in the snow; there is no standing it back up).
 * Decoration is automatic: a carrot from your pocket if you have one (stats.carrots), else a stick; stone eyes and
 * buttons, stick arms; a cigarette from your pack if you smoke. Drunk builders make lopsided snowmen.
 *
 * Tap E still scoops a snowball (we run the snowball action); a big snowball is Hold R.
 * Cap: 3 standing per player (the oldest melts once you are away from it), 30 in the room.
 *
 * Multiplayer (src/props/knockNet.ts): each finished ball is announced ([2, …]), so others see it grow; a knock is
 * [3, …], a melt [4, …]. Late joiners: every builder re-announces their standing snowmen when a new player appears.
 * The sim state here is plain data (Snowman), stepped at the fixed TICK from main.ts.
 */
import * as THREE from "three";
import type { SimState } from "../sim";
import type { World } from "../types";
import type { Pose } from "../npc/rig";
import { registerAction, actionById } from "../player/actions";
import { setThinSolids } from "../world/thinSolids";
import { propPhysicsRegistry } from "../world/propPhysics";
import { toast } from "../sim/state";
import { reportScore } from "../scores/report";
import { audio } from "../audio";
import { angOf, type KnockNet } from "../props/knockNet";

export interface Snowman {
  key: string;
  /** player id of the builder, 0 = me */
  owner: number;
  sid: number;
  x: number;
  z: number;
  y: number;
  /** finished balls 0..3 (3 = a snowman) */
  stage: number;
  /** growth of the ball being rolled 0..1 (mine, while building) */
  prog: number;
  size: number;
  /** drunk: -0.5..0.5, sideways offset per ball */
  lean: number;
  /** 1 carrot nose, 2 cigarette */
  decor: number;
  /** 0 standing, 1 beheaded */
  down: number;
  born: number;
  melt: boolean;
}

/** ball radii (size 1) bottom-up and how long each takes to roll (s) */
const R = [0.45, 0.33, 0.24];
const ROLL_S = [2.0, 1.6, 1.3];
const MAX_MINE = 3;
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
  world: World;
  getState: () => SimState;
  net: KnockNet | null;
  /** riding something (the reindeer): no building */
  busy: () => boolean;
}

/** centre heights of the three balls (from the ground) */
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
  private nextSid = 1;
  private roll = { x: 0, z: 0, spin: 0 };
  private nextHandle = -10;
  private solidSig = "";
  private group = new THREE.Group();
  readonly stats = { built: 0, knocked: 0, melted: 0 };

  constructor(private o: SnowmenOptions) {
    this.group.name = "snowmen";
    o.scene.add(this.group);
    registerAction({
      id: "snowman:roll",
      priority: 125, // just above the snowball scoop (120): its tap falls through to it; far below doors / people
      // the snow itself, not a target: a thing dropped on it keeps E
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
      // a tap is the snowball scoop's, run here: on desktop the scoop is a minor action, which available() leaves
      // out of the fall-through list whenever this labelled action is there
      run: (s, commands) => actionById("crime:snowball")?.run(s, commands) ?? false,
      hold: (s) => void this.start(s),
      release: () => void (this.rolling = false),
      at: (s) => {
        const c = this.near(s);
        return c ? { x: c.x, z: c.z, r: R[0] * c.size } : null;
      },
    });
  }

  /** on open snow, on foot, hands free */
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

  /** my unfinished snowman within reach */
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
    if (w.isOnRoad(x, z) || w.pisteAt(x, z)) return false;
    for (const m of this.list) if (m !== except && Math.hypot(m.x - x, m.z - z) < R[0] * m.size + r + 0.2) return false;
    return true;
  }

  private start(s: SimState): void {
    if (!this.canBuild(s)) return;
    let c = this.near(s);
    if (!c) {
      const [x, z] = this.front(s, 0.95);
      if (!this.spotFree(x, z, 0.5, null)) {
        toast(s, "No room for a snowman right here.", "info");
        return;
      }
      if (this.cur && this.cur.stage === 0) this.drop(this.cur, false); // a lump you walked away from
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
      };
      this.list.push(c);
      this.cur = c;
      this.capMine();
    }
    this.rolling = true;
    const [rx, rz] = this.front(s, 0.9);
    this.roll.x = rx;
    this.roll.z = rz;
    audio.play("crunch", { x: c.x, y: c.y + 0.2, z: c.z }, { gain: 0.45, pitch: 0.8 });
  }

  /** fixed step (main.ts loop) */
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
      // walk the base along: it follows you and picks up snow on the way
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
    const drunk = s.stats.intox / 100;
    c.prog += (dt / ROLL_S[c.stage]) * (1 - drunk * 0.25) * (1 + Math.min(0.6, moved / dt / 3) * (c.stage === 0 ? 1 : 0));
    if (c.prog >= 1) {
      c.prog = 0;
      c.stage++;
      this.rolling = false;
      audio.play("thump", { x: c.x, y: c.y + 1, z: c.z }, { gain: 0.5, pitch: 0.7 });
      if (c.stage >= 3) this.finish(s, c);
      else toast(s, c.stage === 1 ? "The base is done. Hold E again: the middle." : "Middle on. Hold E once more: the head.", "info");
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
        ? "Your snowman leans like it has had a few too. Close enough."
        : c.decor & 1
          ? "A snowman, with your carrot for a nose. He looks like he has seen things."
          : "A snowman. Stick nose, stone eyes. He looks like he has seen things.",
      "good",
    );
    this.capMine();
  }

  /** more than MAX_MINE standing: the oldest melts (away from you) */
  private capMine(): void {
    const mine = this.list.filter((m) => m.owner === 0 && !m.melt);
    for (let i = 0; i < mine.length - MAX_MINE; i++) if (mine[i] !== this.cur) mine[i].melt = true;
  }

  /** announce one of mine to the room */
  announce(c: Snowman): void {
    if (c.owner !== 0 || !this.o.net) return;
    this.o.net.send(
      [
        2,
        c.sid,
        Math.round(c.x * 100),
        Math.round(c.z * 100),
        c.stage + (c.decor | (c.down ? 8 : 0)) * 4 + Math.round(c.lean * 100 + 50) * 64,
        Math.round(c.size * 100),
      ],
      c.key,
      60,
    );
  }
  /** a new player arrived: tell them about mine */
  announceAll(): void {
    for (const c of this.list) if (c.owner === 0 && c.stage > 0) this.announce(c);
  }

  /** relayed from the room */
  receive(id: number, d: number[]): void {
    if (d[0] === 2 && d.length >= 6) {
      const key = `${id}:${d[1]}`;
      let c = this.list.find((m) => m.key === key);
      const x = d[2] / 100,
        z = d[3] / 100;
      if (!Number.isFinite(x + z)) return;
      if (!c) {
        if (this.list.length >= MAX_ALL) this.dropOldestRemote();
        c = {
          key,
          owner: id,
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
        };
        this.list.push(c);
      }
      c.x = x;
      c.z = z;
      c.y = this.o.world.heightAt(x, z);
      c.stage = Math.max(0, Math.min(3, d[4] & 3));
      c.decor = (d[4] >> 2) & 7;
      c.down = (d[4] >> 2) & 8 ? 1 : 0; // beheaded
      c.lean = Math.max(-0.5, Math.min(0.5, ((d[4] >> 6) - 50) / 100));
      c.size = Math.max(0.5, Math.min(1.3, d[5] / 100));
    } else if (d[0] === 3 && d.length >= 5) {
      const key = d[1] === this.o.net?.selfId ? `me:${d[2]}` : `${d[1]}:${d[2]}`;
      const c = this.list.find((m) => m.key === key);
      if (!c) return;
      const a = d[3] / 1000;
      this.knock(c, Math.sin(a), Math.cos(a), (d[4] % 1000) / 10, Math.floor(d[4] / 1000) === 2 ? 2 : 0, false);
    } else if (d[0] === 4 && d.length >= 2) {
      const c = this.list.find((m) => m.key === `${id}:${d[1]}`);
      if (c) this.drop(c, false);
    }
  }

  private dropOldestRemote(): void {
    const p = this.o.getState().player;
    let best: Snowman | null = null;
    for (const m of this.list) if (m.owner !== 0 && Math.hypot(m.x - p.x, m.z - p.z) > 40 && (!best || m.born < best.born)) best = m;
    if (best) this.drop(best, false);
  }

  /** gone without a trace (melted / left over) */
  private drop(c: Snowman, tell: boolean): void {
    const i = this.list.indexOf(c);
    if (i >= 0) this.list.splice(i, 1);
    if (this.cur === c) {
      this.cur = null;
      this.rolling = false;
    }
    this.killView(c.key);
    if (tell && c.owner === 0) this.o.net?.send([4, c.sid]);
  }

  /** standing (whole or beheaded) built snowmen near (x, z) within r of their base edge */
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

  /**
   * Knock it: keep 2 = the head comes off (a punch), 0 = it falls apart. A beheaded one always falls apart. Returns
   * what happened ("head" | "full") or null. `relay` = we did it (tell the room).
   */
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
    if (relay && this.o.net) {
      const owner = c.owner === 0 ? this.o.net.selfId : c.owner;
      this.o.net.send([3, owner, c.sid, angOf(dx, dz), Math.min(999, Math.round(speed * 10)) + (head ? 2000 : 0)]);
    }
    this.stats.knocked++;
    if (head) {
      c.down = 1;
      return "head";
    }
    // gone: lumps on the snow
    const i = this.list.indexOf(c);
    if (i >= 0) this.list.splice(i, 1);
    if (this.cur === c) {
      this.cur = null;
      this.rolling = false;
    }
    this.killView(c.key);
    return "full";
  }

  // ------------------------------------------------------------------ drawing

  private reT = 0;
  /** per frame */
  frame(dt: number): void {
    const s = this.o.getState();
    // a lost message / a joiner we missed: everyone re-announces their standing snowmen now and then
    if ((this.reT -= dt) <= 0) {
      this.reT = 20;
      this.announceAll();
    }
    const p = s.player;
    // melting: once you are away from it
    for (let i = this.list.length - 1; i >= 0; i--) {
      const m = this.list[i];
      if (m.melt && Math.hypot(m.x - p.x, m.z - p.z) > 35) {
        this.stats.melted++;
        this.drop(m, true);
      }
    }
    for (const m of this.list) this.draw(m, s);
    // solids: standing ones (whole or headless) block like the village's snowmen
    const sol: number[] = [];
    for (const m of this.list) if (m.stage > 0) sol.push(m.x, m.z, R[0] * m.size * 0.85, 0, 0);
    const sig = sol.map((v) => v.toFixed(2)).join(",");
    if (sig !== this.solidSig) {
      this.solidSig = sig;
      setThinSolids("knock:snowmen", sol);
    }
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
      // stone eyes, nose, buttons, stick arms (shown once the matching ball is on)
      for (const ex of [-1, 1]) head.add(Object.assign(new THREE.Mesh(PEB, STONE), { name: `eye${ex}` }));
      head.add(Object.assign(new THREE.Mesh(NOSE, STICK), { name: "nose" }));
      head.add(Object.assign(new THREE.Mesh(ROD, PAPER), { name: "cig" }));
      for (let i = 0; i < 3; i++) body.add(Object.assign(new THREE.Mesh(PEB, STONE), { name: `btn${i}` }));
      for (const ax of [-1, 1]) body.add(Object.assign(new THREE.Mesh(ROD, STICK), { name: `arm${ax}` }));
      root.rotation.y = (c.sid * 2.399) % (Math.PI * 2);
      this.group.add(root);
      v = { root, balls, head, body, sig: "" };
      this.views.set(c.key, v);
    }
    // the ball being rolled for the next stage sits in front of you
    if (rolling && c.stage > 0) {
      const r = R[c.stage] * c.size * (0.3 + 0.7 * c.prog);
      const b = v.balls[c.stage];
      b.visible = true;
      v.root.updateMatrixWorld();
      const local = new THREE.Vector3(this.roll.x, this.o.world.heightAt(this.roll.x, this.roll.z) + r * 0.9, this.roll.z);
      v.root.worldToLocal(local);
      b.position.copy(local);
      b.scale.setScalar(r);
      b.rotation.x = this.roll.spin;
    }
    if (sig === v.sig) return;
    v.sig = sig;
    v.root.position.set(c.x, c.y, c.z);
    const sz = c.size;
    const ys = stackY(sz);
    for (let i = 0; i < 3; i++) {
      const b = v.balls[i];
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
    v.head.visible = full && c.down === 0;
    const hy = ys[2],
      hr = R[2] * sz,
      hx = c.lean * 0.16;
    for (const o of v.head.children) {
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
        o.visible = !!(c.decor & 2);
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

  /** the rolling pose (avatar.toss chain) */
  pose(t: Pose, mode: string): number | null {
    if (!this.rolling || mode !== "walk") return null;
    const time = performance.now() / 1000;
    t.crouch = 0.2;
    t.hipL = t.hipR = 0.6;
    t.kneeL = t.kneeR = 0.8;
    t.torsoPitch = 0.75;
    t.headPitch = 0.2;
    const push = Math.sin(time * 6) * 0.15;
    t.shL = 1.25 + push;
    t.shR = 1.25 - push;
    t.elbowL = t.elbowR = 0.35;
    t.armOutL = t.armOutR = 0.18;
    return 10;
  }

  /** debug / tests */
  debug(): { key: string; x: number; z: number; stage: number; down: number; size: number; decor: number }[] {
    return this.list.map((m) => ({ key: m.key, x: m.x, z: m.z, stage: m.stage, down: m.down, size: m.size, decor: m.decor }));
  }
  /** tests: build one instantly in front of the player */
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
