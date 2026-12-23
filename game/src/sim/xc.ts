import { blockLedge, fallOffLedge } from "./ledge";
import { crash } from "./crashState";
import { climbGround, climbLand } from "./climb";
import { bankSki } from "./snowBank";
import { clamp, quip, toast } from "./state";
import { tempC } from "./pee";
import { fmtTemp } from "../weather/events";
import { wx } from "../weather/state";
import { xcNet, type XcHit } from "./xcTrack";
import type { SimInput, SimState, SimWorld, Vec3 } from "./types";
import { SKIS_KEY } from "./keyNames";
import type { XcCommand, XcState, XcStyle } from "./xcTypes";
export type { XcCommand, XcRace, XcState, XcStyle } from "./xcTypes";

export const XT = { glide: 0, stride: 1, dpole: 2, skate: 3, herring: 4, tuck: 5, plough: 6, deep: 7 } as const;

export const PAPPA_PACE = 4.35;
export const KOTA_PRICE = 4;

export function xcOf(s: SimState): XcState {
  let x = s.xc;
  if (!x) {
    x = s.xc = {
      tech: 0,
      phase: 0,
      leg: 1,
      sinceKick: 9,
      sincePole: 9,
      period: 0.8,
      push: 0,
      pushA: 0,
      q: 0,
      flow: 0,
      flash: 0,
      prevF: 0,
      prevJ: false,
      hold: 0,
      stam: 100,
      heat: 0,
      sweat: 0,
      chill: 0,
      lane: 0,
      lit: false,
      sink: 0,
      wob: 0,
      race: null,
      last: null,
    };
  }
  return x;
}

export function onXc(s: SimState): boolean {
  return s.player.mode === "ski" && !!s.stats.xcSkis && s.stats.hasSkis && !s.player.butt;
}

export function glideMu(t: number): number {
  return 0.02 + Math.max(0, -5 - t) * 0.0013 + Math.max(0, t + 2) * 0.004;
}

export function pappaAt(t: number, total: number): number {
  const d = PAPPA_PACE * t + 9 * Math.sin(t / 37) + 0.0009 * t * t * (t > 400 ? 1 : 0);
  return clamp(d, 0, total);
}

const N: Vec3 = { x: 0, y: 1, z: 0 };
const HIT: XcHit = { trail: -1, seg: 0, u: 0, s: 0, tx: 1, tz: 0, hw: 0, uc: 0, wide: false, lit: false, lane: 0, curv: 0 };
const G = 9.81;

