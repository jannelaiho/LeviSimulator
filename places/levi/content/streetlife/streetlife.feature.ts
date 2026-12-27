import * as THREE from "three";
import { audio } from "../../../../game/src/audio";
import { Repeat } from "../../../../game/src/audio/repeat";
import { type Actor, Actors } from "../../../../game/src/events/actors";
import { Path } from "../../../../game/src/events/path";
import { type AppContext, defineFeature, type FrameInfo } from "../../../../game/src/features/context";
import { turnedTo } from "../../../../game/src/math";
import { castLook, recast } from "../../../../game/src/npc/body/cast";
import { type Ctx, unseen } from "../../../../game/src/npc/common";
import type { Look, Pose } from "../../../../game/src/npc/rig";
import { FARM, newArmFrame, newBodyFrame, placeArm, placeFigure } from "../../../../game/src/npc/skeleton";
import { sawSlide } from "../../../../game/src/fallentree/pose";
import { PRIORITY, registerAction } from "../../../../game/src/player/actions";
import { onFoot } from "../../../../game/src/player/onFoot";
import { season } from "../../../../game/src/season";
import { hourOfDay } from "../../../../game/src/sim/state";
import { TIME_SCALE } from "../../../../game/src/sim/timeScale";
import type { SimState } from "../../../../game/src/sim/types";
import { setThinSolids } from "../../../../game/src/world/thinSolids";
import { Jay, LazyDog } from "./creatures";
import { type Cue, JAY_BACK_S, POSES, sawnAt, squeeze, sweepAt } from "./poses";
import { BROOM_M, buildHeld, buildProps, sparkAt } from "./props";
import { BAND, onDays, type Person, type Said, type Scene, type SceneId, SCENES, walks } from "./scenes";
import { Player } from "./sound";
import { newStep, stepAt } from "./walk";

declare module "../../../../game/src/features/context" {
  interface Handles {
    streetlife: StreetLife;
  }
}

const NEAR_M = 380;
const HELD_M = 90;
const HEARD_M = 13;
const REACH_M = 3.2;
const SNOW_FROM = 0.5;
const LINE_EVERY_S = 11;
const FIRST_LINE_S = 1.2;
const ANSWER_GAP_S = 2.2;
const ASK_AGAIN_S = 4;
const FUN = 4;
const BAND_FUN = 8;
const TOW_M = 2.6;
const TURN_RATE = 6;
const STEP_M = 0.4;
const COUNT_EVERY_S = 3;
const REUNION: Said = [0, '"Listen. Three streets, one polka."'];
const DOG_AT = [0.75, -0.1] as const;
const DOG_R = 0.4;
/** `headAt` is this far over a hat. */
const HAT_LOW_M = 0.12;
const DOG_SINKS_M = 0.07;
const NOBODY = 1e6;
const SPARK_TURNS_PER_S = 24;
const SWEEP_AHEAD_M = 0.95;
const SWEEP_WIDE_M = 0.5;

const BODY = newBodyFrame();
const ARM = newArmFrame();
const FORWARD = new THREE.Vector3(0, 0, -1);
const UP = new THREE.Vector3(0, 1, 0);
const ONE = new THREE.Vector3(1, 1, 1);
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _way = new THREE.Vector3();
const _hand = new THREE.Vector3();
const _turn = new THREE.Euler(0, 0, 0, "YXZ");
/** The same number from 0 to 1 for the same `n`, with no order in it. */
const dealt = (n: number): number => {
  const v = Math.sin(n * 12.9898) * 43758.5453;
  return v - Math.floor(v);
};

type HeldMesh = ReturnType<typeof buildHeld>;
const put = (m: HeldMesh, at: THREE.Matrix4): void => {
  m.matrix.copy(at);
  m.matrixWorldNeedsUpdate = true;
  m.visible = true;
};
function handOf(out: THREE.Vector3, pose: Pose, look: Look, left: boolean, m: ReturnType<typeof placeFigure>): THREE.Vector3 {
  placeArm(ARM, BODY.torso, pose, left, look.bulk, m);
  return out.set(0, -FARM - 0.06, 0).applyMatrix4(ARM.fore);
}

