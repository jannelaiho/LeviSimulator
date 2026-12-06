/**
 * (liftexit) Leaving a lift mid-ride. Plain TS, deterministic (rand(s) only), no three.js.
 *
 *  - T-bar / platter / drag lift / carpet: let go of the bar, you're on the slope beside the track (on skis if
 *    you have them), with a balance wobble. Drunk: sometimes you just sit down.
 *  - Chairlift: jump off. You drop from the seat's real height with gravity; under ~3 m you land on your skis
 *    (or feet; deep off-piste powder cushions up to ~4.5 m), higher you go down in a heap (sim/fall.ts takes over on impact); from
 *    8.5 m+ it is a long faceplant and a lost pole. Never fatal.
 *  - Gondola: the doors don't open mid-air (funny refusals, an emergency handle that stops nothing); you can step
 *    out while the cabin is still in a station (first / last stretch) or skimming the ground.
 *
 * While airborne PlayerState.liftDrop is set and stepLiftDrop() replaces the mode step (sim/index.ts). Mode is
 * "ski" / "walk" (grounded = false) for small hops and "crashed" (fall = null, grounded = false) for real falls,
 * so the local ragdoll and remote players show the flail in the air (avatar.ts / net/remotes.ts read the height).
 */
import { crash, isSurfaceLift, liftSpeed } from "./physics";
import { clamp, pick, rand, toast } from "./state";
import { bankAt, bankSupport } from "./snowBank";
import type { SimState, SimWorld, Vec3 } from "./types";

const G = 9.81;
/** drops below this (m) land on your skis / feet */
export const LIFT_HOP_H = 3;
/** deep off-piste powder cushions this much more (m) */
export const LIFT_POWDER_H = 1.5;
/** drops from here up (m) are the long faceplant (chair seats here hang ~3-10 m up) */
export const LIFT_HUGE_H = 8.5;
/** gondola: you may step out this close (m along the line) to either station */
const GONDOLA_STATION = 14;

export interface LiftDrop {
  /** drop height at the jump (m above the terrain) */
  h: number;
  /** 0 hop (lands on skis / feet), 1 fall, 2 huge fall (faceplant, lost pole) */
  kind: 0 | 1 | 2;
  /** seconds since the jump */
  t: number;
  /** landed (the rest is the normal landing / fall); render hint: glue spawns the puff once */
  landed: boolean;
  /** seconds since landing */
  lt: number;
  /** vertical speed at impact (m/s, positive down) */
  impact: number;
  /** landed off-piste in deep powder */
  deep: boolean;
  /** huge-fall fall-state tweak applied */
  adj?: boolean;
  /** lift id / type we left (render hint: the empty chair carries on) */
  liftId: string;
  liftType: string;
  /** where along the line we left (m), for the empty chair */
  liftS: number;
}

const POS: Vec3 = { x: 0, y: 0, z: 0 };

/** gondola door attempts per state (not saved: the joke restarts after a reload) */
const DOOR = new WeakMap<SimState, { liftId: string; n: number }>();

const GONDOLA_NO = [
  "The doors are locked. This is a gondola, not a choose-your-own-adventure.",
  "You rattle the door. The Finnish family across the cabin stops talking. They weren't talking anyway.",
  'You pull the red emergency handle. A speaker crackles: "Ei." The cabin keeps going.',
  "You press your face to the glass and wave at the skiers below. That's the only exit you're getting.",
  "Still locked. Hold Space to fast-forward: the closest thing this cabin has to an escape hatch.",
  'You pull the emergency handle again. The speaker: "Still ei." Somebody\'s baby claps.',
];
const TBAR_GO = [
  "You let go of the T-bar. It swings off up the hill without you, relieved.",
  "Let go! The bar boings away. You wobble like a newborn reindeer.",
  "You bail off the drag lift. The liftie at the top will never know. (They know.)",
];
const TBAR_SIT = ["You let go and immediately sit down. Very controlled. Very deliberate.", "Letting go: easy. Staying upright: apparently optional."];
const CHAIR_JUMP = [
  "You lift the safety bar and push off. Gravity takes it from here.",
  "Bold exit. The chair carries on without you, unbothered.",
  'You shout "YOLO" in Finnish ("JOLO") and jump.',
];
const CHAIR_HOP_LAND = ["You hop off the chair and stick the landing. Mostly.", "Off the chair, onto the snow, still upright. Nobody saw. Probably."];
const CHAIR_FALL_LAND = [
  "THUD. The snow is less soft than it looked from up there.",
  "You land like a sack of potatoes in a Gore-Tex jacket.",
  "Chairlift dismount: 2/10. The Finnish judge gives it a 0.",
  "You hit the snow, bounce once, and lie there reconsidering your choices.",
];
const HUGE_LAND = [
  "FACEPLANT. A perfect snow angel, except face down and involuntary.",
  "You fold into the snow like a deck chair. Everything still works. Probably.",
];
const LOST_POLE = [
  "One ski pole stays behind, stuck upright in the snow somewhere up the line. Forever.",
  "You've lost a pole. It's up there somewhere, marking the spot of your greatest mistake.",
];
const PATROL = [
  'Ski patrol, over the radio: "We saw that. Please use the top station like a normal person."',
  "A ski patrol snowmobile slows down, looks at you for a long moment, and drives off shaking its head.",
  'Ski patrol: "Lift pass stays. Dignity, not so much."',
];
const DEEP = ["You vanish into waist-deep powder. Only your hat shows.", "Off-piste powder catches you like a giant cold marshmallow."];