function angleDiff(a: number, b: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/** Seconds: longer than any beat, so a long push in rhythm never counts as only holding W. */
const HELD_FOR = 2.5;
const IDEAL = [0.8, 0.72, 1.05, 0.82, 0.5, 1, 1, 0.75];
const VMAX = [0, 7.2, 8.6, 9.2, 2.2, 0, 0, 2.4];
const KICK = [0, 0.72, 0.86, 0.9, 0.55, 0, 0, 0.42];
const COST = [0, 0.75, 1.0, 1.25, 0.95, 0, 0, 1.1];
const HELD_Q = 0.85;

export function xcBalanceLimit(plough: boolean, drunk: number, rise: number): number {
  const downhill = clamp(-rise, 0, 0.35);
  return (plough ? 9.5 : 6.3) + downhill * 5 - clamp(drunk, 0, 1) * 1.6;
}

function quality(dt: number, ideal: number): number {
  if (dt < 0.2) return 0;
  const a = clamp((dt - 0.3 * ideal) / (0.62 * ideal), 0, 1);
  return 0.14 + 0.86 * a * a * (3 - 2 * a);
}

const DIR = { fx: 0, fz: 0, dx: 0, dy: 0, dz: 0, rise: 0 };

function steerAndLine(s: SimState, inp: SimInput, hit: XcHit | null, lane: number, style: XcStyle, drunk: number, v: number, dt: number): void {
  const p = s.player;
  const fx0 = -Math.sin(p.yaw),
    fz0 = -Math.cos(p.yaw);
  p.steer += (inp.right - p.steer) * (1 - Math.exp(-(12 * (1 - 0.8 * drunk) + 0.8) * dt));
  const tt = clamp(v / 4, 0, 1);
  const yawRate = 1.9 * (1 - tt) + tt * clamp(v / (5 + 0.8 * v), 0.6, 1.5);
  p.yaw -= p.steer * yawRate * dt * (p.grounded ? 1 : 0.15);
  // the track lines you up only while you are not steering, so leaving it or turning back is never a fight
  if (hit && lane > 0 && Math.abs(inp.right) < 0.3 && p.grounded) {
    const al = fx0 * hit.tx + fz0 * hit.tz;
    if (Math.abs(al) > 0.85) {
      const sg = Math.sign(al);
      const ut = lane === 1 || style === "classic" || !hit.wide ? hit.uc : (hit.uc - 0.65 - hit.hw) / 2;
      const ty = Math.atan2(-hit.tx * sg, -hit.tz * sg) - sg * clamp((ut - hit.u) * 0.15, -0.2, 0.2);
      p.yaw += angleDiff(p.yaw, ty) * Math.min(1, (lane === 1 ? 5 : 3) * dt);
      if (lane === 1) {
        const k = Math.min(1, 2 * dt);
        p.x += -hit.tz * (hit.uc - hit.u) * k;
        p.z += hit.tx * (hit.uc - hit.u) * k;
      }
    }
  }
  if (drunk > 0.3) p.yaw += (drunk - 0.3) * 0.5 * Math.sin(s.time * 2.1) * dt;
}

function slopeDirection(p: SimState["player"]): void {
  const fx = -Math.sin(p.yaw),
    fz = -Math.cos(p.yaw);
  const fn = fx * N.x + fz * N.z;
  let dx = fx - fn * N.x,
    dy = -fn * N.y,
    dz = fz - fn * N.z;
  const dl = Math.hypot(dx, dy, dz) || 1;
  dx /= dl;
  dy /= dl;
  dz /= dl;
  DIR.fx = fx;
  DIR.fz = fz;
  DIR.dx = dx;
  DIR.dy = dy;
  DIR.dz = dz;
  DIR.rise = dy / Math.max(0.2, Math.hypot(dx, dz));
}

function pickTech(s: SimState, w: SimWorld, inp: SimInput, style: XcStyle, deep: boolean, wDown: boolean, v: number): number {
  const p = s.player;
  const x = xcOf(s);
  const rise = DIR.rise;
  const hx = p.x + DIR.fx * 2.5,
    hz = p.z + DIR.fz * 2.5,
    rbx = p.x - DIR.fx,
    rbz = p.z - DIR.fz;
  const riseAhead = (w.heightAt(hx, hz) - w.heightAt(rbx, rbz)) / 3.5;
  const stalled = v < 1 && x.q < 0.6;
  // tired skiers step up a hill they could stride when fresh; striding on would bring them to a halt
  const weary = (wDown || x.sinceKick < 0.9) && x.stam < 30 && (v < 1.6 || x.tech === XT.herring);
  const usual = style === "skate" ? (weary ? 0.045 : 0.14) : weary ? 0.065 : 0.115;
  // whoever only holds W stalls on gentler hills the more tired they are; kicking in rhythm still carries there
  const carries = style === "skate" ? 0.026 + 0.0015 * x.stam : 0.02 + 0.002 * x.stam;
  const heldOnly = weary && x.hold > HELD_FOR && carries < usual;
  const steep = heldOnly ? carries : usual;
  const linger = heldOnly ? 0.001 : x.q < 0.6 ? 0.02 : 0.01;
  const climbAt = steep - (x.tech === XT.herring ? linger : 0) - (stalled && !weary ? 0.045 : 0);
  const climbing = Math.max(rise, riseAhead) > climbAt;
  p.plough = inp.forward < -0.1 && v > 0.4;
  let tech: number = XT.glide;
  const fastDown = v > 6 && rise < -0.02;
  if (p.plough) tech = XT.plough;
  else if (wDown && fastDown && x.hold > 0.25) tech = XT.tuck;
  else if (deep && (wDown || x.sinceKick < 0.9)) tech = XT.deep;
  else if (climbing && (wDown || x.sinceKick < 0.9)) tech = XT.herring;
  else if (x.sincePole < x.sinceKick && x.sincePole < 1.3) tech = XT.dpole;
  else if (wDown || x.sinceKick < 1.2) tech = style === "skate" ? XT.skate : XT.stride;
  else if (x.sincePole < 1.3) tech = XT.dpole;
  x.tech = tech;
  p.tuck = tech === XT.tuck;
  return tech;
}

function kickAndPole(
  s: SimState,
  inp: SimInput,
  hit: XcHit | null,
  lane: number,
  style: XcStyle,
  deep: boolean,
  tech: number,
  wDown: boolean,
  wTap: boolean,
  poleTap: boolean,
  v: number,
): number {
  const x = xcOf(s);
  const rise = DIR.rise;
  const fastDown = v > 6 && rise < -0.02;
  const kt = tech === XT.glide || tech === XT.dpole || tech === XT.tuck || tech === XT.plough ? (style === "skate" ? XT.skate : XT.stride) : tech;
  const holdKick = wDown && !wTap && !fastDown && x.sinceKick > IDEAL[kt];
  if ((wTap && !fastDown) || holdKick) {
    let q = holdKick ? HELD_Q : quality(x.sinceKick, IDEAL[kt]);
    if (q > 0) {
      if (kt === XT.stride && rise > 0.105) q *= 0.7;
      if (kt === XT.skate && lane === 1 && !hit?.wide) q *= 0.75;
      if (kt === XT.stride && lane === 2) q *= 0.9;
      if (kt === XT.skate && deep) q *= 0.3;
      stroke(s, x, kt, q, v, rise, holdKick);
      if (kt === XT.deep && inp.run) x.stam = clamp(x.stam - COST[XT.deep] * 0.6, 0, 100);
    }
  }
  const holdPole = !!inp.jumpHeld && !poleTap && !wDown && x.sincePole > IDEAL[XT.dpole];
  if ((poleTap || holdPole) && tech !== XT.tuck) {
    const q = holdPole ? HELD_Q : quality(x.sincePole, IDEAL[XT.dpole]);
    if (q > 0) {
      x.tech = tech = XT.dpole;
      const qq = q * clamp(1 - Math.max(0, rise - 0.03) * 7, 0.15, 1) * (deep ? 0.35 : 1);
      stroke(s, x, XT.dpole, qq, v, rise, false);
      x.sincePole = 0;
    }
  }
  return tech;
}

function advancePhase(x: XcState, tech: number, dt: number): void {
  const per = clamp(x.period, 0.42, 1.4);
  if (tech === XT.dpole) x.phase = Math.min(0.98, x.phase + dt / Math.max(0.6, per));
  else if (tech === XT.stride || tech === XT.skate || tech === XT.herring || tech === XT.deep) {
    const end = x.leg ? 1 : 0.5;
    const start = end - 0.5;
    let ph = x.phase;
    if (ph < start - 1e-3 || ph > end) ph = start;
    x.phase = Math.min(end - 0.02, ph + dt * (0.5 / per)) % 1;
  }
}

function slopePush(p: SimState["player"], x: XcState, stepping: boolean, dt: number): void {
  const vn = p.vx * N.x + p.vy * N.y + p.vz * N.z;
  p.vx -= vn * N.x;
  p.vy -= vn * N.y;
  p.vz -= vn * N.z;
  let ax = G * N.y * N.x,
    ay = -G + G * N.y * N.y,
    az = G * N.y * N.z;
  if (stepping) {
    ax = G * N.y * N.x * 0.15;
    ay = (-G + G * N.y * N.y) * 0.15;
    az = G * N.y * N.z * 0.15;
  }
  if (x.push > 0) {
    const a = x.pushA * Math.min(1, x.push / dt);
    ax += DIR.dx * a;
    ay += DIR.dy * a;
    az += DIR.dz * a;
    x.push = Math.max(0, x.push - dt);
  }
  p.vx += ax * dt;
  p.vy += ay * dt;
  p.vz += az * dt;
}

function steppingSpeed(p: SimState["player"], x: XcState, inp: SimInput, tech: number, dt: number): void {
  const { dx, dy, dz, rise } = DIR;
  const tired = x.stam < 30 ? 0.45 + 0.55 * (x.stam / 30) : 1;
  const working = x.sinceKick < 1.0;
  const deepW = tech === XT.deep;
  const base = tech === XT.herring ? 2.9 : deepW ? (inp.run ? 7.6 : 4.2) * (1 - 0.12 * x.sink) : 1.55 * (1 - 0.35 * x.sink);
  const vtRaw = working ? base * (deepW ? 0.9 + 0.1 * x.q : x.q) * tired * clamp(1 - Math.max(0, rise - (tech === XT.herring ? 0.12 : 0)) * 2.2, 0.3, 1) : 0;
  const vt = tech === XT.herring ? Math.min(vtRaw, 2.35) : vtRaw;
  const al = p.vx * dx + p.vy * dy + p.vz * dz;
  const na = al + (vt - al) * (1 - Math.exp(-(vt > al ? 4 : 2.5) * dt));
  p.vx = dx * na;
  p.vy = dy * na;
  p.vz = dz * na;
}

function waxGrip(p: SimState["player"], x: XcState, tech: number, style: XcStyle, dt: number): void {
  const { dx, dy, dz } = DIR;
  // herringbone / standing on classic wax: the skis grip, you don't slide back
  const along0 = p.vx * dx + p.vy * dy + p.vz * dz;
  if ((tech === XT.herring || (style === "classic" && Math.abs(along0) < 0.8 && x.push <= 0)) && along0 < 0 && !p.plough) {
    const k = Math.exp(-14 * dt);
    p.vx = p.vx - dx * along0 * (1 - k);
    p.vy = p.vy - dy * along0 * (1 - k);
    p.vz = p.vz - dz * along0 * (1 - k);
  }
}

function edgeGrip(p: SimState["player"], tech: number, lane: number, deep: boolean, v: number, dt: number): void {
  const { dx, dy, dz } = DIR;
  const along = p.vx * dx + p.vy * dy + p.vz * dz;
  const lx = p.vx - along * dx,
    ly = p.vy - along * dy,
    lz = p.vz - along * dz;
  const grip = lane === 1 ? 12 : deep ? 9 : tech === XT.plough ? 7 : 5;
  const keep = Math.exp(-grip * dt);
  p.vx = along * dx + lx * keep;
  p.vy = along * dy + ly * keep;
  p.vz = along * dz + lz * keep;
  const nv = Math.hypot(p.vx, p.vy, p.vz);
  const target = nv + (v - nv) * 0.5 * (Math.abs(along) / v);
  if (nv > 1e-4) {
    const sc = target / nv;
    p.vx *= sc;
    p.vy *= sc;
    p.vz *= sc;
  }
}

const XC_ROAD_SHUFFLE = 1.2;

function glideDrag(s: SimState, inp: SimInput, tech: number, lane: number, deep: boolean, stepping: boolean, v: number, dt: number): number {
  const p = s.player;
  const x = xcOf(s);
  let mu = glideMu(wx.hereC) * (lane === 1 ? 0.92 : 1);
  x.sink += ((deep ? clamp(0.55 + 0.1 * Math.sin(p.x * 0.7 + p.z * 0.5), 0, 1) : 0) - x.sink) * Math.min(1, 4 * dt);
  if (deep) mu = stepping ? 0.03 : 0.14 + 0.1 * x.sink;
  else if (p.onRoad && !p.onPath && lane === 0 && !p.pisteId) mu = inp.forward > 0.1 && v < XC_ROAD_SHUFFLE ? 0.03 : 0.4;
  if (p.plough) mu += 0.32;
  const drag = tech === XT.tuck ? 0.0034 : tech === XT.dpole ? 0.0052 : 0.0062;
  let nm = v - (mu * G * N.y + drag * v * v) * dt;
  if (nm < 0.04 && x.push <= 0) nm = 0;
  nm = clamp(nm, 0, 26);
  if (v > 1e-5) {
    const sc = nm / v;
    p.vx *= sc;
    p.vy *= sc;
    p.vz *= sc;
  }
  if (inp.jump && tech === XT.tuck && nm > 7) {
    p.vx += N.x * 2.6;
    p.vy += N.y * 2.6;
    p.vz += N.z * 2.6;
    p.grounded = false;
    p.airTime = 0;
  }
  return nm;
}

function groundedMotion(s: SimState, inp: SimInput, tech: number, lane: number, style: XcStyle, deep: boolean, dt: number): number {
  const p = s.player;
  const x = xcOf(s);
  const stepping = tech === XT.herring || tech === XT.deep;
  slopePush(p, x, stepping, dt);
  if (stepping) steppingSpeed(p, x, inp, tech, dt);
  waxGrip(p, x, tech, style, dt);
  let v = Math.hypot(p.vx, p.vy, p.vz);
  if (v > 0.01) edgeGrip(p, tech, lane, deep, v, dt);
  v = Math.hypot(p.vx, p.vy, p.vz);
  return glideDrag(s, inp, tech, lane, deep, stepping, v, dt);
}

function moveAndLand(s: SimState, w: SimWorld, v: number, dt: number): boolean {
  const p = s.player;
  const bankK = bankSki(s, w, dt, p.x, p.z, p.x + p.vx * dt, p.z + p.vz * dt);
  if (Number.isNaN(bankK)) {
    p.vx *= 0.35;
    p.vz *= 0.35;
    p.vy = 0;
    crash(s, "Skinny skis meet plough bank.");
    return true;
  }
  const ox = p.x,
    oz = p.z;
  p.x += p.vx * dt;
  p.z += p.vz * dt;
  blockLedge(w, p, ox, oz);
  const ny = p.y + p.vy * dt;
  let h = w.heightAt(p.x, p.z) + bankK;
  if (p.perch) h = climbGround(s, w, h, dt);
  if (p.grounded) {
    if (ny > h + 0.45 && v > 9) {
      p.grounded = false;
      p.airTime = 0;
      p.y = ny;
    } else if (!fallOffLedge(s, w, ox, oz)) p.y = h;
  } else if (ny <= h) {
    p.y = h;
    if (p.perch?.air !== undefined && climbLand(s, h)) return true;
    p.grounded = true;
    const hard = -p.vy;
    p.vy = 0;
    if (hard > 9) {
      crash(s, "XC skis are not made for air. Noted.");
      return true;
    }
    if (hard > 5) p.wobble = 0.6;
    p.airTime = 0;
  } else p.y = ny;

  const bx = p.x,
    bz = p.z;
  const pos = { x: p.x, y: p.y, z: p.z };
  const feet = p.perch && p.perch.air === undefined ? p.y : undefined;
  if (w.collide(pos, 0.4, feet)) {
    p.x = pos.x;
    p.z = pos.z;
    const nx = p.x - bx,
      nz = p.z - bz,
      nl = Math.hypot(nx, nz);
    if (nl > 1e-6) {
      const into = -(p.vx * nx + p.vz * nz) / nl;
      if (into > 8) {
        crash(s, "Hiihto into a wall.");
        return true;
      }
      if (into > 0) {
        p.vx += (nx / nl) * into;
        p.vz += (nz / nl) * into;
      }
    }
  }
  return false;
}

function balanceAndPowder(s: SimState, deep: boolean, drunk: number, dt: number): boolean {
  const p = s.player;
  const x = xcOf(s);
  const sp = Math.hypot(p.vx, p.vz);
  if (!p.grounded) return false;
  const lat = sp * Math.abs(p.steer) * clamp(sp / (5 + 0.8 * sp), 0.6, 1.5);
  const lim = xcBalanceLimit(p.plough, drunk, DIR.rise);
  x.wob = clamp(x.wob + (lat > lim ? (lat - lim) * 0.55 : -0.8) * dt, 0, 1.2);
  if (x.wob > 0.35) p.wobble = Math.max(p.wobble ?? 0, x.wob);
  if (x.wob >= 1) {
    x.wob = 0;
    quip(s, "The latu turned. You didn't.", "bad", 60);
    crash(s, "The latu turned. You didn't.");
    return true;
  }
  if (deep && sp > 7.6 && x.sink > 0.3) {
    quip(s, "Tips into the powder. A perfect lawn dart.", "bad", 60);
    crash(s, "Lawn dart.");
    return true;
  }
  return false;
}

export function stepXc(s: SimState, inp: SimInput, w: SimWorld, dt: number): void {
  const p = s.player;
  const st = s.stats;
  const x = xcOf(s);
  const drunk = st.intox / 100;
  const style: XcStyle = st.xcSkis === "skate" ? "skate" : "classic";
  if (p.fall) p.fall = null;
  if (p.trip) p.trip = null;
  if (p.wobble) p.wobble = Math.max(0, p.wobble - dt * 0.7);
  p.pisteId = w.pisteAt(p.x, p.z)?.id ?? null;
  p.onRoad = w.isOnRoad(p.x, p.z);
  p.onPath = p.onRoad && !!w.isOnPath?.(p.x, p.z);
  p.butt = false;

  const net = xcNet(w.features);
  const hit = net.at(p.x, p.z, HIT, 0.4);
  const lane = hit ? hit.lane : 0;
  x.lane = lane;
  x.lit = !!hit?.lit;
  const groomed = lane > 0 || !!p.pisteId || p.onRoad;
  const deep = !groomed;

  w.normalAt(p.x, p.z, N);
  const v = Math.hypot(p.vx, p.vy, p.vz);
  steerAndLine(s, inp, hit, lane, style, drunk, v, dt);
  slopeDirection(p);

  const wDown = inp.forward > 0.5;
  const wTap = wDown && x.prevF <= 0.5;
  x.prevF = inp.forward;
  x.hold = wDown ? x.hold + dt : 0;
  const poleTap = inp.jump && !x.prevJ;
  x.prevJ = false;
  x.sinceKick += dt;
  x.sincePole += dt;
  x.flash *= Math.exp(-3 * dt);

  let tech = pickTech(s, w, inp, style, deep, wDown, v);
  tech = kickAndPole(s, inp, hit, lane, style, deep, tech, wDown, wTap, poleTap, v);
  advancePhase(x, tech, dt);

  let vNow = v;
  if (p.grounded) vNow = groundedMotion(s, inp, tech, lane, style, deep, dt);
  else {
    p.vy -= G * dt;
    p.airTime += dt;
  }

  if (moveAndLand(s, w, vNow, dt)) return;
  if (balanceAndPowder(s, deep, drunk, dt)) return;

  p.speed = Math.hypot(p.vx, p.vy, p.vz);
  s.record.topSpeed = Math.max(s.record.topSpeed, p.speed);
  s.record.distanceSkied += p.speed * dt;
  p.pole = tech === XT.dpole ? x.phase : undefined;
  if (p.speed > 4) st.fun += p.speed * 0.006 * dt;
}

function stroke(s: SimState, x: XcState, tech: number, q: number, v: number, rise: number, held: boolean): void {
  const ideal = IDEAL[tech];
  const since = tech === XT.dpole ? x.sincePole : x.sinceKick;
  const inTime = !held && since > 0.7 * ideal && since < 1.6 * ideal;
  x.flow = clamp(x.flow + (held ? -0.05 : inTime ? 0.2 : -0.3), 0, 1);
  x.flash = q > 0.75 && !held ? 1 : q < 0.3 ? -1 : 0.3;
  x.q = q;
  const up = Math.max(0, rise);
  const vm = VMAX[tech] * (1 - Math.min(0.6, up * 3));
  const fade = vm > 0 ? clamp(1 - (v / vm) ** 2, 0, 1) : 0;
  const tired = x.stam < 30 ? 0.45 + 0.55 * (x.stam / 30) : 1;
  const aid = tech === XT.dpole ? 0.5 : 0.82;
  let dv = (KICK[tech] * q * (1 + 0.15 * x.flow) * fade + (0.4 + 0.6 * q) * G * up * clamp(since, 0.4, 1.3 * ideal) * aid) * tired;
  if (tech === XT.herring || tech === XT.deep) dv = 0;
  const dur = tech === XT.dpole ? 0.3 : 0.22;
  x.push = dv > 0 ? dur : 0;
  x.pushA = dv / dur;
  // tired legs kick softer, so holding W settles at a slow pace instead of stopping
  const spare = Math.min(1, x.stam / 30);
  x.stam = clamp(x.stam - COST[tech] * (0.6 + 0.4 * q) * (1 + Math.max(0, rise) * 3) * spare * (1 - 0.2 * x.flow), 0, 100);
  x.heat = clamp(x.heat + 0.035 * COST[tech], -1, 1);
  if (tech === XT.dpole) {
    x.sincePole = 0;
    x.phase = 0;
  } else {
    x.leg = 1 - x.leg;
    x.phase = x.leg ? 0.5 : 0;
    x.period += (clamp(since, 0.4, 1.4) - x.period) * 0.5;
    x.sinceKick = 0;
  }
  if (tech === XT.dpole) x.period += (clamp(since, 0.5, 1.5) - x.period) * 0.3;
}

export function tickXc(s: SimState, w: SimWorld, dt: number): void {
  const st = s.stats;
  if (!st.hasSkis && st.xcSkis) st.xcSkis = undefined;
  if (!st.hasSkis && st.board) st.board = undefined;
  const x = s.xc;
  if (!x) return;
  const p = s.player;
  const on = onXc(s);
  const moving = on && p.speed > 1.5;
  const working = on && x.sinceKick < 1.2 && x.tech !== XT.glide;
  x.stam = clamp(x.stam + (working ? 0.7 : moving ? 3.5 : 6) * (1 - 0.5 * x.chill) * dt, 0, 100);
  const T = tempC(s);
  const cool = p.mode === "inside" || p.mode === "drive" ? -0.08 : 0.012 * (1 + Math.max(0, -T - 10) * 0.05);
  x.heat = clamp(x.heat - (working ? 0.004 : moving ? cool * 0.5 : cool) * dt * 10, -1, 1);
  if (x.heat > 0.55) x.sweat = clamp(x.sweat + (x.heat - 0.55) * 0.08 * dt, 0, 1);
  else if (p.mode === "inside") x.sweat = clamp(x.sweat - 0.02 * dt, 0, 1);
  const still = !moving && p.mode !== "inside" && p.mode !== "drive";
  if (still && x.sweat > 0.25 && x.heat < 0.3) {
    const was = x.chill;
    x.chill = clamp(x.chill + x.sweat * 0.02 * dt, 0, 1);
    if (was < 0.35 && x.chill >= 0.35)
      toast(s, "Sweaty base layer + " + fmtTemp(wx.hereC) + " = instant regret. Keep moving, or get a hot drink at the kota.", "bad");
  } else if (moving || p.mode === "inside") x.chill = clamp(x.chill - 0.03 * dt, 0, 1);
  if (x.stam < 12 && on && x.sinceKick < 0.3 && Math.floor(s.time) % 3 === 0) quip(s, "Your legs file a formal complaint. Glide for a bit.", "bad", 120);
  x.wob = on ? x.wob : 0;

  const r = x.race;
  const c = xcNet(w.features).course;
  if (!r || !c) return;
  r.t += dt;
  const total = 2 * c.out;
  const P = TMP;
  xcNet(w.features).coursePoint(c.gates[Math.min(r.next, c.gates.length - 1)], P);
  const far = Math.hypot(p.x - P.x, p.z - P.z) > 650;
  r.away = !on || far ? r.away + dt : 0;
  if (r.away > 25) {
    x.race = null;
    toast(s, r.pappa ? "Pappa Pertti waits at the finish, then shrugs and skis home. Race abandoned." : "Time trial abandoned.", "info");
    return;
  }
  if (!on) return;
  const g = c.gates[r.next];
  xcNet(w.features).coursePoint(g, P);
  if (Math.hypot(p.x - P.x, p.z - P.z) < (r.next === c.gates.length - 1 ? 9 : 12)) {
    r.next++;
    if (r.next >= c.gates.length) {
      const t = r.t;
      const pb = x.pb === undefined || t < x.pb;
      if (pb) x.pb = t;
      let won: boolean | null = null;
      if (r.pappa) {
        won = pappaAt(t, total) < total - 0.5;
        if (won) x.beatPappa = (x.beatPappa ?? 0) + 1;
        st.fun += won ? 25 : 8;
      } else st.fun += 10;
      x.last = { t, pappa: won, pb };
      x.race = null;
      const ts = fmtTime(t);
      toast(
        s,
        r.pappa
          ? won
            ? `You beat Pappa Pertti! ${ts}. He mutters about his wax.`
            : `Pappa Pertti wins. You: ${ts}. "Not bad for a tourist."`
          : `Finish! ${ts} for ${(total / 1000).toFixed(1)} km${pb ? " · new personal best!" : ""}`,
        won === false ? "info" : "good",
      );
    } else if (g === c.out) toast(s, "Turn! Back to the start.", "info");
  }
}
const TMP = { x: 0, z: 0, tx: 0, tz: 0 };

export function fmtTime(t: number): string {
  const m = Math.floor(t / 60),
    sec = t - m * 60;
  return `${m}:${sec < 10 ? "0" : ""}${sec.toFixed(1)}`;
}

export function applyXcCommand(s: SimState, c: XcCommand, w: SimWorld): void {
  const x = xcOf(s);
  const p = s.player;
  const net = xcNet(w.features);
  switch (c.op) {
    case "start": {
      const co = net.course;
      if (!co || !onXc(s)) return toast(s, `Put your cross-country skis on first (${SKIS_KEY}).`, "info");
      if (Math.hypot(p.x - co.start.x, p.z - co.start.z) > 30) return;
      x.race = { t: 0, next: 0, pappa: !!c.pappa, away: 0 };
      x.last = null;
      toast(s, c.pappa ? 'Pappa Pertti (82) nods once. "Mennään." GO!' : `GO! ${((2 * co.out) / 1000).toFixed(1)} km: out to the turn and back.`, "good");
      return;
    }
    case "abort":
      if (x.race) toast(s, "Run abandoned.", "info");
      x.race = null;
      return;
    case "drink": {
      const st = s.stats;
      if (st.money < KOTA_PRICE) return toast(s, "Hot blueberry juice is €4. Your wallet is colder than you.", "bad");
      st.money -= KOTA_PRICE;
      x.stam = 100;
      x.chill = 0;
      x.sweat = Math.max(0, x.sweat - 0.6);
      x.heat = 0.2;
      st.fun += 2;
      return toast(s, "Hot blueberry juice by the fire. Your fingers come back online one by one.", "good");
    }
    case "style": {
      const st = s.stats;
      if (!st.xcSkis) return;
      st.xcSkis = c.style;
      return;
    }
  }
}