interface Member {
  key: string;
  wire: string;
  light: string;
  who: Person;
  tweak: (l: Look) => void;
  own: NonNullable<Actor["own"]>;
}

class Stage {
  on = false;
  x: number;
  z: number;
  yaw = 0;
  props: THREE.Mesh | null = null;
  readonly held = new Map<string, HeldMesh>();
  readonly members: Member[];
  readonly cue: Cue = { since: NOBODY, asked: 0, beat: 0 };
  readonly path: Path | null = null;
  readonly step = newStep();
  readonly tyre = { x: Number.NaN, z: 0 };
  readonly player: Player | null;
  readonly sound: Repeat | null;
  met = false;
  seconds = 0;
  line = 0;
  lineIn = FIRST_LINE_S;
  /** what is still to be said of the last answer */
  said: readonly Said[] = [];
  next = 0;
  nextIn = 0;
  counted = 0;

  constructor(
    readonly id: SceneId,
    readonly scene: Scene,
    roads: AppContext["world"]["features"]["roads"],
  ) {
    if (walks(scene)) {
      this.path = new Path(roads.find((r) => r.name === scene.street)!.points);
      this.x = this.path.pts[0][0];
      this.z = this.path.pts[0][1];
    } else {
      [this.x, this.z] = scene.at;
      this.yaw = scene.yaw;
    }
    this.player = BAND.includes(id) ? new Player(id) : null;
    this.sound = scene.sound ? new Repeat(scene.sound.every) : null;
    this.members = scene.people.map((who, i) => {
      const strike = POSES[who.pose ?? "stand"];
      return {
        key: `${id}:${i}`,
        wire: `sparkler:${i}`,
        light: `sparks:${i}`,
        who,
        tweak: (l) => {
          if (who.outfit !== "kid") Object.assign(l, castLook(l, who.outfit, who.cast));
          if (who.jacket) {
            l.jacket = new THREE.Color(who.jacket);
            Object.assign(l, recast(l, {}));
          }
          if (who.scale) l.scale = who.scale;
        },
        own: (pose, a, _t, v) => strike(pose, this.seconds, a, this.cue, v),
      };
    });
  }

  worldX(lx: number, lz: number): number {
    return this.x + lx * Math.cos(this.yaw) + lz * Math.sin(this.yaw);
  }
  worldZ(lx: number, lz: number): number {
    return this.z - lx * Math.sin(this.yaw) + lz * Math.cos(this.yaw);
  }
}

export class StreetLife {
  readonly stages: Stage[];
  private readonly actors = new Actors();
  private readonly byKey = new Map<string, readonly [Stage, Member]>();
  private readonly jay = new Jay();
  private readonly dog = new LazyDog();
  private readonly at = new THREE.Vector3();
  private readonly hat = new THREE.Vector3();
  private c: Ctx | null = null;
  private together = false;

  constructor(private readonly ctx: AppContext) {
    this.stages = (Object.keys(SCENES) as SceneId[]).map((id) => new Stage(id, SCENES[id], ctx.world.features.roads));
    for (const s of this.stages) for (const m of s.members) this.byKey.set(m.key, [s, m]);
    ctx.scene.add(this.jay.batch.group, this.dog.batch.group);
    this.actors.onDrawn = this.carry;
    ctx.npcs.extras.push(this.draw);
  }

  private readonly draw = (c: Ctx): void => {
    this.c = c;
    const s = this.ctx.state();
    const hour = hourOfDay(s);
    const seconds = (s.time % 1440) / TIME_SCALE;
    const today = season();
    const wintry = today.snowCover >= SNOW_FROM;
    let changed = false;
    this.jay.hide();
    this.dog.hide();
    for (const g of this.stages) {
      g.seconds = seconds;
      if (walks(g.scene)) this.walk(g, c.dt);
      const near = Math.hypot(g.x - c.px, g.z - c.pz) < NEAR_M;
      const want = near && wintry && hour >= g.scene.hours[0] && hour < g.scene.hours[1] && onDays(g.scene.days, today.month, today.day);
      if (want !== g.on && (!near || c.fill || unseen(c, g.x, c.world.heightAt(g.x, g.z), g.z))) {
        this.turn(g, want);
        changed = true;
      }
      for (const m of g.held.values()) m.visible = false;
      if (g.on) this.place(g, c);
    }
    if (changed) this.settle();
    this.actors.draw(c);
  };