/** What leaving this lift right now would do (label for the E prompt), or null when not on a lift. */
export function liftExitLabel(s: SimState, w: SimWorld): string | null {
  const p = s.player;
  if (p.mode !== "lift" || !p.liftId) return null;
  const path = w.liftPath(p.liftId);
  if (!path) return null;
  if (isSurfaceLift(path.type)) return path.type === "magic_carpet" ? "Step off" : "Let go";
  if (path.type === "gondola") return gondolaOpen(s, w) ? "Step out" : "Open the door";
  return "Jump off";
}

function gondolaOpen(s: SimState, w: SimWorld): boolean {
  const p = s.player;
  const path = p.liftId ? w.liftPath(p.liftId) : null;
  if (!path) return false;
  const h = p.y - w.heightAt(p.x, p.z);
  return p.liftS < GONDOLA_STATION || path.total - p.liftS < GONDOLA_STATION || h < 2.2;
}

/** Direction of the lift line at p.liftS and the outward side (away from the lift's centreline / return line). */
function lineFrame(s: SimState, w: SimWorld): { ux: number; uz: number; sx: number; sz: number; segY: number } | null {
  const p = s.player;
  const path = p.liftId ? w.liftPath(p.liftId) : null;
  if (!path || path.points.length < 2) return null;
  const pts = path.points;
  let i = 0;
  while (i < pts.length - 2 && path.cum[i + 1] < p.liftS) i++;
  const a = pts[i],
    b = pts[i + 1];
  const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
  const ux = (b.x - a.x) / l,
    uz = (b.z - a.z) / l;
  // outward = the side of the riding line away from the centreline (towers, the down line)
  let sx = -uz,
    sz = ux;
  const data = w.features.lifts.find((d) => d.id === p.liftId);
  if (data && data.points.length >= 2) {
    let best = Infinity,
      cx = p.x,
      cz = p.z;
    for (let k = 0; k < data.points.length - 1; k++) {
      const [x0, z0] = data.points[k],
        [x1, z1] = data.points[k + 1];
      const dx = x1 - x0,
        dz = z1 - z0;
      const L2 = dx * dx + dz * dz || 1;
      const f = clamp(((p.x - x0) * dx + (p.z - z0) * dz) / L2, 0, 1);
      const qx = x0 + dx * f,
        qz = z0 + dz * f;
      const d2 = (p.x - qx) ** 2 + (p.z - qz) ** 2;
      if (d2 < best) {
        best = d2;
        cx = qx;
        cz = qz;
      }
    }
    if ((p.x - cx) * sx + (p.z - cz) * sz < 0) {
      sx = -sx;
      sz = -sz;
    }
  }
  return { ux, uz, sx, sz, segY: (b.y - a.y) / (path.cum[i + 1] - path.cum[i] || 1) };
}

/** Put the player on the ground at x, z, nudged out of buildings / stations. */
function placeFree(s: SimState, w: SimWorld, x: number, z: number, sx: number, sz: number): void {
  const p = s.player;
  for (const d of [0, 2, 4, 7, 11]) {
    POS.x = x + sx * d;
    POS.y = 0;
    POS.z = z + sz * d;
    if (!w.collide(POS, 0.8)) {
      x = POS.x;
      z = POS.z;
      break;
    }
  }
  POS.x = x;
  POS.y = 0;
  POS.z = z;
  w.collide(POS, 0.4);
  p.x = POS.x;
  p.z = POS.z;
  p.y = w.heightAt(p.x, p.z) + bankSupport(bankAt(w, p.x, p.z));
}

