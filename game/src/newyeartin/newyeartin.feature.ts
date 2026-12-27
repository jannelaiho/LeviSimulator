import * as THREE from "three";
import { audio } from "../audio";
import { type Actor, Actors } from "../events/actors";
import { type AppContext, defineFeature } from "../features/context";
import { pick, smooth } from "../math.ts";
import type { Ctx } from "../npc/common";
import { FEAT, type Look } from "../npc/rig";
import { angDiff } from "../npc/rng";
import { hasAnyKey } from "../cabins/catalogue";
import { pointAnchor } from "../place/anchors";
import { PRIORITY, registerAction } from "../player/actions";
import { emoteToBits } from "../player/emotes";
import { senderNear } from "../net/heard";
import { onFoot } from "../player/onFoot";
import { season, seasonDateMoved } from "../season";
import { winter } from "../season/winter";
import { inHand, type Equipped } from "../sim/equipped";
import type { SimState } from "../sim/types";
import { type HeatSource, registerHeat } from "../world/heat";
import { setThinSolids } from "../world/thinSolids";
import { type Cast, DIP_S, fortuneOf, freshSeed, HANGS_S, HOOK_S, HOST, isBusy, isRead, isReady, READ_S, shapeOf, SPLASH_S } from "./cast";
import { markTinCast } from "./castMark";
import { keptTin, wouldKeepTin } from "./kept";
import { castingPose, LADLE_EMOTE, TIN_OUT_EMOTE } from "./pose";
import type { ShapeId } from "./shapes";
import { BUCKET, FEET, FIRE, HOST_AT, SHEET_AT, TinStand, WORK_AT } from "./stand";
import { TIN_QID, validTin } from "./wire";

declare module "../features/context" {
  interface Handles {
    newyeartin: NewYearTin;
  }
}

const SEEN_M = 150;
const COMES_M = 70;
const REACH_M = 1.7;
const VIEW_M = 2.5;
const VIEW_ASIDE_M = 1.1;
const STEP_UP_S = 0.5;
const LEAVES_M = 0.6;
const CALLS_M = 13;
const CALLS_EVERY_S = 45;
const FRIEND_M = 4;
const RETELL_S = 4;
const SILENT_S = 14;
const IDLE_S = 60;
const REMEMBERED = 4;
const FORTUNE_S = 8;
const OWNER = "new-years-tin";
const HAND: Equipped = { kind: "empty", id: null };
const NOWHERE_Y = -9999;
const LIGHT = { up: 1.1, power: 26, reach: 11 };

const passes = (was: number, now: number, t: number): boolean => was < t && now >= t;

/** A lump cast under a date moved by hand is kept only where the game runs on the player's own machine. */
const dateIsReal = (): boolean => !seasonDateMoved() || location.hostname === "localhost" || location.hostname === "127.0.0.1";

const dress = (l: Look): void => {
  l.jacket = new THREE.Color("#7d2f3a");
  l.pants = new THREE.Color("#33302e");
  l.hat = new THREE.Color("#d8cdb4");
  l.scarf = new THREE.Color("#c9973f");
  l.scale = 0.95;
  l.bulk = 1.18;
  l.feat = ((l.feat ?? 0) | FEAT.MITTEN | FEAT.SMILE) & ~(FEAT.BACKPACK | FEAT.GOGGLES_UP);
};

class NewYearTin {
  readonly at = pointAnchor("newyear.tin");
  readonly yaw: number;
  cast: Cast | null = null;
  /** a friend's tin, begun while this player still reads their own */
  private next: Cast | null = null;
  private stand: TinStand | null = null;
  private readonly feet: { x: number; z: number; r: number };
  private readonly host: { x: number; z: number; yaw: number };
  private readonly fire: { x: number; y: number; z: number };
  private readonly bucket: { x: number; y: number; z: number };
  private readonly light = { x: 0, y: NOWHERE_Y, z: 0, color: new THREE.Color("#ff9a48"), intensity: LIGHT.power, distance: LIGHT.reach, flicker: true };
  private readonly heat: HeatSource;
  private readonly actors = new Actors();
  private readonly hand = new THREE.Vector3();
  private readonly mouth = new THREE.Vector3();
  private readonly from = { x: 0, z: 0, yaw: 0 };
  private readonly work: THREE.Vector3;
  private readonly sheet: THREE.Vector3;
  private readonly look = new THREE.Vector3();
  private looking = false;
  private reading = false;
  private readonly seen: ShapeId[] = [];
  private state: SimState | null = null;
  private hush = 0;
  private fresh = true;
  private near = false;
  private sinceWord = 0;
  private keeps = false;
  private calls = 0;

