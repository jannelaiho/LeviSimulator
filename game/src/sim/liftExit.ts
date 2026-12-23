import { crash, isSurfaceLift, liftSpeed } from "./physics";
import { clamp, pick, rand, toast } from "./state";
import { bankAt, bankSupport } from "./snowBank";
import type { SimState, SimWorld, Vec3 } from "./types";
export type { LiftDrop } from "./liftExitTypes";

const G = 9.81;
export const LIFT_HOP_H = 3;
export const LIFT_POWDER_H = 1.5;
export const LIFT_HUGE_H = 8.5;
const GONDOLA_STATION = 14;

const POS: Vec3 = { x: 0, y: 0, z: 0 };

const GONDOLA_NO = [
  "The doors are locked.",
  "The family across the cabin stops talking. They weren't talking anyway.",
  'You pull the emergency handle. A speaker crackles: "Ei."',
  "You wave at the skiers below. That's the only exit you're getting.",
  "Still locked. Hold Space to fast-forward.",
  'You pull the emergency handle again. The speaker: "Still ei."',
];
const TBAR_GO = [
  "The T-bar swings off up the hill without you, relieved.",
  "You wobble like a newborn reindeer.",
  "The lift attendant at the top will never know. (They know.)",
];
const TBAR_SIT = ["You immediately sit down. Very deliberate.", "Letting go: easy. Staying upright: apparently optional."];
const CHAIR_JUMP = ["Gravity takes it from here.", "The chair carries on without you, unbothered.", 'You shout "YOLO" in Finnish ("JOLO") and jump.'];
const CHAIR_HOP_LAND = ["You stick the landing. Mostly.", "Still upright. Nobody saw. Probably."];
const CHAIR_FALL_LAND = [
  "The snow is less soft than it looked from up there.",
  "You land like a sack of potatoes in a ski jacket.",
  "Chairlift dismount: 2/10.",
  "You lie there reconsidering your choices.",
];
const HUGE_LAND = ["A perfect snow angel, except face down and involuntary.", "You fold into the snow like a deck chair."];
const LOST_POLE = ["One ski pole stays behind, somewhere up the line. Forever.", "You've lost a pole. It marks the spot of your greatest mistake."];
const PATROL = [
  'Ski patrol, over the radio: "We saw that."',
  "A ski patroller looks at you for a long moment and drives off.",
  'Ski patrol: "Lift pass stays. Dignity, not so much."',
];
const DEEP = ["You vanish into waist-deep powder.", "The powder catches you like a giant cold marshmallow."];