function leaveLift(s: SimState): void {
  const p = s.player;
  p.liftId = null;
  p.fastForward = false;
  p.tuck = p.plough = false;
  p.steer = 0;
  p.trick = null;
  p.fall = null;
}

/** The "liftExit" command. */
export function exitLift(s: SimState, w: SimWorld): void {
  const p = s.player;
  const st = s.stats;
  if (p.mode !== "lift" || !p.liftId) return;
  const path = w.liftPath(p.liftId);
  const fr = lineFrame(s, w);
  if (!path || !fr) return;
  const type = path.type;
  const liftId = p.liftId;
  const spd = liftSpeed(type);
  const drunk = st.intox / 100;

  if (type === "gondola" && !gondolaOpen(s, w)) {
    let d = DOOR.get(s);
    if (!d || d.liftId !== liftId) DOOR.set(s, (d = { liftId, n: 0 }));
    toast(s, GONDOLA_NO[d.n % GONDOLA_NO.length], d.n % 3 === 2 ? "drunk" : "info");
    d.n++;
    if (d.n === 3) st.fun += 2; // the emergency handle gag
    return;
  }

  if (isSurfaceLift(type) || type === "gondola") {
    // on the ground already: step aside, off the track
    const out = type === "gondola" ? 3 : 1.7;
    leaveLift(s);
    placeFree(s, w, p.x + fr.sx * out, p.z + fr.sz * out, fr.sx, fr.sz);
    p.mode = st.hasSkis ? "ski" : "walk";
    p.grounded = true;
    p.airTime = 0;
    p.vy = 0;
    // a little of the tow's momentum (a T-bar keeps you sliding uphill for a moment), plus a sidestep
    const keep = type === "gondola" || type === "magic_carpet" ? 0 : 0.6;
    p.vx = fr.ux * spd * keep + fr.sx * 0.5;
    p.vz = fr.uz * spd * keep + fr.sz * 0.5;
    if (p.mode === "walk") p.vx = p.vz = 0;
    p.speed = Math.hypot(p.vx, p.vz);
    if (type === "gondola") {
      toast(s, "You squeeze out before the doors close. The attendant sighs in Finnish.", "info");
      return;
    }
    if (type === "magic_carpet") {
      toast(s, "You step off the magic carpet. The children behind you cheer.", "info");
      return;
    }
    if (p.mode === "ski") p.wobble = 0.9 + drunk * 0.5;
    if (p.mode === "ski" && rand(s) < 0.08 + drunk * 0.5) {
      toast(s, pick(s, TBAR_SIT), "drunk");
      crash(s, "let go of the T-bar");
    } else toast(s, pick(s, TBAR_GO), "info");
    st.fun += 1;
    return;
  }

  // ---- chairlift (and anything else with a seat): jump off from the seat's real height
  const ground = w.heightAt(p.x, p.z) + bankSupport(bankAt(w, p.x, p.z));
  const h = Math.max(0, p.y - ground);
  // (a hop that turns out to land on hard-packed snow becomes a fall at the landing)
  const kind: 0 | 1 | 2 = h < LIFT_HOP_H + LIFT_POWDER_H ? 0 : h < LIFT_HUGE_H ? 1 : 2;
  const leftS = p.liftS;
  leaveLift(s);
  // push off sideways, away from the line, so you don't come down on the track / a tower
  p.x += fr.sx * 0.6;
  p.z += fr.sz * 0.6;
  p.vx = fr.ux * spd + fr.sx * 1.6;
  p.vz = fr.uz * spd + fr.sz * 1.6;
  p.vy = 1.2 + fr.segY * spd * 0.5; // a little hop off the seat
  p.grounded = false;
  p.airTime = 0;
  p.wobble = 0;
  p.mode = kind === 0 ? (st.hasSkis ? "ski" : "walk") : "crashed";
  if (p.mode === "crashed") p.crashT = 9; // still up: no get-up yet (avatar reads crashT while fall is null)
  p.liftDrop = { h, kind, t: 0, landed: false, lt: 0, impact: 0, deep: false, liftId, liftType: type, liftS: leftS };
  toast(s, kind === 2 ? "That's... quite high. You realise this mid-air. Oh no." : pick(s, CHAIR_JUMP), kind === 2 ? "bad" : "info");
}

/**
 * One tick while a lift drop is in progress (called before the mode step; sim/index.ts). Returns true when it
 * moved the player itself (airborne), false to let the normal mode step run (after landing).
 */