  private walk(g: Stage, dt: number): void {
    if (!walks(g.scene)) return;
    const { along, side, turn } = stepAt(g.scene, g.seconds, g.step);
    const [x, z, ux, uz] = g.path!.at(along, AT);
    const fresh = Math.hypot(x - g.x, z - g.z) > 10;
    g.x = x - uz * side;
    g.z = z + ux * side;
    g.yaw = turnedTo(g.yaw, Math.atan2(-ux, -uz) + turn, fresh ? 1 : dt * TURN_RATE);
  }

  private turn(g: Stage, on: boolean): void {
    g.on = on;
    g.tyre.x = Number.NaN;
    if (!on) for (const m of g.members) this.actors.remove(m.key);
    else this.buildProps(g);
    if (g.props) g.props.visible = on;
  }

  /** Puts up what stands in every scene, so that the scan for things inside each other sees it. */
  buildAll(): void {
    for (const g of this.stages) this.buildProps(g);
  }

  private buildProps(g: Stage): void {
    if (!g.scene.props || g.props) return;
    const base = this.ctx.world.heightAt(g.x, g.z);
    g.props = buildProps(g.scene.props, (x, z) => this.floor(g.worldX(x, z), g.worldZ(x, z)) - base);
    g.props.position.set(g.x, base, g.z);
    g.props.rotation.y = g.yaw;
    this.ctx.scene.add(g.props);
  }

  /** The ground with the snowbank on it. */
  private floor(x: number, z: number): number {
    const y = this.ctx.world.heightAt(x, z);
    return y + Math.max(0, -(this.c?.batch.sinkAt?.(x, y, z) ?? 0));
  }

  private settle(): void {
    const list: number[] = [];
    for (const g of this.stages) {
      if (!g.on) continue;
      for (const [x, z, r] of g.scene.solid ?? []) list.push(g.worldX(x, z), g.worldZ(x, z), r, 0, 0);
      if (g.id === "konttisenkuja") list.push(g.worldX(...DOG_AT), g.worldZ(...DOG_AT), DOG_R, 0, 0);
    }
    setThinSolids("streetlife", list);
  }

  private place(g: Stage, c: Ctx): void {
    const walking = walks(g.scene);
    const flat = g.scene.props === "sawing" ? this.ctx.world.heightAt(g.x, g.z) : Number.NaN;
    for (const m of g.members) {
      const a = this.actors.get(m.key, m.who.outfit, m.who.outfit === "kid" ? "kid" : "tourist", m.tweak);
      a.own = m.own;
      a.noTalk = true;
      const [lx, lz] = m.who.at;
      const x = g.worldX(lx, lz);
      const z = g.worldZ(lx, lz);
      const ground = c.world.heightAt(x, z);
      const y = (Number.isNaN(flat) ? ground : flat) + Math.max(0, c.batch.sinkAt?.(x, ground, z) ?? 0);
      const yaw = walking ? g.yaw : g.yaw + Math.atan2(lx - m.who.looksAt[0], lz - m.who.looksAt[1]);
      this.actors.set(a, x, y, z, yaw, walking ? "walk" : "idle");
    }
    if (g.scene.props === "sawing" && Math.hypot(g.x - c.cam.x, g.z - c.cam.z) < HELD_M) {
      _p.set(0, sawnAt(g.seconds), sawSlide(g.seconds));
      g.props!.updateMatrixWorld();
      put(this.hold(g, "saw"), _m.makeTranslation(_p).premultiply(g.props!.matrixWorld));
    }
  }