  constructor(private readonly ctx: AppContext) {
    const { world } = ctx;
    const [sx, sz] = world.stats.square;
    this.yaw = Math.atan2(sx - this.at.x, sz - this.at.z);
    this.feet = { ...this.place(FEET.x, FEET.z), r: 0.5 };
    const host = this.place(HOST_AT.x, HOST_AT.z);
    this.host = { ...host, yaw: Math.atan2(host.x - this.feet.x, host.z - this.feet.z) };
    const ground = world.heightAt(this.at.x, this.at.z);
    this.fire = { ...this.place(FIRE.x, FIRE.z), y: ground + FIRE.y };
    this.bucket = { ...this.place(BUCKET.x, BUCKET.z), y: ground + BUCKET.y };
    const [work, sheet] = [this.place(WORK_AT.x, WORK_AT.z), this.place(SHEET_AT.x, SHEET_AT.z)];
    this.work = new THREE.Vector3(work.x, ground + WORK_AT.y, work.z);
    this.sheet = new THREE.Vector3(sheet.x, ground + SHEET_AT.y, sheet.z);
    this.light.x = this.fire.x;
    this.light.z = this.fire.z;
    world.addLight?.(this.light);
    this.heat = { id: OWNER, kind: "heater", x: this.fire.x, z: this.fire.z, r: 3, power: 0.8, manual: true };
    registerHeat(this.heat);
    ctx.npcs.extras.push(this.draw);
  }

  private place(lx: number, lz: number): { x: number; z: number } {
    const [s, c] = [Math.sin(this.yaw), Math.cos(this.yaw)];
    return { x: this.at.x + lx * c + lz * s, z: this.at.z - lx * s + lz * c };
  }

  private setUp(): void {
    const { world, scene } = this.ctx;
    const { x, z } = this.at;
    const y = world.heightAt(x, z);
    const { group } = (this.stand = new TinStand());
    group.position.set(x, y, z);
    group.rotation.y = this.yaw;
    group.updateMatrixWorld(true);
    scene.add(group);
    world.clearGround(x, z, 2.6);
    setThinSolids(OWNER, TinStand.solids(x, z, this.yaw));
    this.light.y = y + LIGHT.up;
    this.heat.manual = false;
  }

  private takeDown(): void {
    this.drop();
    this.stand?.dispose();
    this.stand = null;
    setThinSolids(OWNER, []);
    this.light.y = NOWHERE_Y;
    this.heat.manual = true;
  }

  private mine(): Cast | null {
    return this.cast?.by === 0 ? this.cast : null;
  }

  private working(): Cast | null {
    const c = this.mine();
    return c && isBusy(c) && !(c.out >= 0 && this.walkedOff()) ? c : null;
  }

  private walkedOff(): boolean {
    const p = this.state?.player;
    return !p || this.fromFeet(p.x, p.z) > LEAVES_M;
  }

  private fromFeet(x: number, z: number): number {
    return Math.hypot(x - this.feet.x, z - this.feet.z);
  }

  /** Clears the stand, and tells friends when the player's own tin never reached the bucket. */
  private drop(): void {
    const c = this.mine();
    this.cast = this.next = null;
    if (c && c.out < 0) this.tell("leave");
  }

  stop(): void {
    if (this.cast) this.drop();
    this.lookAway();
  }

  private lookAway(): void {
    if (this.looking) this.ctx.rig.focus = null;
    this.looking = false;
    if (this.next) this.cast = this.next;
    this.next = null;
  }

