import { artValue } from "../art/hooks";
import { type Actor, Actors } from "../events/actors";
import { type AppContext, defineFeature } from "../features/context";
import { runIdle } from "../idle";
import { type Ctx, unseen } from "../npc/common";
import type { Pose } from "../npc/rig";
import { angDiff } from "../npc/rng";
import { wallsOf } from "../npc/walls";
import { goatAt, type GoatRoute, PACE, type Phase, phaseAt, RoutePlan, type Spot } from "../nuutti/route";
import { place } from "../place";
import type { SimState } from "../sim/types";
import { CarrierThings, carrierPose, dressCarrier } from "./carrier";
import { pickHouses, ROUND_S, roundSeconds } from "./round";

const KEY = "post-carrier";
const TURN_RATE = 5;
/** The place of the second goat: nearly straight in front of the door. */
const LANE = 1;
const WALL_CLEAR_M = 0.7;
const SEEN_M = 180;
const NOSE_M = 1.1;
const NOSE_R = 1.2;
const SLOPE_M = 1.2;

export class PostRound {
  route: GoatRoute | null = null;
  readonly spot: Spot = { x: 0, z: 0, yaw: 0, walking: false };
  readonly actors = new Actors();
  readonly things = new CarrierThings();
  private readonly phase: Phase = { leg: 0, t: 0, atDoor: false };
  private secs = -1;
  /** Real seconds lost to people standing in the way. */
  private late = 0;
  private day = -1;
  private hold = 0;
  private carrier: Actor | null = null;

  constructor(private readonly ctx: AppContext) {
    const { world, npcs } = ctx;
    this.actors.brawl = npcs.brawl;
    this.actors.onDrawn = (_key, a, pose) => {
      this.things.carry(a, pose, a.look, a.gsp ?? 0);
    };
    npcs.root.add(this.things.group);
    npcs.extras.push(this.draw);
    const clear = (x: number, z: number): boolean => !wallsOf(world).pushOut(x, z, WALL_CLEAR_M);
    const houses = pickHouses(world.doors, place.core.x, place.core.z, clear);
    if (houses.length < 2) return;
    const plan = new RoutePlan(world.features.roads, houses, ROUND_S, clear);
    runIdle(() => {
      this.route = plan.step();
      return this.route !== null;
    });
  }

  update(dt: number, s: SimState): void {
    const day = Math.floor(s.time / 1440);
    if (day !== this.day) {
      this.day = day;
      this.late = 0;
    }
    const since = roundSeconds(s.time);
    this.hold = Math.max(0, this.hold - dt);
    if (since >= 0 && this.route) {
      if (this.isHeld(s)) this.late = Math.min(since, this.late + dt);
      this.secs = Math.max(0, since - this.late);
      goatAt(this.route, phaseAt(this.route, this.secs, this.phase), LANE, this.spot);
    } else this.secs = -1;
    this.things.group.visible = !s.interior && this.actors.has(KEY) && Math.hypot(s.player.x - this.spot.x, s.player.z - this.spot.z) < SEEN_M;
  }

  private isHeld(s: SimState): boolean {
    if (this.secs < 0 || !this.actors.has(KEY)) return false;
    if (this.hold > 0 || this.actors.get(KEY, "local", "local").fight) return true;
    const { x, z, yaw, walking } = this.spot;
    return walking && !s.interior && Math.hypot(x - Math.sin(yaw) * NOSE_M - s.player.x, z - Math.cos(yaw) * NOSE_M - s.player.z) < NOSE_R;
  }

  private readonly draw = (c: Ctx): void => {
    this.actors.begin();
    if (this.secs >= 0) this.stand(c);
    this.actors.end();
    this.things.letGo();
    this.actors.draw(c);
    if (!this.actors.has(KEY)) this.carrier = null;
    if (this.carrier && !this.carrier.fight) this.things.park(this.carrier, this.slope(this.carrier));
  };

  private stand(c: Ctx): void {
    const p = this.spot;
    const y = c.world.heightAt(p.x, p.z);
    const fresh = !this.actors.placed(KEY);
    if (fresh && !c.fill && !unseen(c, p.x, y, p.z, SEEN_M)) return;
    const a = this.actors.get(KEY, "local", "local", dressCarrier);
    if (fresh) {
      a.own = this.pose;
      a.holdTalk = this.wait;
    }
    const yaw = fresh ? p.yaw : a.yaw + angDiff(a.yaw, p.yaw) * Math.min(1, c.dt * TURN_RATE);
    this.actors.set(a, p.x, y, p.z, yaw, p.walking ? "walk" : "idle", p.walking ? PACE : 0);
    this.carrier = a;
  }

  private slope(a: Actor): number {
    const { heightAt } = this.ctx.world;
    return Math.atan2(heightAt(a.x - Math.sin(a.yaw) * SLOPE_M, a.z - Math.cos(a.yaw) * SLOPE_M) - a.y, SLOPE_M);
  }

  private readonly pose = (pose: Pose, a: Actor, time: number, speed: number): void => carrierPose(pose, a.look, speed, time);
  private readonly wait = (seconds: number): void => {
    this.hold = Math.max(this.hold, seconds);
  };

  dispose(): void {
    const { extras } = this.ctx.npcs;
    const i = extras.indexOf(this.draw);
    if (i >= 0) extras.splice(i, 1);
    this.things.group.removeFromParent();
    this.things.dispose();
  }
}

export default defineFeature("postround", {
  after: ["events"],
  mount(ctx) {
    if (!artValue("postRound", false)) return;
    const post = new PostRound(ctx);
    ctx.onFrame("afterNpcs", (f) => {
      if (f.playing && !f.paused) post.update(f.dt, f.state);
    });
    ctx.debug("postRound", post);
    ctx.onDispose(() => post.dispose());
  },
});