  /** The mesh of something carried, made when somebody first comes close enough to see it. */
  private hold(g: Stage, name: Parameters<typeof buildHeld>[0], slot: string = name): HeldMesh {
    let m = g.held.get(slot);
    if (!m) {
      m = buildHeld(name);
      g.held.set(slot, m);
      this.ctx.scene.add(m);
    }
    return m;
  }

  private readonly carry = (key: string, a: Actor, pose: Pose): void => {
    const c = this.c!;
    const [g, m] = this.byKey.get(key)!;
    const near = Math.hypot(a.x - c.cam.x, a.z - c.cam.z);
    if (near > HELD_M) return;
    const y = a.y - (c.batch.sinkAt?.(a.x, c.world.heightAt(a.x, a.z), a.z) ?? 0);
    const motion = placeFigure(BODY, a.x, y, a.z, a.yaw, pose, a.look);
    const held = m.who.held;
    if (held === "letter" || held === "cork" || held === "packet") {
      handOf(_hand, motion.pose, a.look, false, motion);
      put(this.hold(g, held), _m.compose(_hand, _q.setFromAxisAngle(UP, a.yaw), ONE));
    } else if (held === "sparkler") this.sparkle(g, m, a, motion);
    else if (held === "broom") this.sweep(g, a, motion);
    else if (held) this.play(g, held);
    if (g.id === "sieppuratie") this.feed(g, a, motion, near);
    else if (g.id === "konttisenkuja") this.leash(g, a, motion, near);
    else if (g.id === "ylalevintie") this.tow(g, y);
  };

  private play(g: Stage, held: "tuba" | "clarinet" | "accordion"): void {
    if (held !== "accordion") return put(this.hold(g, held), BODY.torso);
    const pull = squeeze(g.cue.beat);
    put(this.hold(g, held), _m.makeTranslation(pull * 0.3, 0, 0).premultiply(BODY.torso));
    put(this.hold(g, "accordionLeft"), _m.makeTranslation(-pull, 0, 0).premultiply(BODY.torso));
    _p.set((0.09 + pull * 0.3 - 0.11 - pull) / 2, 0.22, -0.28);
    put(this.hold(g, "bellows"), _m.compose(_p, _q.identity(), _s.set(0.2 + pull * 1.3, 1, 1)).premultiply(BODY.torso));
  }

  private sparkle(g: Stage, who: Member, a: Actor, motion: ReturnType<typeof placeFigure>): void {
    handOf(_hand, motion.pose, a.look, false, motion);
    put(this.hold(g, "sparkler", who.wire), _m.compose(_hand, _q.setFromAxisAngle(UP, a.yaw), ONE));
    const n = Math.floor(g.seconds * SPARK_TURNS_PER_S) + a.seed * 100;
    _turn.set(dealt(n) * 6.283, dealt(n + 0.37) * 6.283, 0);
    put(this.hold(g, "sparks", who.light), _m.compose(sparkAt(_p, _hand, a.yaw), _q.setFromEuler(_turn), _s.setScalar(0.75 + 0.5 * dealt(n + 0.71))));
  }

  private sweep(g: Stage, a: Actor, motion: ReturnType<typeof placeFigure>): void {
    handOf(_hand, motion.pose, a.look, false, motion);
    const side = sweepAt(g.seconds) * SWEEP_WIDE_M;
    const x = a.x - Math.sin(a.yaw) * SWEEP_AHEAD_M + Math.cos(a.yaw) * side;
    const z = a.z - Math.cos(a.yaw) * SWEEP_AHEAD_M - Math.sin(a.yaw) * side;
    _way.set(x - _hand.x, this.floor(x, z) + 0.03 - _hand.y, z - _hand.z);
    const long = _way.length();
    _turn.set(Math.asin(_way.y / long), Math.atan2(-_way.x, -_way.z), 0);
    put(this.hold(g, "broom"), _m.compose(_hand, _q.setFromEuler(_turn), _s.set(1, 1, long / BROOM_M)));
  }