  label(s: SimState): string | null {
    if (!this.stand || !onFoot(s) || this.fromFeet(s.player.x, s.player.z) > REACH_M) return null;
    const c = this.next ?? this.cast;
    if (!c || isRead(c)) return "Melt a tin horseshoe";
    if (c.by) return null;
    return isReady(c) ? "Pour the tin into the bucket" : c.out < 0 ? "Let it melt" : "Wait for the shadow";
  }

  use(s: SimState): boolean {
    if (!this.label(s)) return false;
    const c = this.mine();
    if (c && !isRead(c)) {
      if (isReady(c)) {
        c.out = 0;
        this.tell("done", c.seed);
      }
      return true;
    }
    if (s.player.mode === "ski") return this.say(HOST.skis);
    if (inHand(s, null, HAND).kind !== "empty") return this.say(HOST.hands);
    const seed = freshSeed(this.seen, Math.random);
    this.say(this.seen.length ? HOST.again : HOST.melt);
    this.seen.unshift(shapeOf(seed));
    this.seen.length = Math.min(this.seen.length, REMEMBERED);
    const p = s.player;
    this.from.x = p.x;
    this.from.z = p.z;
    this.from.yaw = p.yaw;
    this.cast = { seed, by: 0, melt: 0, out: -1 };
    this.next = null;
    this.tell("open", seed);
    return true;
  }

  private tell(op: string, ...data: number[]): void {
    this.ctx.get("net").sendQuest(op, TIN_QID, data);
    this.sinceWord = 0;
  }

  /** Repeated, for a friend who arrives halfway or missed a message. */
  private retell(c: Cast, dt: number): void {
    this.sinceWord += dt;
    if (this.sinceWord < RETELL_S || c.out >= READ_S) return;
    this.sinceWord = 0;
    this.ctx.get("net").sendCatchUp(c.out < 0 ? "open" : "done", TIN_QID, [c.seed]);
  }

  hear(id: number, op: string, data: readonly unknown[]): void {
    const net = this.ctx.get("net");
    if (!this.stand || id === net.selfId || !validTin(op, data) || !this.friendHere(id)) return;
    const own = this.mine();
    if (own && !isRead(own)) return;
    const c = this.looking ? this.next : this.cast;
    if (c && c.by !== id && !isRead(c)) return;
    if (op === "leave") {
      if (c?.by === id && c.out < 0) this.put(null);
      return;
    }
    const seed = data[0] as number;
    this.sinceWord = 0;
    if (op === "open" && c?.by === id && c.seed === seed) return;
    if (op === "open") this.put({ seed, by: id, melt: 0, out: -1 });
    else if (c?.by !== id || c.out < 0) this.put({ seed, by: id, melt: READ_S, out: c?.by === id ? 0 : HOOK_S });
  }

  private put(c: Cast | null): void {
    if (this.looking) this.next = c;
    else this.cast = c;
  }

  private say(text: string, seconds = 0): true {
    const { x, z } = this.host;
    this.ctx.npcs.bubbles.say(text, this.mouth.set(x, this.ctx.world.heightAt(x, z) + 1.95, z), { who: HOST.name, seconds });
    this.hush = CALLS_EVERY_S;
    return true;
  }

  /** Steps up to the fire and stays turned to it; walking off gives the ladle back. */
  tick(s: SimState): void {
    const c = this.working();
    if (!c || s !== this.state) return;
    const p = s.player;
    if (p.mode !== "walk" || s.interior || (c.melt > STEP_UP_S && c.out < DIP_S && this.walkedOff())) {
      if (c.out < 0) this.drop();
      return;
    }
    if (c.melt > STEP_UP_S) return;
    const k = smooth(c.melt / STEP_UP_S);
    p.x = this.from.x + (this.feet.x - this.from.x) * k;
    p.z = this.from.z + (this.feet.z - this.from.z) * k;
    p.vx = p.vz = 0;
    p.yaw = this.from.yaw + angDiff(this.from.yaw, this.yaw) * k;
  }

