import * as THREE from "three";
import { audio } from "../audio";
import { type AppContext, defineFeature } from "../features/context";
import { cueBend, type Reached } from "../hands/cue";
import { actionById, registerAction } from "../player/actions";
import type { SimState } from "../sim/types";
import { touchesSolid } from "../world/standingRoom";
import { RoundSolids } from "../world/thinSolids";
import { inTheWay } from "../world/wayFree";
import { LanternBook } from "./book";
import { AHEAD_M, HEIGHT, type Lantern, REACH_M, SOLID_R, hasRoom, isBuilt, nearest } from "./rules";
import { LanternView } from "./view";
import { LANTERN_QID } from "./wire";

declare module "../features/context" {
  interface Handles {
    snowLanterns: SnowLanterns;
  }
}

const FORT_ACTION = "snowfort:pack";
const GIVE_ACTION = "social:give";
const FLAT_ENOUGH = 0.94;
const SLOW_ENOUGH = 2.5;
const BEND_MAX_S = 1.6;
/** The wire rounds a place to the centimetre, so a friend's lantern needs a little less room than one begun here. */
const HEARD_SLACK_M = 0.15;
const _n = new THREE.Vector3();
const ownUnlit = (l: Lantern): boolean => l.owner === 0 && !l.lit;

type Work = { kind: "begin"; x: number; z: number } | { kind: "ring" | "light"; l: Lantern };

export class SnowLanterns {
  readonly book: LanternBook;
  readonly view: LanternView;
  private readonly solids = new RoundSolids("snowlantern");
  private work: Work | null = null;
  private reached: Reached | null = null;
  private workS = 0;
  private time = 0;
  private readonly spot = { x: 0, z: 0, r: SOLID_R };

  constructor(
    private readonly ctx: AppContext,
    private readonly busy: () => boolean,
  ) {
    const net = ctx.get("net");
    const world = ctx.world;
    this.book = new LanternBook(
      {
        online: () => net.selfId > 0 && !net.holdSend,
        selfId: () => net.selfId,
        send: (op, data) => net.sendQuest(op, LANTERN_QID, data),
        sendCatchUp: (op, data) => net.sendCatchUp(op, LANTERN_QID, data),
        inRoom: (id) => net.remotes.map.has(id),
      },
      { heightAt: (x, z) => world.heightAt(x, z), free: (x, z) => this.groundFree(x, z, SOLID_R - HEARD_SLACK_M) },
    );
    this.view = new LanternView(world);
    ctx.scene.add(this.view.group);
    world.addLight?.(this.view.light);
  }

  private groundFree(x: number, z: number, r: number): boolean {
    const w = this.ctx.world;
    return !w.isOnRoad(x, z) && !w.pisteAt(x, z) && !inTheWay(w, x, z, r);
  }

  private spotFree(x: number, z: number): boolean {
    const w = this.ctx.world;
    const p = w.placement;
    if (p && (p.obstacleNear(x, z, SOLID_R) || p.nearBuilding(x, z, SOLID_R))) return false;
    return this.groundFree(x, z, SOLID_R) && !touchesSolid(w, x, z, SOLID_R) && hasRoom(this.book.list, x, z);
  }

  private onOpenSnow(s: SimState): boolean {
    const p = s.player;
    if (s.interior || s.blackout || p.mode !== "walk" || !p.grounded || p.speed > SLOW_ENOUGH || (s.brawl?.downT ?? 0) > 0) return false;
    if (p.bench || p.butt || this.busy() || this.work) return false;
    return true;
  }

  canStart(s: SimState): boolean {
    if (s.crime?.weapon?.id !== "snowball" || !this.onOpenSnow(s)) return false;
    if (actionById(GIVE_ACTION)?.label(s) != null) return false;
    const p = s.player;
    const w = this.ctx.world;
    return !p.onRoad && !w.isOnRoad(p.x, p.z) && !w.pisteAt(p.x, p.z) && w.normalAt(p.x, p.z, _n).y >= FLAT_ENOUGH;
  }

  private fortLabel(s: SimState): string | null {
    return actionById(FORT_ACTION)?.label(s) ?? null;
  }

  stackLabel(s: SimState): string | null {
    if (!this.canStart(s)) return null;
    return this.fortLabel(s) ?? "Stack a snow lantern";
  }

  stackHoldLabel(s: SimState): string | null {
    return this.canStart(s) && this.fortLabel(s) !== null ? "Stack a snow lantern" : null;
  }

  tapStack(s: SimState): boolean {
    if (!this.canStart(s)) return false;
    const fort = actionById(FORT_ACTION);
    if (fort && fort.label(s) !== null) return fort.run(s, this.ctx.commands) !== false;
    return this.start(s);
  }

  start(s: SimState): boolean {
    if (!this.canStart(s)) return false;
    const p = s.player;
    const x = p.x - Math.sin(p.yaw) * AHEAD_M;
    const z = p.z - Math.cos(p.yaw) * AHEAD_M;
    if (!this.spotFree(x, z)) {
      this.ctx.toast("No room for a snow lantern.", "info");
      return true;
    }
    this.ctx.push({ type: "crime", cmd: { a: "pack" } });
    this.begin({ kind: "begin", x, z }, x, z);
    return true;
  }

