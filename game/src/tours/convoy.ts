/**
 * (tours) Guided snowmobile safari: the convoy. Pure simulation, no three.js.
 *
 * Order of march: the guide, then you, then two other tourists. The guide follows the marked loop at a tourist
 * pace (slower in the bends), waits when you fall behind, and has opinions when you pass him or leave the trail.
 * You drive a real snowmobile (the game's own vehicle physics); this module only watches where you are relative
 * to the trail and the guide, and keeps the score: the share of the ride spent in your slot behind the guide,
 * minus tellings-off. Leave the trail for good and the guide uses the kill switch.
 *
 * The glue feeds the player's snowmobile position each step and reads the NPC sleds' poses for drawing.
 */
import { curvatureAt, pathAt, pathNear, type PathHit, type PathPt, type TPath } from "./path";

export type ConvoyEvent = "go" | "overtake" | "off" | "slow" | "close" | "break" | "resume" | "finish" | "kill" | "bump" | "back";

export interface ConvoySled {
  /** distance along the loop (not wrapped) */
  s: number;
  v: number;
  x: number;
  z: number;
  yaw: number;
  /** steering hint -1..1 for the rider's pose */
  steer: number;
}

export interface ConvoyRun {
  /** brief: engines idling at the start · out · break: parked at the lean-to · back · done · killed */
  phase: "brief" | "out" | "break" | "back" | "done" | "killed";
  t: number;
  guide: ConvoySled;
  /** the two tourists behind you */
  tail: ConvoySled[];
  /** your progress along the loop (not wrapped), distance from the centre line, signed offset */
  ps: number;
  pd: number;
  pu: number;
  /** guide.s - ps */
  gap: number;
  /** score keeping: samples in the slot / all samples, tellings-off */
  good: number;
  total: number;
  sampleT: number;
  penalty: number;
  overtakes: number;
  offs: number;
  /** seconds off the trail / ahead of the guide / off your snowmobile (outside the break) */
  offT: number;
  aheadT: number;
  footT: number;
  /** cooldowns for the guide's remarks */
  nagT: number;
  /** the break: seconds parked, sausage eaten */
  breakT: number;
  ate: boolean;
  /** seconds the guide still waits before pulling away (everyone climbing back on) */
  holdT: number;
  /** final score 0..100 (set at "finish") */
  score: number;
  ev: ConvoyEvent[];
}

/** your slot behind the guide (m) and how far off the centre line still counts as "in line" */
export const SLOT_MIN = 7;
export const SLOT_MAX = 34;
export const LINE_HW = 6;
/** off the trail: warning distance, and how long / how far until the kill switch */
const OFF_WARN = 16;
const OFF_KILL_D = 45;
const OFF_KILL_T = 7;
const OFF_KILL_FAR = 130;
/** guide's cruise speed (m/s) and lateral acceleration budget in bends */
const CRUISE = 9.5;
const A_LAT = 3.2;
/** you start this far behind the guide; the tourists behind you */
export const START_GAP = 9;
export const TAIL_GAP = 9;

const P: PathPt = { x: 0, z: 0, tx: 1, tz: 0 };
const H: PathHit = { s: 0, d: 0, u: 0 };
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

function place(c: ConvoySled, path: TPath, side = 0): void {
  pathAt(path, c.s, P);
  c.x = P.x - P.tz * side;
  c.z = P.z + P.tx * side;
  c.yaw = Math.atan2(-P.tx, -P.tz);
  c.steer = clamp(curvatureAt(path, c.s + 2, 5) * 9, -1, 1) * (c.v > 0.5 ? 1 : 0);
}

/** startS: where the guide's sled waits (distance along the loop). The player's slot is START_GAP behind it. */
export function newConvoy(path: TPath, startS: number): ConvoyRun {
  const mk = (s: number): ConvoySled => ({ s, v: 0, x: 0, z: 0, yaw: 0, steer: 0 });
  const r: ConvoyRun = {
    phase: "brief",
    t: 0,
    guide: mk(startS),
    tail: [mk(startS - START_GAP - TAIL_GAP), mk(startS - START_GAP - 2 * TAIL_GAP)],
    ps: startS - START_GAP,
    pd: 0,
    pu: 0,
    gap: START_GAP,
    good: 0,
    total: 0,
    sampleT: 0,
    penalty: 0,
    overtakes: 0,
    offs: 0,
    offT: 0,
    aheadT: 0,
    footT: 0,
    nagT: 3,
    breakT: 0,
    ate: false,
    holdT: 0,
    score: 0,
    ev: [],
  };
  place(r.guide, path);
  for (const t of r.tail) place(t, path);
  return r;
}

/** Where the player's snowmobile starts: [x, z, yaw]. */
export function playerSlot(path: TPath, startS: number): [number, number, number] {
  pathAt(path, startS - START_GAP, P);
  return [P.x, P.z, Math.atan2(-P.tx, -P.tz)];
}

function follow(c: ConvoySled, target: number, vmax: number, path: TPath, dt: number): void {
  const left = target - c.s;
  const k = Math.abs(curvatureAt(path, c.s + 6, 6));
  const bend = k > 1e-4 ? Math.sqrt(A_LAT / k) : 99;
  const want = left <= 0 ? 0 : Math.min(vmax, bend, Math.sqrt(2 * 2.2 * left));
  c.v += clamp(want - c.v, -4.5 * dt, 2.6 * dt);
  if (c.v < 0) c.v = 0;
  c.s += c.v * dt;
  place(c, path);
}

