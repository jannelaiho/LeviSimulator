/**
 * (tours) Husky safari: the dog sled. Pure simulation, no three.js.
 *
 * The team knows the trail: the dogs follow the loop by themselves, as real sled dogs do. The musher's job is the
 * sled behind them:
 *   - the brake (stand on it): the dogs start flat out and will happily drag you into the first bend sideways; going
 *     downhill the sled catches up with the wheel dogs unless you brake
 *   - leaning (A / D): a sled swings wide in a bend and rides up on one runner; lean into the bend to hold the line,
 *     or you slide off the trail into the trees or tip over
 *   - helping uphill: kick with one foot (W) or jump off and run behind holding the handlebar (Shift). A team that
 *     pulls a passenger up every hill is out of breath for the finish
 * Mistakes throw you off; the team carries on down the trail without you and stops some way ahead (the lap clock
 * does not). Run after them and step back on.
 *
 * State: distance along the loop s, speed v, lateral offset u (+ = right of the trail), the team's stamina and
 * enthusiasm. The sled's world pose (x, z, yaw) is derived every step.
 */
import { curvatureAt, pathAt, type PathPt, type TPath } from "./path";

export interface HuskyInput {
  /** -1 (lean left) .. 1 (lean right) */
  steer: number;
  brake: boolean;
  /** kicking (W held) */
  kick: boolean;
  /** running behind the sled (Shift held) */
  run: boolean;
  /** "Hike!": release the snow hook (edge) */
  go: boolean;
}

export type HuskyFall = "tip" | "tree" | "run" | "tangle";
export type HuskyEvent = "start" | "fall" | "tangle" | "tired" | "rested" | "finish" | "teamStop" | "wobble" | "kick";

export interface HuskyRun {
  /** ready: on the runners, hook in · run · off: you fell, the team is loose / waiting · finish: over the line, slowing down */
  phase: "ready" | "run" | "off" | "finish";
  s: number;
  v: number;
  u: number;
  uv: number;
  /** smoothed lean -1..1 and brake 0..1 (also the render pose) */
  lean: number;
  brake: number;
  /** sled roll (rad, + = right runner down) */
  roll: number;
  /** lap clock (s), running from "Hike!" until you cross the line on the sled */
  t: number;
  /** team stamina 0..100 and enthusiasm 0..1 */
  stam: number;
  hype: number;
  tired: boolean;
  /** how hard the dogs are pulling right now 0..1 (tug lines taut / slack) */
  pull: number;
  /** running behind the sled this step / kick stroke phase 0..1 (-1 = not kicking) */
  running: boolean;
  kickPh: number;
  /** seconds over the tipping limit */
  over: number;
  /** seconds running faster than legs go */
  runOver: number;
  /** dogs sorting out a tangle (s left) */
  stall: number;
  /** while off: seconds since the fall, where the loose team will stop */
  offT: number;
  stopS: number;
  falls: number;
  why: HuskyFall | null;
  /** final lap time once over the line */
  time: number;
  /** sled pose in the world */
  x: number;
  z: number;
  yaw: number;
  /** gradient under the sled (rise per metre, + = uphill) */
  grade: number;
  /** events of this step, drained by the glue */
  ev: HuskyEvent[];
}

/** trail half width the sled may use; beyond TREE the trees start */
export const HUSKY_HW = 1.9;
const TREE = HUSKY_HW + 0.85;
/** the timed lap ends this far before the loop closes (the team slows down and stops back at the start) */
export const FINISH_BEFORE = 26;
/** legs give up above this (m/s) */
const RUN_MAX = 5.2;
/** the sled runs into the wheel dogs above this */
const OVERRUN = 9.8;

const P: PathPt = { x: 0, z: 0, tx: 1, tz: 0 };
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

export function newHuskyRun(path: TPath): HuskyRun {
  const r: HuskyRun = {
    phase: "ready",
    s: 0,
    v: 0,
    u: 0,
    uv: 0,
    lean: 0,
    brake: 1,
    roll: 0,
    t: 0,
    stam: 100,
    hype: 1,
    tired: false,
    pull: 0,
    running: false,
    kickPh: -1,
    over: 0,
    runOver: 0,
    stall: 0,
    offT: 0,
    stopS: 0,
    falls: 0,
    why: null,
    time: 0,
    x: 0,
    z: 0,
    yaw: 0,
    grade: 0,
    ev: [],
  };
  place(r, path);
  return r;
}

function place(r: HuskyRun, path: TPath): void {
  pathAt(path, r.s, P);
  r.x = P.x - P.tz * r.u;
  r.z = P.z + P.tx * r.u;
  // the sled points a little along its sideways drift
  const k = r.v > 0.5 ? clamp(r.uv / Math.max(2, r.v), -0.35, 0.35) : 0;
  const tx = P.tx - P.tz * k,
    tz = P.tz + P.tx * k;
  r.yaw = Math.atan2(-tx, -tz);
}