export function onChair(s: SimState, w: SimWorld): boolean {
  const p = s.player;
  const path = p.mode === "lift" && p.liftId ? w.liftPath(p.liftId) : null;
  return !!path && !isSurfaceLift(path.type) && path.type !== "gondola";
}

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
    let d = s.liftDoor;
    if (!d || d.liftId !== liftId) d = s.liftDoor = { liftId, n: 0 };
    toast(s, GONDOLA_NO[d.n % GONDOLA_NO.length], d.n % 3 === 2 ? "drunk" : "info");
    d.n++;
    if (d.n === 3) st.fun += 2;
    return;
  }

  if (isSurfaceLift(type) || type === "gondola") {
    const out = type === "gondola" ? 3 : 1.7;
    leaveLift(s);
    placeFree(s, w, p.x + fr.sx * out, p.z + fr.sz * out, fr.sx, fr.sz);
    p.mode = st.hasSkis ? "ski" : "walk";
    p.grounded = true;
    p.airTime = 0;
    p.vy = 0;
    const keep = type === "gondola" || type === "magic_carpet" ? 0 : 0.6;
    p.vx = fr.ux * spd * keep + fr.sx * 0.5;
    p.vz = fr.uz * spd * keep + fr.sz * 0.5;
    if (p.mode === "walk") p.vx = p.vz = 0;
    p.speed = Math.hypot(p.vx, p.vz);
    if (type === "gondola") {
      toast(s, "You squeeze out before the doors close.", "info");
      return;
    }
    if (type === "magic_carpet") {
      toast(s, "The children behind you cheer.", "info");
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

  const ground = w.heightAt(p.x, p.z) + bankSupport(bankAt(w, p.x, p.z));
  const h = Math.max(0, p.y - ground);
  const kind: 0 | 1 | 2 = h < LIFT_HOP_H + LIFT_POWDER_H ? 0 : h < LIFT_HUGE_H ? 1 : 2;
  const leftS = p.liftS;
  leaveLift(s);
  // push off sideways, away from the line, so you don't come down on the track / a tower
  p.x += fr.sx * 0.6;
  p.z += fr.sz * 0.6;
  p.vx = fr.ux * spd + fr.sx * 1.6;
  p.vz = fr.uz * spd + fr.sz * 1.6;
  p.vy = 1.2 + fr.segY * spd * 0.5;
  p.grounded = false;
  p.airTime = 0;
  p.wobble = 0;
  if (kind !== 0) p.fallWearingSkis = st.hasSkis;
  p.mode = kind === 0 ? (st.hasSkis ? "ski" : "walk") : "crashed";
  if (p.mode === "crashed") p.crashT = 9;
  p.liftDrop = { h, kind, t: 0, landed: false, lt: 0, impact: 0, deep: false, liftId, liftType: type, liftS: leftS };
  toast(s, kind === 2 ? "That's… quite high. Oh no." : pick(s, CHAIR_JUMP), kind === 2 ? "bad" : "info");
}

export function stepLiftDrop(s: SimState, w: SimWorld, dt: number): boolean {
  const p = s.player;
  const d = p.liftDrop;
  if (!d) return false;
  if (p.mode !== "ski" && p.mode !== "walk" && p.mode !== "crashed") {
    p.liftDrop = null;
    return false;
  }
  d.t += dt;
  if (d.landed) {
    d.lt += dt;
    if (d.kind === 2 && !d.adj && p.mode === "crashed" && p.fall) {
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
  p.y = ground;
  d.landed = true;
  d.impact = Math.max(0, -p.vy);
  const piste = !!w.pisteAt(p.x, p.z);
  d.deep = !piste && !w.isOnRoad(p.x, p.z);
  const st = s.stats;
  const drunk = st.intox / 100;
  if (d.deep) {
    p.vx *= 0.25;
    p.vz *= 0.25;
  }
  if (d.kind === 0 && d.h >= LIFT_HOP_H && !d.deep) {
    d.kind = 1;
  }
  if (d.kind === 0) {
    p.vy = 0;
    p.grounded = true;
    p.airTime = 0;
    if (p.mode === "ski") {
      p.wobble = clamp(0.6 + d.impact * 0.08 + drunk * 0.4, 0.4, 1.3);
      if (rand(s) < 0.05 + drunk * 0.45) {
        crash(s, "hopped off the chair");
        toast(s, "You land and keep going straight down onto your bum.", "drunk");
        return true;
      }
    } else {
      p.trip = { t: 0, dur: 0.5, ang: Math.atan2(p.vz, p.vx) };
      p.vx = p.vz = 0;
    }
    toast(s, d.deep ? pick(s, DEEP) : pick(s, CHAIR_HOP_LAND), "info");
    st.fun += 2;
    return true;
  }
  const keepVy = p.vy;
  crash(s, "jumped off the chairlift");
  p.vy = keepVy;
  p.crashT = 3.5 + clamp((d.h - LIFT_HOP_H) / (LIFT_HUGE_H - LIFT_HOP_H), 0, 1) * 1.8 + (d.kind === 2 ? 0.6 : 0);
  p.grounded = true;
  p.airTime = 0;
  st.fun += d.kind === 2 ? 8 : 4;
  toast(s, d.kind === 2 ? pick(s, HUGE_LAND) : d.deep ? pick(s, DEEP) : pick(s, CHAIR_FALL_LAND), "bad");
  if (d.kind === 2) toast(s, pick(s, LOST_POLE), "info");
  if (d.kind === 2 || rand(s) < 0.4) toast(s, pick(s, PATROL), "bad");
  return true;
}