export interface ConvoyInput {
  /** the player's snowmobile (or the player on foot) */
  x: number;
  z: number;
  speed: number;
  /** sitting on the tour snowmobile */
  mounted: boolean;
}

/**
 * One step. stopS = where the guide parks for the break, endS = where the loop ends (>= stopS; the guide's sled
 * started at endS - path.len).
 */
export function stepConvoy(r: ConvoyRun, inp: ConvoyInput, path: TPath, stopS: number, endS: number, dt: number): void {
  r.ev.length = 0;
  if (r.phase === "done" || r.phase === "killed") return;
  r.t += dt;
  r.nagT -= dt;

  // ---- where you are along the trail (search near the last known place only: the loop passes close to itself)
  pathNear(path, inp.x, inp.z, H, ((r.ps % path.len) + path.len) % path.len, 70);
  const base = Math.floor(r.ps / path.len) * path.len;
  let ps = base + H.s;
  if (ps - r.ps > path.len / 2) ps -= path.len;
  else if (r.ps - ps > path.len / 2) ps += path.len;
  r.ps = ps;
  r.pd = H.d;
  r.pu = H.u;
  const g = r.guide;
  r.gap = g.s - r.ps;

  const riding = r.phase === "out" || r.phase === "back";
  if (r.phase === "brief") {
    // the guide leaves when you move off, or after a few seconds of standing about
    if (r.t > 5 || (inp.mounted && inp.speed > 1.5)) {
      r.phase = "out";
      r.ev.push("go");
    }
  } else if (riding) {
    const target = r.phase === "out" ? stopS : endS;
    // wait for a straggler: slow down past 45 m, stop past 70 m
    const lag = r.gap;
    if (r.holdT > 0) r.holdT -= dt;
    const pace = r.holdT > 0 || r.pd > OFF_WARN + 10 || lag > 70 ? 0 : lag > 45 ? 3.5 : lag < 10 ? CRUISE + 1.5 : CRUISE;
    follow(g, target, pace, path, dt);
    // the tourists stay behind you while you are on the trail in front of them, else they close up on the guide
    const you = r.pd < LINE_HW + 4 && r.ps < g.s ? r.ps : g.s;
    follow(r.tail[0], Math.min(g.s - START_GAP - TAIL_GAP, you - TAIL_GAP), CRUISE + 2, path, dt);
    follow(r.tail[1], r.tail[0].s - TAIL_GAP, CRUISE + 2, path, dt);

    // ---- score: a sample twice a second while the convoy is under way
    if (r.holdT <= 0 && g.s > 8) r.sampleT += dt;
    if (r.sampleT >= 0.5) {
      r.sampleT -= 0.5;
      r.total++;
      if (inp.mounted && r.gap >= SLOT_MIN && r.gap <= SLOT_MAX && r.pd <= LINE_HW) r.good++;
    }

    // ---- tellings-off
    if (inp.mounted && r.gap < -2 && r.pd < 25) {
      r.aheadT += dt;
      if (r.aheadT > 0.6 && r.nagT <= 0) {
        r.overtakes++;
        r.penalty += 8;
        r.nagT = 7;
        r.ev.push("overtake");
      }
    } else r.aheadT = 0;
    if (r.pd > OFF_WARN) {
      r.offT += dt;
      if (r.nagT <= 0 && r.offT > 1.2) {
        r.offs++;
        r.penalty += 5;
        r.nagT = 7;
        r.ev.push("off");
      }
    } else r.offT = Math.max(0, r.offT - 2 * dt);
    if (inp.mounted && r.gap > 48 && r.pd <= OFF_WARN && r.nagT <= 0) {
      r.nagT = 10;
      r.ev.push("slow");
    }
    if (inp.mounted && r.gap >= 0 && r.gap < 4.5 && inp.speed > 4 && r.nagT <= 0) {
      r.nagT = 8;
      r.penalty += 3;
      r.ev.push(r.gap < 2.6 ? "bump" : "close");
    }
    if (!inp.mounted) r.footT += dt;
    else r.footT = 0;
    if ((r.pd > OFF_KILL_D && r.offT > OFF_KILL_T) || r.pd > OFF_KILL_FAR || r.footT > 40) {
      r.phase = "killed";
      r.ev.push("kill");
      return;
    }

    if (g.s >= target - 0.6 && g.v < 0.3) {
      const near = Math.abs(target - r.ps) < 40 && r.pd < 30;
      if (r.phase === "out") {
        if (near && inp.speed < 2.5) {
          r.phase = "break";
          r.breakT = 0;
          r.ev.push("break");
        }
      } else if (near && inp.speed < 3) {
        r.phase = "done";
        const share = r.total > 0 ? r.good / r.total : 0;
        r.score = Math.round(clamp(100 * share - r.penalty, 0, 100));
        r.ev.push("finish");
      }
    }
  } else if (r.phase === "break") {
    r.breakT += dt;
    for (const c of [g, ...r.tail]) c.v = 0;
    // wandered off during the break
    if (r.pd > OFF_KILL_FAR) {
      r.phase = "killed";
      r.ev.push("kill");
    }
  }
}

/** The break is over (the glue calls this once you've eaten, or sat it out, and are back on the sled). */
export function resumeConvoy(r: ConvoyRun): void {
  if (r.phase !== "break") return;
  r.phase = "back";
  r.nagT = 8;
  r.holdT = 5;
  r.ev.push("resume");
}