  private feed(g: Stage, a: Actor, motion: ReturnType<typeof placeFigure>, near: number): void {
    handOf(_hand, motion.pose, a.look, false, motion).y += 0.05;
    this.ctx.avatar.headAt(this.hat).y -= HAT_LOW_M;
    this.jay.draw(g.seconds, g.cue.since, _hand, this.hat, a.yaw + 1.9, near);
  }

  private leash(g: Stage, a: Actor, motion: ReturnType<typeof placeFigure>, near: number): void {
    const c = this.c!;
    const x = g.worldX(...DOG_AT);
    const z = g.worldZ(...DOG_AT);
    handOf(_hand, motion.pose, a.look, false, motion);
    this.dog.draw(g.seconds, c.dt, g.cue.since, x, this.floor(x, z) - DOG_SINKS_M, z, g.yaw - 0.9, near);
    this.rope(this.hold(g, "line"), _hand, this.dog.neck);
  }

  private tow(g: Stage, y: number): void {
    const t = g.tyre;
    if (Number.isNaN(t.x) || Math.hypot(t.x - g.x, t.z - g.z) > TOW_M * 3) {
      t.x = g.x + Math.sin(g.yaw) * TOW_M;
      t.z = g.z + Math.cos(g.yaw) * TOW_M;
    }
    const dx = t.x - g.x;
    const dz = t.z - g.z;
    const long = Math.hypot(dx, dz);
    if (long > TOW_M) {
      t.x = g.x + (dx / long) * TOW_M;
      t.z = g.z + (dz / long) * TOW_M;
    }
    const ground = this.floor(t.x, t.z);
    put(this.hold(g, "tyre"), _m.makeRotationY(Math.atan2(dx, dz)).setPosition(t.x, ground, t.z));
    _way.set(t.x - (dx / long) * 0.33, ground + 0.09, t.z - (dz / long) * 0.33);
    _hand.set(g.x + (dx / long) * 0.16, y + 1, g.z + (dz / long) * 0.16);
    this.rope(this.hold(g, "line"), _hand, _way);
  }

  private rope(m: HeldMesh, from: THREE.Vector3, to: THREE.Vector3): void {
    _way.subVectors(to, from);
    const long = _way.length();
    put(m, _m.compose(from, _q.setFromUnitVectors(FORWARD, _way.divideScalar(long)), _s.set(1, 1, long)));
  }

  update(f: FrameInfo): void {
    const s = f.state;
    const listening = onFoot(s);
    for (const g of this.stages) {
      if (!g.on) continue;
      g.cue.since += f.dt;
      const y = this.ctx.world.heightAt(g.x, g.z) + 1.4;
      if (g.player) {
        g.player.step(g.seconds, this.together, g.x, y, g.z, true);
        g.cue.beat = g.player.beat;
      }
      if (g.sound?.tick(f.dt)) audio.playOutdoors(g.scene.sound!.name, g.x, y, g.z, g.scene.sound);
      if (!listening) continue;
      const d = Math.hypot(s.player.x - g.x, s.player.z - g.z);
      if (d < HEARD_M) this.speak(g, f.dt);
      else if (d > HEARD_M * 2) g.lineIn = FIRST_LINE_S;
    }
  }

  private speak(g: Stage, dt: number): void {
    if (g.next < g.said.length) {
      g.nextIn -= dt;
      if (g.nextIn <= 0) {
        this.say(g, g.said[g.next++]);
        g.nextIn = ANSWER_GAP_S;
        g.lineIn = LINE_EVERY_S;
      }
      return;
    }
    g.lineIn -= dt;
    if (g.lineIn > 0) return;
    if (g.id === "portaat") {
      g.lineIn = COUNT_EVERY_S;
      const step = Math.floor(g.step.gone / STEP_M);
      if (step < g.counted) g.counted = 0;
      this.say(g, [0, `"${step - g.counted + 1}..."`]);
    } else {
      g.lineIn = LINE_EVERY_S;
      this.say(g, g.scene.lines[g.line++ % g.scene.lines.length]);
    }
  }