/** One step. heightAt = terrain height. rnd = a 0..1 number for this step (deterministic source in the caller). */
export function stepHusky(r: HuskyRun, inp: HuskyInput, path: TPath, heightAt: (x: number, z: number) => number, dt: number, rnd = 0.5): void {
  r.ev.length = 0;
  const onSled = r.phase === "run" || r.phase === "ready" || r.phase === "finish";
  if (r.phase === "ready") {
    r.v = 0;
    r.hype = 1;
    r.brake = 1;
    r.lean += (clamp(inp.steer, -1, 1) - r.lean) * (1 - Math.exp(-6 * dt));
    r.roll += (-r.lean * 0.06 - r.roll) * (1 - Math.exp(-6 * dt));
    place(r, path);
    if (inp.go) {
      r.phase = "run";
      r.ev.push("start");
    }
    return;
  }

  // ---- ground under the sled
  pathAt(path, r.s + 3, P);
  const hA = heightAt(P.x, P.z);
  pathAt(path, r.s - 1.5, P);
  const hB = heightAt(P.x, P.z);
  r.grade = clamp((hA - hB) / 4.5, -0.3, 0.3);

  // ---- the musher
  const lean = onSled ? clamp(inp.steer, -1, 1) : 0;
  r.lean += (lean - r.lean) * (1 - Math.exp(-7 * dt));
  // over the line the musher brakes the team down to a stop at the start
  const finLeft = path.len - 0.1 - r.s;
  const wantBrake = r.phase === "run" ? (inp.brake ? 1 : 0) : r.phase === "finish" ? (r.v > Math.sqrt(2 * 1.2 * Math.max(0, finLeft)) + 0.6 ? 0.7 : 0) : 0;
  r.brake += (wantBrake - r.brake) * (1 - Math.exp(-9 * dt));
  let help = 0;
  r.running = false;
  if (r.phase === "run" && !inp.brake) {
    if (inp.run && r.v < RUN_MAX + 1.2) {
      r.running = true;
      if (r.v < RUN_MAX - 0.4) help = 1.25;
    } else if (inp.kick) {
      // a kick stroke every 0.72 s; the push comes in the first third. Useless at speed (your foot can't keep up).
      if (r.kickPh < 0) (r.kickPh = 0), r.ev.push("kick");
      const eff = clamp(1 - (r.v - 2.5) / 5, 0, 1);
      if (r.kickPh < 0.34) help = 2.1 * eff;
      r.kickPh += dt / 0.72;
      if (r.kickPh >= 1) r.kickPh = inp.kick ? 0 : -1;
      if (r.kickPh === 0) r.ev.push("kick");
    }
  }
  if (!inp.kick || r.running || r.phase !== "run") r.kickPh = r.kickPh >= 0 && r.kickPh < 0.95 && r.phase === "run" && !r.running ? r.kickPh + dt / 0.72 : -1;
  if (r.kickPh >= 1) r.kickPh = -1;

  // ---- the team
  const fresh = r.stam / 100;
  // what the dogs want to run at: fresh and wild at the start, slower as they tire, slower up a hill
  let want = (r.tired ? 2.3 : 4.5 + 2.1 * fresh + 2.6 * r.hype) - Math.max(0, r.grade) * 13;
  if (want < 1.6) want = 1.6;
  const finishS = path.len - FINISH_BEFORE;
  if (r.stall > 0) {
    r.stall -= dt;
    want = 0;
  }
  if (r.phase === "off") {
    want = Math.min(want, 6.2);
    const left = r.stopS - r.s;
    want = left <= 0 ? 0 : Math.min(want, Math.sqrt(2 * 1.6 * left) + 0.3);
  } else if (r.phase === "finish") {
    const left = path.len - 0.1 - r.s;
    want = left <= 0 ? 0 : Math.min(want, 5, Math.sqrt(2 * 1.2 * left) + 0.2);
  }
  // a tired team still pulls (it just will not hurry): the sled never gets stuck on a hill
  const pullMax = 2.7 * (0.6 + 0.4 * fresh);
  const pull = clamp((want - r.v) * 1.5, 0, pullMax);
  r.pull += (pull / 2.7 - r.pull) * (1 - Math.exp(-8 * dt));

  // ---- along the trail
  const off = Math.abs(r.u) > HUSKY_HW;
  const drag = 0.3 + 0.036 * r.v + (off ? 1.9 : 0);
  const hook = r.phase === "off" ? 0.5 : 0; // the snow hook bounces along behind a loose team
  const brakeA = r.brake * (2.7 + 0.28 * r.v);
  const a = pull - 9.81 * r.grade * 0.9 + help;
  const resist = drag + brakeA + hook;
  r.v += a * dt;
  r.v = r.v > 0 ? Math.max(0, r.v - resist * dt) : 0; // the dogs hold the sled on a hill: no rolling back
  if (r.phase !== "off" && r.v > OVERRUN && r.stall <= 0) {
    // the sled ran into the wheel dogs: a tangle, everybody stops and looks at you
    r.v *= 0.25;
    r.stall = 2.6;
    r.hype = Math.min(r.hype, 0.3);
    r.ev.push("tangle");
  }
  r.s += r.v * dt;
  if (r.phase === "off" && r.s > path.len - 0.1) (r.s = path.len - 0.1), (r.v = 0);

  // ---- stamina and enthusiasm
  const effort = pull * Math.max(r.v, 1.5);
  if (r.v < 0.4 && pull < 0.3) r.stam += 3.2 * dt;
  else r.stam -= (0.1 + 0.15 * effort + (r.brake > 0.5 && pull > 0.6 ? 0.7 : 0)) * dt;
  if (r.tired) r.stam += 1.6 * dt;
  r.stam = clamp(r.stam, 0, 100);
  if (!r.tired && r.stam <= 0.01) (r.tired = true), r.ev.push("tired");
  else if (r.tired && r.stam > 26) (r.tired = false), r.ev.push("rested");
  r.hype = Math.max(0.08, r.hype - (r.hype / 24) * dt);

  // ---- across the trail
  const k = curvatureAt(path, r.s + 1, 4);
  const cf = -k * r.v * r.v; // centrifugal: outwards (turning right throws the sled left)
  const into = clamp(r.lean * Math.sign(k || 1), -1, 1); // + = leaning into the bend
  const grip = 1.2 + 2.6 * Math.max(0, into) + 0.9 * r.brake;
  const slide = Math.sign(cf) * Math.max(0, Math.abs(cf) - grip);
  const au = slide * 0.8 + r.lean * 1.7 * clamp(r.v / 3, 0, 1) - (0.6 + 0.08 * r.v) * r.u - 1.5 * r.uv;
  r.uv += au * dt;
  r.u += r.uv * dt;

  // tipping: too much sideways force for too long (leaning into the bend raises the limit, leaning out lowers it)
  const limit = 2.6 + 3.0 * Math.max(0, into) - 1.2 * Math.max(0, -into);
  const excess = Math.abs(cf) - limit;
  const wasOver = r.over;
  if (onSled && excess > 0) r.over += dt * Math.min(2.5, 0.6 + excess);
  else r.over = Math.max(0, r.over - 2.5 * dt);
  if (wasOver < 0.2 && r.over >= 0.2) r.ev.push("wobble");
  const tipSide = Math.sign(cf) || 1; // rides up on the inside runner, falls outwards
  const rollT = clamp(cf * 0.035 * (onSled ? 1 : 0.5), -0.3, 0.3) * -1 + r.lean * -0.07 + tipSide * -Math.min(0.55, r.over * 0.7);
  r.roll += (rollT - r.roll) * (1 - Math.exp(-8 * dt));

  let fall: HuskyFall | null = null;
  if (r.phase === "run") {
    if (r.over > 0.62) fall = "tip";
    if (Math.abs(r.u) > TREE) {
      if (r.v > 3.2) fall = "tree";
      else {
        r.u = Math.sign(r.u) * TREE;
        r.uv = 0;
        r.v *= 0.9;
      }
    }
    if (r.running && r.v > RUN_MAX) {
      r.runOver += dt;
      if (r.runOver > 0.55) fall = "run";
    } else r.runOver = Math.max(0, r.runOver - dt);
    if (!fall) r.t += dt;
  } else if (Math.abs(r.u) > TREE) {
    r.u = Math.sign(r.u) * TREE;
    r.uv = 0;
  }

  if (fall) {
    r.phase = "off";
    r.why = fall;
    r.falls++;
    r.offT = 0;
    r.over = 0;
    r.runOver = 0;
    r.running = false;
    r.kickPh = -1;
    // wedged against a tree the sled stops almost at once; otherwise the team is gone for a while
    const far = fall === "tree" ? 7 + 6 * rnd : 34 + 30 * rnd;
    r.stopS = Math.min(path.len - 0.1, r.s + far);
    if (fall === "tree") (r.v *= 0.35), (r.uv = 0);
    r.ev.push("fall");
  } else if (r.phase === "off") {
    r.offT += dt;
    r.t += dt; // the clock doesn't care that you're lying in the snow
    if (r.v < 0.05 && r.s >= r.stopS - 0.5 && r.offT > 0.5 && r.stopS > -1) {
      r.stopS = -2;
      r.ev.push("teamStop");
    }
  }

  if (r.phase === "run" && r.s >= finishS) {
    r.phase = "finish";
    r.time = Math.round(r.t * 10) / 10;
    r.ev.push("finish");
  }
  if (r.phase === "finish" && r.s > path.len - 0.1) (r.s = path.len - 0.1), (r.v = 0);
  void a;
  place(r, path);
}

/** Step back onto the runners of the stopped team (the glue checks the distance). */
export function remount(r: HuskyRun): void {
  if (r.phase !== "off") return;
  r.phase = "run";
  r.why = null;
  r.hype = Math.max(r.hype, 0.55);
  r.u = clamp(r.u, -HUSKY_HW + 0.3, HUSKY_HW - 0.3);
  r.uv = 0;
  r.over = 0;
}

/** True when the loose team has stopped and waits. */
export function teamWaiting(r: HuskyRun): boolean {
  return r.phase === "off" && r.v < 0.1 && r.stopS < -1;
}
