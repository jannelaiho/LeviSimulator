import type * as THREE from "three";
import type { AppContext } from "../features/context";
import { remoteSled } from "../net/remotes";
import type { Pose } from "../npc/rig";
import { PRIORITY, registerAction } from "../player/actions";
import type { SimInput, SimState } from "../sim";
import { ALONE_AFTER_S, type Barrow, BarrowJob, type BarrowDeps, FRIEND_M, type Mover, polePace, TROT_MPS } from "./barrow";
import { BarrowView, disposeCake } from "./model";
import { polePose } from "./pose";
import { CAKE_QID } from "./proto";

const RUN_MPS = 7.8;
const FRESH_MS = 6000;
const SHOW_M = 260;

interface Hooks extends Omit<BarrowDeps, "friends"> {
  /** the player goes on alone with a piece of their own cake */
  alone(b: Barrow): void;
}

const walking = (s: SimState): boolean => !s.interior && !s.blackout && s.player.mode === "walk" && !s.player.bench && !((s.brawl?.downT ?? 0) > 0);

/** Joins the shared cake to the game: who the others are, the keys, the pace and what it looks like. */
export class CakeShare {
  readonly job: BarrowJob;
  private readonly net;
  private readonly views = new Map<Barrow, BarrowView>();
  private readonly spare: BarrowView[] = [];
  private readonly ends: { x: number; z: number }[] = [
    { x: 0, z: 0 },
    { x: 0, z: 0 },
  ];
  private readonly mate: Mover = { x: 0, z: 0, vx: 0, vz: 0 };
  private room = "";
  private fellBefore = false;

  constructor(
    private readonly ctx: AppContext,
    private readonly hooks: Hooks,
  ) {
    const net = ctx.get("net");
    this.net = net;
    this.job = new BarrowJob({
      ...hooks,
      friends: {
        self: () => (net.client.isOnline ? net.selfId : 0),
        room: () => this.room,
        motion: (id, out) => this.motion(id, out),
        send: (op, data) => net.sendQuest(op, CAKE_QID, data),
      },
    });
    ctx.onDispose(net.listenQuest(CAKE_QID, (id, _nick, op, data) => this.job.hear(id, op, data)));
    this.installPoses();
    this.installActions();
    ctx.onTick("steer", (t) => this.steer(t.state, t.input), { after: ["conga"] });
    ctx.onDispose(() => {
      this.job.clear();
      for (const v of [...this.views.values(), ...this.spare]) {
        ctx.scene.remove(v.root);
        disposeCake(v.root);
      }
    });
  }

  private motion(id: number, out: Mover): boolean {
    const p = this.net.remotes.map.get(id);
    const c = p?.cur;
    if (!p || !c || c.interior || c.mode !== "walk" || c.veh !== 0) return false;
    out.x = c.x;
    out.z = c.z;
    out.vx = p.velocityX;
    out.vz = p.velocityZ;
    return true;
  }

  friendNear(x: number, z: number): boolean {
    if (!this.net.client.isOnline) return false;
    const now = this.net.remotes.serverNow();
    for (const f of this.net.remotes.list) {
      if (this.motion(f.id, this.mate) && Math.hypot(this.mate.x - x, this.mate.z - z) < FRIEND_M && f.heardWithin(now, FRESH_MS)) return true;
    }
    return false;
  }

  update(dt: number, s: SimState): void {
    if (this.net.client.isOnline) this.room = this.net.client.room;
    const p = s.player;
    const down = p.mode === "crashed" || (s.brawl?.downT ?? 0) > 0;
    this.job.update(dt, p.x, p.z, p.vx, p.vz, walking(s), down && !this.fellBefore);
    this.fellBefore = down;
  }

  private at(id: number, out: { x: number; z: number }, pos: THREE.Vector3): boolean {
    if (id === this.net.selfId) {
      out.x = pos.x;
      out.z = pos.z;
      return true;
    }
    const c = this.net.remotes.map.get(id)?.cur;
    if (!c) return false;
    out.x = c.x;
    out.z = c.z;
    return true;
  }

  draw(dt: number, pos: THREE.Vector3): void {
    for (const [b, v] of this.views) {
      if (b === this.job.mine || this.job.theirs.get(b.owner) === b) continue;
      this.ctx.scene.remove(v.root);
      this.views.delete(b);
      this.spare.push(v);
    }
    if (this.job.mine) this.drawOne(this.job.mine, dt, pos);
    for (const b of this.job.theirs.values()) this.drawOne(b, dt, pos);
  }