  private say(g: Stage, [who, text]: Said): void {
    const p = g.scene.people[who];
    const x = g.worldX(...p.at);
    const z = g.worldZ(...p.at);
    this.ctx.npcs.bubbles.say(text, this.at.set(x, this.ctx.world.heightAt(x, z) + 1.9, z), { who: p.who, range: HEARD_M * 1.5 });
  }

  private answering(g: Stage): boolean {
    return g.next < g.said.length || g.cue.since < ASK_AGAIN_S || (g.id === "sieppuratie" && g.cue.since < JAY_BACK_S + 1);
  }

  nearest(s: SimState): Stage | null {
    if (!onFoot(s)) return null;
    let best: Stage | null = null;
    let bd = REACH_M;
    for (const g of this.stages) {
      if (!g.on || this.answering(g)) continue;
      const d = Math.hypot(g.x - s.player.x, g.z - s.player.z);
      if (d < bd) {
        bd = d;
        best = g;
      }
    }
    return best;
  }

  /** They have work to do: beside them, E neither talks to them nor robs them. */
  busy(s: SimState): boolean {
    const { x, z } = s.player;
    return onFoot(s) && this.stages.some((g) => g.on && Math.hypot(g.x - x, g.z - z) < REACH_M);
  }

  /** Just asked: a second tap must not set off whatever else E has here. */
  resting(s: SimState): boolean {
    return this.busy(s) && !s.player.pee && !this.nearest(s);
  }

  ask(s: SimState): boolean {
    const g = this.nearest(s);
    if (!g) return false;
    const { answers } = g.scene;
    g.said = answers[g.cue.asked % answers.length];
    g.cue.asked++;
    g.cue.since = 0;
    g.next = 0;
    g.nextIn = 0;
    if (g.id === "portaat") g.counted = Math.floor(g.step.gone / STEP_M);
    if (!g.met) {
      g.met = true;
      s.stats.fun = Math.min(100, s.stats.fun + FUN);
    }
    if (g.player) this.join(g, s);
    return true;
  }

  /** Once all three have been asked, they play the same tune at the same time, each in their own street. */
  private join(g: Stage, s: SimState): void {
    if (this.together || !this.stages.every((o) => !o.player || o.cue.asked)) return;
    this.together = true;
    s.stats.fun = Math.min(100, s.stats.fun + BAND_FUN);
    g.said = [...g.said, REUNION];
  }

  dispose(): void {
    const i = this.ctx.npcs.extras.indexOf(this.draw);
    if (i >= 0) this.ctx.npcs.extras.splice(i, 1);
    setThinSolids("streetlife", []);
    for (const g of this.stages)
      for (const m of [g.props, ...g.held.values()]) {
        m?.geometry.dispose();
        m?.removeFromParent();
      }
    for (const b of [this.jay.batch, this.dog.batch]) {
      b.group.removeFromParent();
      b.dispose();
    }
  }
}
const AT = [0, 0, 0, 0];

export default defineFeature("streetlife", {
  after: ["season"],
  mount(ctx) {
    const life = new StreetLife(ctx);
    ctx.onFrame("afterNpcs", (f) => {
      if (f.playing && !f.paused) life.update(f);
    });
    ctx.onDispose(
      registerAction({
        id: "streetlife.ask",
        key: "E",
        priority: PRIORITY.event - 14,
        label: (s) => life.nearest(s)?.scene.ask ?? null,
        run: (s) => life.ask(s),
        at: (s) => life.nearest(s),
        mutesPeople: (s) => life.busy(s),
      }),
    );
    ctx.onDispose(
      registerAction({
        id: "streetlife.rest",
        key: "E",
        priority: PRIORITY.event - 14,
        blocks: true,
        label: (s) => (life.resting(s) ? "" : null),
        run: () => false,
      }),
    );
    ctx.onDispose(() => life.dispose());
    ctx.debug("streetlife", life);
    return life;
  },
});