export function stepLiftDrop(s: SimState, w: SimWorld, dt: number): boolean {
  const p = s.player;
  const d = p.liftDrop;
  if (!d) return false;
  if (p.mode !== "ski" && p.mode !== "walk" && p.mode !== "crashed") {
    p.liftDrop = null; // teleported, got in a car, went inside…
    return false;
  }
  d.t += dt;
  if (d.landed) {
    d.lt += dt;
    if (d.kind === 2 && !d.adj && p.mode === "crashed" && p.fall) {
      // the long faceplant: face down, no rolling, a good long lie before getting up
      const f = p.fall;
      f.back = false;
      f.feet = false;
      f.roll = false;
      f.lie += 3.5;
      f.sev = Math.max(f.sev, 0.9);
      d.adj = true;
    }
    if (d.lt > 12 || (d.lt > 1 && p.mode !== "crashed")) p.liftDrop = null;
    return false;
  }
  // ---- airborne
  p.vy -= G * dt;
  const drag = 1 - 0.05 * dt;
  p.vx *= drag;
  p.vz *= drag;
  const bx = p.x,
    bz = p.z;
  p.x += p.vx * dt;
  p.z += p.vz * dt;
  p.y += p.vy * dt;
  POS.x = p.x;
  POS.y = p.y;
  POS.z = p.z;
  if (w.collide(POS, 0.4)) {
    // bounced off a building / station: lose the horizontal speed
    p.x = POS.x;
    p.z = POS.z;
    p.vx = ((p.x - bx) / Math.max(dt, 1e-3)) * 0.2;
    p.vz = ((p.z - bz) / Math.max(dt, 1e-3)) * 0.2;
  }
  p.airTime += dt;
  p.grounded = false;
  p.speed = Math.hypot(p.vx, p.vy, p.vz);
  if (p.mode === "crashed") p.crashT = 9;
  const ground = w.heightAt(p.x, p.z) + bankSupport(bankAt(w, p.x, p.z));
  if (p.y > ground && d.t < 15) return true;
  // ---- impact
  p.y = ground;
  d.landed = true;
  d.impact = Math.max(0, -p.vy);
  const piste = !!w.pisteAt(p.x, p.z);
  d.deep = !piste && !w.isOnRoad(p.x, p.z);
  const st = s.stats;
  const drunk = st.intox / 100;
  if (d.deep) {
    // the powder eats the speed
    p.vx *= 0.25;
    p.vz *= 0.25;
  }
  if (d.kind === 0 && d.h >= LIFT_HOP_H && !d.deep) {
    // a hop that needed powder and found piste
    d.kind = 1;
    if (p.mode !== "crashed") p.mode = "crashed";
  }
  if (d.kind === 0) {
    p.vy = 0;
    p.grounded = true;
    p.airTime = 0;
    if (p.mode === "ski") {
      p.wobble = clamp(0.6 + d.impact * 0.08 + drunk * 0.4, 0.4, 1.3);
      if (rand(s) < 0.05 + drunk * 0.45) {
        crash(s, "hopped off the chair");
        toast(s, "You hop off the chair, land, and keep going straight down onto your bum.", "drunk");
        return true;
      }
    } else {
      p.trip = { t: 0, dur: 0.5, ang: Math.atan2(p.vz, p.vx) }; // a stumble step on landing
      p.vx = p.vz = 0;
    }
    toast(s, d.deep ? pick(s, DEEP) : pick(s, CHAIR_HOP_LAND), "info");
    st.fun += 2;
    return true;
  }
  // a real fall: the normal fall code (sim/fall.ts) takes the impact speed and the momentum from here
  const keepVy = p.vy;
  crash(s, "jumped off the chairlift");
  p.vy = keepVy; // startFall() reads the vertical impact into the severity
  p.crashT = 3.5 + clamp((d.h - LIFT_HOP_H) / (LIFT_HUGE_H - LIFT_HOP_H), 0, 1) * 1.8 + (d.kind === 2 ? 0.6 : 0);
  p.grounded = true;
  p.airTime = 0;
  // the skis come with you (no yard sale), but your dignity doesn't
  st.fun += d.kind === 2 ? 8 : 4;
  // (keep it to two or three lines: the fall itself is the joke)
  toast(s, d.kind === 2 ? pick(s, HUGE_LAND) : d.deep ? pick(s, DEEP) : pick(s, CHAIR_FALL_LAND), "bad");
  if (d.kind === 2) toast(s, pick(s, LOST_POLE), "info");
  if (d.kind === 2 || rand(s) < 0.4) toast(s, pick(s, PATROL), "bad");
  return true;
}