  /** `real` runs on while this player's game is paused, as a friend's tin does. */
  update(dt: number, real: number, s: SimState): void {
    if (s !== this.state) {
      this.drop();
      this.state = s;
      this.fresh = true;
      this.seen.length = 0;
      this.keeps = false;
      this.calls = 0;
    }
    const p = s.player;
    const d = s.interior ? Infinity : Math.hypot(p.x - this.at.x, p.z - this.at.z);
    const wanted = season().id === "nye";
    if (wanted !== !!this.stand && (this.fresh || d > COMES_M)) wanted ? this.setUp() : this.takeDown();
    this.fresh = false;
    const { stand } = this;
    this.near = !!stand && d < SEEN_M;
    if (stand) stand.group.visible = this.near;
    if (!stand || !this.near) {
      if (this.cast) this.drop();
      this.watch(dt, s);
      return;
    }
    this.goOn(this.cast?.by ? real : dt, dt > 0);
    this.nextGoesOn(real);
    this.watch(dt, s);
    stand.show(this.cast, this.castersHand());
    this.hush -= dt;
    if (d > CALLS_M) this.calls = 0;
    else if (this.hush <= 0 && !this.cast && onFoot(s)) this.call(s);
  }

  private goOn(dt: number, steams: boolean): void {
    const c = this.cast;
    if (!c) return;
    if (c.by === 0) this.retell(c, dt);
    else this.sinceWord += dt;
    if (c.out < 0) {
      const was = isReady(c);
      c.melt += dt;
      if (Math.floor(c.melt / 0.9) !== Math.floor((c.melt - dt) / 0.9)) audio.play("fireCrackle", this.fire, { gain: 1.1 });
      if (!was && isReady(c) && c.by === 0) this.say(HOST.ready);
      if (c.by ? this.friendGone(c.by) : c.melt > IDLE_S) this.drop();
      return;
    }
    const was = c.out;
    c.out += dt;
    if (passes(was, c.out, SPLASH_S)) {
      audio.play("splash", this.bucket, { gain: 0.35, pitch: 1.5 });
      audio.play("hiss", this.bucket, { gain: 0.45 });
    }
    if (steams && c.out > SPLASH_S && c.out < SPLASH_S + 1.4 && Math.floor(was / 0.2) !== Math.floor(c.out / 0.2))
      this.ctx.get("breath").steam(this.bucket.x, this.bucket.y, this.bucket.z);
    if (passes(was, c.out, HOOK_S)) this.say(HOST.hang);
    if (passes(was, c.out, READ_S)) {
      this.say(fortuneOf(c.seed), FORTUNE_S);
      if (c.by === 0) this.read(c.seed);
    }
    if (passes(was, c.out, READ_S + FORTUNE_S) && c.by === 0 && this.keeps) {
      this.keeps = false;
      if (!this.walkedOff()) this.say(this.state && hasAnyKey(this.state) ? HOST.shelf : HOST.keep);
    }
    if (c.out > READ_S + HANGS_S) this.cast = null;
  }

  private read(seed: number): void {
    markTinCast();
    const s = this.state;
    if (!s) return;
    const cmd = { winter: winter(), seed };
    this.keeps = dateIsReal() && wouldKeepTin(s, cmd);
    if (this.keeps) this.ctx.commands.push({ type: "tin", cmd });
  }

  /** Every other call to a player whose lump of this winter is kept tells its fortune again. */
  private call(s: SimState): void {
    const kept = keptTin(s);
    const again = !!kept && kept.winter === winter() && this.calls++ % 2 === 0;
    this.say(again ? `${HOST.recall} ${fortuneOf(kept.seed)}` : pick(HOST.invite), again ? FORTUNE_S : 0);
  }

  private nextGoesOn(dt: number): void {
    const c = this.next;
    if (!c) return;
    if (c.out < 0) c.melt += dt;
    else c.out += dt;
    if (c.out < 0 && this.friendGone(c.by)) this.next = null;
  }

  private friendGone(id: number): boolean {
    return this.sinceWord > SILENT_S || !this.friendHere(id);
  }

  private friendHere(id: number): boolean {
    return senderNear(this.ctx.get("net").remotes.map, id, this.feet.x, this.feet.z, FRIEND_M);
  }