  tendable(s: SimState): Lantern | null {
    if (!this.onOpenSnow(s)) return null;
    return nearest(this.book.list, s.player.x, s.player.z, REACH_M, ownUnlit);
  }

  tendSpot(s: SimState): { x: number; z: number; r: number } | null {
    const l = this.tendable(s);
    if (!l) return null;
    this.spot.x = l.x;
    this.spot.z = l.z;
    return this.spot;
  }

  tendLabel(s: SimState): string | null {
    const l = this.tendable(s);
    if (!l) return null;
    return isBuilt(l) ? "Light the candle in the snow lantern" : "Add snowballs to the lantern";
  }

  tend(s: SimState): boolean {
    const l = this.tendable(s);
    if (!l) return false;
    this.begin({ kind: isBuilt(l) ? "light" : "ring", l }, l.x, l.z);
    return true;
  }

  private begin(work: Work, x: number, z: number): void {
    this.work = work;
    this.workS = 0;
    this.reached = cueBend("putdown", { x, y: this.ctx.world.heightAt(x, z), z }, work.kind === "light" ? "pocket" : "weapon");
  }

  private finish(work: Work): void {
    if (work.kind === "begin") {
      if (!hasRoom(this.book.list, work.x, work.z)) return;
      const l = this.book.begin(work.x, work.z);
      audio.play("crunch", { x: l.x, y: l.y + 0.1, z: l.z }, { gain: 0.4, pitch: 1.1 });
      return;
    }
    const { l } = work;
    if (!this.book.list.includes(l)) return;
    if (work.kind === "ring") {
      this.book.addRing(l);
      audio.play("crunch", { x: l.x, y: l.y + 0.3, z: l.z }, { gain: 0.35, pitch: 1.2 });
    } else {
      this.book.light(l);
      audio.play("scratch", { x: l.x, y: l.y + 0.3, z: l.z }, { gain: 0.3, pitch: 1.3 });
    }
  }

  tick(dt: number): void {
    const work = this.work;
    if (!work) return;
    this.workS += dt;
    if (this.reached && !this.reached() && this.workS < BEND_MAX_S) return;
    this.work = null;
    this.reached = null;
    this.finish(work);
  }

  welcome(room: string): void {
    this.book.welcome(room);
  }

  hear(id: number, op: string, data: readonly unknown[]): void {
    this.book.hear(id, op, data);
  }

  update(dt: number, eye: THREE.Vector3): void {
    this.time += dt;
    this.book.tick(dt);
    for (const l of this.book.list) this.solids.add(l.x, l.z, SOLID_R, l.y + (HEIGHT * l.stage) / 6);
    this.solids.publish();
    this.view.update(this.book.list, this.book.version, dt, this.time, this.ctx.gfx.night, eye);
  }

  dispose(): void {
    this.work = null;
    this.reached = null;
    this.solids.publish();
    this.ctx.scene.remove(this.view.group);
    this.view.dispose();
  }

  debug(): { owner: number; sid: number; x: number; z: number; stage: number; lit: boolean; told: number }[] {
    return this.book.list.map(({ owner, sid, x, z, stage, lit, told }) => ({ owner, sid, x, z, stage, lit, told }));
  }
}

export default defineFeature("snowLanterns", {
  after: ["net", "snowball", "snowForts"],
  mount(ctx) {
    const snowball = ctx.get("snowball");
    const lanterns = new SnowLanterns(ctx, () => snowball.busy());
    const net = ctx.get("net");
    ctx.onDispose(
      registerAction({
        id: "snowlantern:stack",
        priority: 109,
        ground: true,
        label: (s) => lanterns.stackLabel(s),
        holdLabel: (s) => lanterns.stackHoldLabel(s),
        run: (s) => lanterns.tapStack(s),
        hold: (s) => void lanterns.start(s),
      }),
    );
    ctx.onDispose(
      registerAction({
        id: "snowlantern:tend",
        priority: 130,
        label: (s) => lanterns.tendLabel(s),
        run: (s) => lanterns.tend(s),
        at: (s) => lanterns.tendSpot(s),
      }),
    );
    ctx.onDispose(net.listenQuest(LANTERN_QID, (id, _nick, op, data) => lanterns.hear(id, op, data)));
    const prevWelcome = net.onWelcome;
    net.onWelcome = (room, resumed) => {
      prevWelcome?.(room, resumed);
      lanterns.welcome(room);
    };
    ctx.onDispose(() => {
      net.onWelcome = prevWelcome;
    });
    ctx.onTick("afterStep", (t) => lanterns.tick(t.dt));
    ctx.onFrame("afterNpcs", (f) => {
      if (!f.playing) return;
      // friends ask for this page's lanterns also while its map or Help is open
      if (f.paused) lanterns.book.tick(f.dt);
      else lanterns.update(f.dt, ctx.camera.position);
    });
    ctx.onDispose(() => lanterns.dispose());
    ctx.debug("snowLanterns", lanterns);
    return lanterns;
  },
});