  private drawOne(b: Barrow, dt: number, pos: THREE.Vector3): void {
    let v = this.views.get(b);
    if (!v) {
      if (Math.hypot(b.x - pos.x, b.z - pos.z) > SHOW_M) return;
      v = this.spare.pop() ?? new BarrowView();
      this.views.set(b, v);
      this.ctx.scene.add(v.root);
    }
    const [f, k] = this.ends;
    let { x, z, yaw } = b;
    if (b.ends[0] && b.ends[1] && this.at(b.ends[0], f, pos) && this.at(b.ends[1], k, pos)) {
      x = (f.x + k.x) / 2;
      z = (f.z + k.z) / 2;
      yaw = Math.atan2(k.x - f.x, k.z - f.z);
    }
    const dx = -Math.sin(yaw) * 1.3;
    const dz = -Math.cos(yaw) * 1.3;
    const w = this.ctx.world;
    v.set(dt, x, z, yaw, b.cond, b.strain, b.ends[0] !== 0, b.ends[1] !== 0, w.heightAt(x + dx, z + dz), w.heightAt(x - dx, z - dz));
  }

  /** The poles hold back whoever walks away from the other end or into it, and nobody sprints with them. */
  private steer(s: SimState, inp: SimInput): void {
    const b = this.job.held;
    if (!b || !walking(s)) return;
    inp.jump = false;
    inp.jumpCharge = false;
    inp.jumpRelease = false;
    let pace = inp.run ? TROT_MPS / RUN_MPS : 1;
    const len = Math.hypot(inp.forward, inp.right);
    const id = this.job.mateOf(b);
    if (len > 0.05 && id && this.motion(id, this.mate)) {
      const dx = this.mate.x - s.player.x;
      const dz = this.mate.z - s.player.z;
      const d = Math.hypot(dx, dz);
      const sin = Math.sin(inp.camYaw);
      const cos = Math.cos(inp.camYaw);
      const wx = (-sin * inp.forward + cos * inp.right) / len;
      const wz = (-cos * inp.forward - sin * inp.right) / len;
      if (d > 0.1) pace *= polePace(d, (wx * dx + wz * dz) / d);
    }
    inp.speedMul = (inp.speedMul ?? 1) * pace;
  }

  private carried(id: number): Barrow | null {
    const m = this.job.mine;
    if (m && (m.ends[0] === id || m.ends[1] === id)) return m;
    for (const b of this.job.theirs.values()) if (b.ends[0] === id || b.ends[1] === id) return b;
    return null;
  }

  private pose(t: Pose, b: Barrow, x: number, z: number, yaw: number): void {
    const d = Math.hypot(b.x - x, b.z - z);
    polePose(t, d > 0.1 ? (-Math.sin(yaw) * (b.x - x) - Math.cos(yaw) * (b.z - z)) / d : 0);
  }

  private installPoses(): void {
    const { avatar } = this.ctx;
    const prevEm = avatar.emote;
    avatar.emote = (t, mode, time) => {
      const em = prevEm?.(t, mode, time) ?? null;
      const b = mode === "walk" ? this.job.held : null;
      const p = this.ctx.state().player;
      if (b) this.pose(t, b, p.x, p.z, p.yaw);
      return em;
    };
    const prevRemote = remoteSled.pose;
    remoteSled.pose = (id, s, mode, down, tp, y, time, dt) => {
      const r = prevRemote?.(id, s, mode, down, tp, y, time, dt) ?? null;
      const b = mode === "walk" && !down ? this.carried(id) : null;
      if (b) this.pose(tp, b, s.x, s.z, s.yaw);
      return r;
    };
  }

  /** the player may leave the long cake and take a piece: it is theirs, and nobody is at the other end */
  private aloneOffered(s: SimState): boolean {
    const b = this.job.mine;
    if (!b || !walking(s)) return false;
    if (this.job.held === b) return !this.job.mateOf(b) && this.job.waited > ALONE_AFTER_S;
    return this.job.offered(s.player.x, s.player.z) === b && !b.ends[0] && !b.ends[1] && !this.friendNear(b.x, b.z);
  }

  private installActions(): void {
    const { job, ctx } = this;
    const spot = (b: Barrow | null) => (b ? { x: b.x, z: b.z, y: ctx.world.heightAt(b.x, b.z) } : null);
    ctx.onDispose(
      registerAction({
        id: "weddingCake.alone",
        priority: PRIORITY.pickUp + 32,
        blocks: true,
        label: (s) => (this.aloneOffered(s) ? "Carry a piece alone" : null),
        run: (s) => {
          if (!this.aloneOffered(s)) return false;
          const b = job.cut();
          if (b) this.hooks.alone(b);
        },
        at: () => spot(job.mine),
      }),
    );
    ctx.onDispose(
      registerAction({
        id: "weddingCake.letGo",
        priority: PRIORITY.pickUp + 31,
        blocks: true,
        label: () => (job.held ? "Put the cake down" : null),
        run: () => (job.held ? job.letGo() : false),
        at: () => spot(job.held),
      }),
    );
    ctx.onDispose(
      registerAction({
        id: "weddingCake.lift",
        priority: PRIORITY.pickUp + 30,
        blocks: true,
        label: (s) => (walking(s) && job.offered(s.player.x, s.player.z) ? "Take your end of the cake" : null),
        run: (s) => {
          const b = walking(s) ? job.offered(s.player.x, s.player.z) : null;
          if (!b) return false;
          job.take(b);
        },
        at: (s) => spot(job.offered(s.player.x, s.player.z)),
      }),
    );
  }
}