  /** The view turns to the front of the stand and goes to the fire, and after the pouring over to the sheet; it is given back when the player walks off. */
  private watch(dt: number, s: SimState): void {
    const { rig } = this.ctx;
    const c = this.mine();
    const on = !!c && c.out < READ_S + FORTUNE_S && onFoot(s) && !this.walkedOff();
    if (!on) return this.lookAway();
    const reading = c.out >= HOOK_S - 0.6;
    const to = reading ? this.sheet : this.work;
    const k = this.looking ? 1 - Math.exp(-2.5 * dt) : 1;
    this.look.lerp(to, k);
    rig.focusSide += ((reading ? -VIEW_ASIDE_M : VIEW_ASIDE_M) - rig.focusSide) * k;
    if (!this.looking || reading !== this.reading) rig.focusYaw = this.yaw;
    this.reading = reading;
    this.looking = true;
    rig.focus = this.look;
    rig.focusDist = VIEW_M;
  }

  private castersHand(): THREE.Vector3 | null {
    const c = this.cast?.by ? this.cast : this.working();
    if (!c || !isBusy(c)) return null;
    const { ctx, hand } = this;
    const { view } = ctx.get("crime");
    if (c.by === 0) view.handPos(hand, ctx.avatar.renderedYaw);
    else {
      const r = ctx.get("net").remotes.map.get(c.by);
      if (!r?.visible || r.held.far || this.fromFeet(r.held.x, r.held.z) > LEAVES_M * 2) return null;
      view.handOf(hand, r.held.x, r.held.y, r.held.z, r.held.yaw, r.drawnPose, r.look);
    }
    return this.stand!.group.worldToLocal(hand);
  }

  installPose(): void {
    const { avatar } = this.ctx;
    const prev = avatar.emote;
    avatar.emote = (t, mode, time) => {
      const c = mode === "walk" ? this.working() : null;
      return c ? castingPose(t, time, c.melt, c.out) : (prev?.(t, mode, time) ?? null);
    };
    const net = this.ctx.get("net");
    const bits = net.emoteBits;
    net.emoteBits = () => {
      const c = this.working();
      return c ? emoteToBits(c.out < 0 ? LADLE_EMOTE : TIN_OUT_EMOTE) : (bits?.() ?? 0);
    };
  }

  private readonly draw = (c: Ctx): void => {
    this.actors.begin();
    if (this.near) {
      const { x, z, yaw } = this.host;
      const a: Actor = this.actors.get(OWNER, "local", "local", dress);
      a.noTalk = a.pinned = true;
      this.actors.set(a, x, c.world.heightAt(x, z), z, yaw, "idle");
    }
    this.actors.end();
    this.actors.draw(c);
  };

  dispose(): void {
    this.lookAway();
    this.takeDown();
    const i = this.ctx.npcs.extras.indexOf(this.draw);
    if (i >= 0) this.ctx.npcs.extras.splice(i, 1);
  }

  readonly spot = (): { x: number; z: number; r: number } => this.feet;
}

export default defineFeature("newyeartin", {
  after: ["events", "season", "net", "crime", "breath", "coldspot"],
  mount(ctx) {
    const tin = new NewYearTin(ctx);
    tin.installPose();
    ctx.onDispose(
      registerAction({
        id: "newyear:tin",
        priority: PRIORITY.vehicle + 12,
        blocks: true,
        label: (s) => tin.label(s),
        at: tin.spot,
        run: (s) => tin.use(s),
      }),
    );
    ctx.onDispose(ctx.get("net").listenQuest(TIN_QID, (id, _nick, op, data) => tin.hear(id, op, data)));
    ctx.onTick("afterStep", (t) => tin.tick(t.state));
    ctx.onFrame("afterNpcs", (f) => {
      if (f.playing) tin.update(f.paused ? 0 : f.dt, f.dt, f.state);
      else tin.stop();
    });
    ctx.onDispose(() => tin.dispose());
    ctx.debug("newyeartin", tin);
    return tin;
  },
});
