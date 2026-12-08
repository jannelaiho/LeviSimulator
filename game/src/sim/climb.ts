/**
 * (climb) Climbing on foot: step up, vault, mantle, hang, pull up, stand on top, fall off. Plain TS over
 * SimState, fixed tick, deterministic (rand(s) only). Feature flag: CLIMB_ENABLED in src/flags.ts.
 *
 * What is climbable comes from one place per kind of thing (sim/climbShape.ts ClimbShape):
 *  - street furniture with a height (src/world/queries.ts obstacles: benches, fences, bins, racks, parked cars,
 *    sheds, booths, bus shelter roofs…) and buildings (wall top from the town.ts rule, pitched roof): SimWorld.climbShapes
 *  - vehicles in the sim (DriveState.vehicles: woken / left / remote-synced cars, the poliisi van)
 *  - extras the render glue feeds in each frame (climbExtra: the tour bus, NPC poliisi vans; src/player/climb.ts)
 *
 * Controls: Space next to something (or running into something waist high) = vault over it / climb onto it /
 * jump and grab its edge. Hanging: forward (or Space again) pulls you up, back lets go. Too high: your hands slap
 * the wall. Walking off a top is a fall (a long one knocks you down). Drunk: slower, and you may slip.
 *
 * Collision: World.collide skips what is below your feet (feetY, physics.ts), so standing on a top just works; the
 * render-side push-outs (NPC bodies, vans, cars) are skipped while you are up on something (climbBusy).
 */
import type { SimInput, SimState, SimWorld, Vec3 } from "./types";
import { CK, onShape, rayShape, STAIR_ID, slopeAt, surfaceAt, type ClimbShape } from "./climbShape";
import { rand } from "./state";
import { brawlState } from "./brawl";
import { crash } from "./physics";
import { bankAt, bankSupport } from "./snowBank";
import { stepFall } from "./fall";
import { addHeat } from "./wanted";
import { VEHICLE_SPECS } from "./vehicle";
import type { DriveState } from "./driveTypes";

/** act kinds */
export const CA = { vault: 0, onto: 1, hang: 2, pull: 3, slap: 4, leap: 5, slip: 6, ladder: 7 } as const;

export interface ClimbAct {
  k: number;
  t: number;
  dur: number;
  /** start / end of the move (end of a leap = the hang spot; of a pull / onto = on the top) */
  x0: number;
  y0: number;
  z0: number;
  x1: number;
  y1: number;
  z1: number;
  /** edge (hand) height, absolute */
  ey: number;
  /** where the body goes up the face (hands on the edge above it) */
  fx: number;
  fz: number;
  /** face normal (out of the thing, towards you) */
  nx: number;
  nz: number;
  /** shape id it is on (moving vehicles carry the act along), -1 static */
  id: number;
  /** ends badly (drunk / icy edge) */
  fail?: boolean;
  /** vault: speed to carry on with */
  sv?: number;
  /** slap: falling speed */
  vy?: number;
}

export interface Perch {
  /** shape id (-1 static) */
  id: number;
  /** last pose of the moving thing (to carry you along) and its velocity */
  px: number;
  pz: number;
  pyaw: number;
  vx: number;
  vz: number;
  /** what it is (heat / slipping) */
  car: boolean;
  roof: boolean;
  cop: boolean;
  slick: number;
  /** an officer already saw you up here */
  seen?: boolean;
  /** walked / thrown off: the height you fell from (set while in the air) */
  air?: number;
  /** thrown off a moving vehicle (lands hard at speed) */
  thrown?: boolean;
  /** the momentum you were thrown with (kept while airborne: no air control against it) */
  tvx?: number;
  tvz?: number;
}

export type ClimbCommand = { type: "climbSeen" };

/** fed by the render glue every frame (src/player/climb.ts): moving things the sim does not own (tour bus, NPC poliisi vans) */
export const climbExtra: { list: ClimbShape[]; n: number } = { list: [], n: 0 };

const STEP = 0.45; // = queries.ts CLIMB_STEP
const VAULT_MAX = 1.3; // over / onto without a jump
const REACH = 2.25; // fingertips above the feet, arms up
const HANG = 2.05; // feet below the edge when hanging
const LEAP_MAX = 2.7; // a standing jump-and-grab
const G = 9.81;
/** how far from a ladder's rails the body is while on it (m) */
const LADDER_STAND = 0.38;
/** climbing speed on a ladder (m/s); down is a little quicker */
const LADDER_SPEED = 0.9;
/** horizontal speed cap on stair treads and landings (m/s): a brisk run up, not a sprint */
const STAIR_PACE = 3.6;
/** on a ladder this long (s) before Space lets go or S turns you round: the press that grabbed it is not a let-go */
const LADDER_GRIP = 0.25;
/** Space lets go of a ladder only this close above its foot (m): a hop down, not a fall */
const LADDER_DROP = 1.6;

const SH: ClimbShape[] = [];
let shN = 0;
const R4 = [0, 0, 0, 0];
const POS: Vec3 = { x: 0, y: 0, z: 0 };

const VH: Record<string, [number, number]> = {
  car: [1.45, CK.car],
  taxi: [1.5, CK.car],
  van: [2.0, CK.van],
  pickup: [1.85, CK.pickup],
  police: [2.05, CK.van],
  snowmobile: [1.0, CK.plain],
  snowcat: [3.0, CK.bus],
};

function drive(s: SimState): DriveState | undefined {
  return (s as SimState & { drive?: DriveState }).drive;
}

/** Everything climbable within r of (x, z): world + sim vehicles + extras. */
function gather(s: SimState, w: SimWorld, x: number, z: number, r: number): number {
  shN = w.climbShapes ? w.climbShapes(x, z, r, SH) : 0;
  const d = drive(s);
  const p = s.player;
  const put = (id: number, vx: number, vy: number, vz: number, yaw: number, kind: string, cop = false): void => {
    const hk = VH[kind];
    const sp = VEHICLE_SPECS[kind as keyof typeof VEHICLE_SPECS];
    if (!hk || !sp) return;
    if (Math.abs(vx - x) > r + sp.len || Math.abs(vz - z) > r + sp.len) return;
    const o = (SH[shN] ??= { id: -1, x: 0, z: 0, c: 1, s: 0, hw: 0, hd: 0, circle: false, base: 0, h: 0, ck: 0 });
    shN++;
    o.id = id;
    o.x = vx;
    o.z = vz;
    o.c = Math.cos(yaw);
    o.s = Math.sin(yaw);
    o.hw = sp.wid / 2;
    o.hd = sp.len / 2;
    o.circle = false;
    o.base = vy;
    o.h = hk[0];
    o.ck = hk[1];
    o.poly = null;
    o.pitch = 0;
    o.rise = 0;
    o.slick = 0;
    o.cop = cop || kind === "police";
    o.grid = null;
  };
  if (d) {
    for (const q of d.vehicles) {
      if (p.mode === "drive" && q.id === d.current) continue;
      if (q.flip && !q.flip.rest) continue;
      put(q.id, q.x, Number.isFinite(q.y) ? q.y : w.heightAt(q.x, q.z), q.z, q.yaw, q.kind);
    }
    const pc = d.police as { x?: number; z?: number; yaw?: number } | null | undefined;
    if (pc && typeof pc.x === "number" && typeof pc.z === "number" && typeof pc.yaw === "number")
      put(99999, pc.x, w.heightAt(pc.x, pc.z), pc.z, pc.yaw, "police", true);
  }
  for (let i = 0; i < climbExtra.n; i++) {
    const e = climbExtra.list[i];
    if (Math.abs(e.x - x) > r + 8 || Math.abs(e.z - z) > r + 8) continue;
    const o = (SH[shN] ??= { id: -1, x: 0, z: 0, c: 1, s: 0, hw: 0, hd: 0, circle: false, base: 0, h: 0, ck: 0 });
    shN++;
    o.grid = null;
    Object.assign(o, e);
    o.poly = null;
  }
  return shN;
}

function findShape(s: SimState, w: SimWorld, id: number): ClimbShape | null {
  const p = s.player;
  const n = gather(s, w, p.x, p.z, 6);
  for (let i = 0; i < n; i++) if (SH[i].id === id) return SH[i];
  return null;
}

interface Hit {
  d: number;
  depth: number;
  top: number;
  nx: number;
  nz: number;
  hx: number;
  hz: number;
  id: number;
  slick: number;
  sh: ClimbShape | null;
}
const HIT: Hit = { d: 0, depth: 0, top: 0, nx: 0, nz: 0, hx: 0, hz: 0, id: -1, slick: 0, sh: null };

/** The nearest climbable face ahead (dir unit) within maxD whose top is above a step. */
function probe(s: SimState, w: SimWorld, dx: number, dz: number, maxD: number): Hit | null {
  const p = s.player;
  const n = gather(s, w, p.x, p.z, maxD + 1.5);
  let best: Hit | null = null;
  for (let i = 0; i < n; i++) {
    const sh = SH[i];
    if (sh.ck === CK.stair) continue; // walked up, not climbed
    if (onShape(sh, p.x, p.z, 0)) continue; // standing on / in it
    if (!rayShape(sh, p.x, p.z, dx, dz, R4) || R4[0] > maxD) continue;
    if (best && R4[0] >= best.d) continue;
    const hx = p.x + dx * R4[0],
      hz = p.z + dz * R4[0];
    const depth = R4[1] - R4[0];
    let top = surfaceAt(sh, hx + dx * Math.min(0.3, depth * 0.5), hz + dz * Math.min(0.3, depth * 0.5), 0.05);
    if (sh.ck === CK.wall) top = p.y + 9; // not climbable: only ever a slap
    if (!Number.isFinite(top) || top - p.y <= STEP) continue;
    best = HIT;
    HIT.d = R4[0];
    HIT.depth = depth;
    HIT.top = top;
    HIT.nx = R4[2];
    HIT.nz = R4[3];
    HIT.hx = hx;
    HIT.hz = hz;
    HIT.id = sh.id;
    HIT.slick = sh.slick ?? 0;
    HIT.sh = sh;
  }
  if (best) return best;
  // a big snowbank face (sim/snowBank.ts): the bank field is the shape
  if (w.snowBankAt) {
    for (let d = 0.35; d <= maxD + 0.3; d += 0.25) {
      const x = p.x + dx * d,
        z = p.z + dz * d;
      const top = w.heightAt(x, z) + bankSupport(bankAt(w, x, z));
      if (top - p.y > 0.72 && top - p.y < LEAP_MAX) {
        HIT.d = Math.max(0, d - 0.3);
        HIT.depth = 3;
        HIT.top = top;
        HIT.nx = -dx;
        HIT.nz = -dz;
        HIT.hx = p.x + dx * HIT.d;
        HIT.hz = p.z + dz * HIT.d;
        HIT.id = -1;
        HIT.slick = 0.5;
        HIT.sh = null;
        return HIT;
      }
    }
  }
  return null;
}

/** top under (x, z) among the gathered shapes (<= maxY), and which */
function topUnder(x: number, z: number, maxY: number): { y: number; sh: ClimbShape | null } {
  let y = -Infinity,
    best: ClimbShape | null = null;
  for (let i = 0; i < shN; i++) {
    if (SH[i].ck === CK.wall || SH[i].ck === CK.ladder) continue;
    const t = surfaceAt(SH[i], x, z, 0.12);
    if (t > y && t <= maxY) {
      y = t;
      best = SH[i];
    }
  }
  return { y, sh: best };
}

function groundAt(s: SimState, w: SimWorld, x: number, z: number, maxY: number): number {
  const g = w.heightAt(x, z) + bankSupport(bankAt(w, x, z));
  return Math.max(g, topUnder(x, z, maxY).y);
}

function handsFree(s: SimState): boolean {
  return !s.crime?.weapon;
}

function start(s: SimState, k: number, dur: number, x1: number, y1: number, z1: number, h: Hit, extra?: Partial<ClimbAct>): void {
  const p = s.player;
  const drunk = s.stats.intox / 100;
  p.clm = {
    k,
    t: 0,
    dur: dur * (1 + 0.8 * Math.max(0, drunk - 0.2)),
    x0: p.x,
    y0: p.y,
    z0: p.z,
    x1,
    y1,
    z1,
    ey: h.top,
    nx: h.nx,
    nz: h.nz,
    fx: h.hx + h.nx * 0.33,
    fz: h.hz + h.nz * 0.33,
    id: h.id,
    ...extra,
  };
  p.jumpWind = undefined;
  p.yaw = Math.atan2(h.nx, h.nz); // face the thing (forward = -normal)
  p.trip = null;
  s.stats.fun += 0.5;
}

/**
 * Onto a ladder (sh: CK.ladder, its local z axis the wall's outward normal, base + h the roof edge you step off at):
 * up from the foot, or down from the roof edge beside it.
 */
function ladderStart(s: SimState, w: SimWorld, sh: ClimbShape, up: boolean): void {
  const p = s.player;
  const nx = sh.s,
    nz = sh.c;
  const fx = sh.x + nx * LADDER_STAND,
    fz = sh.z + nz * LADDER_STAND;
  const top = sh.base + sh.h;
  const y1 = up ? Math.max(p.y, top - 0.9) : w.heightAt(fx, fz);
  const dur = 0.35 + Math.abs(y1 - p.y) / (up ? LADDER_SPEED : LADDER_SPEED * 1.25);
  const drunk = s.stats.intox / 100;
  p.clm = {
    k: CA.ladder,
    t: 0,
    dur: dur * (1 + 0.8 * Math.max(0, drunk - 0.2)),
    x0: p.x,
    y0: p.y,
    z0: p.z,
    x1: fx,
    y1,
    z1: fz,
    ey: top,
    fx,
    fz,
    nx,
    nz,
    id: sh.id,
  };
  p.jumpWind = undefined;
  p.yaw = Math.atan2(nx, nz); // face the wall
  p.trip = null;
  p.vx = p.vz = 0;
  if (!up) p.perch = null;
  s.stats.fun += 0.5;
}

/** Walked off a roof edge right beside a ladder's top: climb down it instead of falling. */
function ladderBelow(s: SimState, w: SimWorld): boolean {
  const p = s.player;
  for (let i = 0; i < shN; i++) {
    const sh = SH[i];
    if (sh.ck !== CK.ladder || Math.abs(sh.base + sh.h - p.y) > 0.9) continue;
    if ((sh.x - p.x) ** 2 + (sh.z - p.z) ** 2 > 1.3 * 1.3) continue;
    ladderStart(s, w, sh, false);
    return true;
  }
  return false;
}

/** Called first thing in stepWalk: runs an act in progress or starts one. True = this tick is handled. */
export function climbStep(s: SimState, inp: SimInput, w: SimWorld, dt: number): boolean {
  const p = s.player;
  if (p.clm) {
    runAct(s, inp, w, dt);
    return true;
  }
  if (inp.speedMul !== undefined || p.pee || p.bench) return false;
  const b = s.brawl;
  if (b && (b.downT > 0 || b.swing)) return false;
  const drunk = s.stats.intox / 100;
  // which way: the keys (camera relative), else where you face
  let dx = -Math.sin(p.yaw),
    dz = -Math.cos(p.yaw);
  const len = Math.hypot(inp.forward, inp.right);
  if (len > 0.1) {
    const f = inp.forward / len,
      r = inp.right / len,
      cy = inp.camYaw;
    dx = -Math.sin(cy) * f + Math.cos(cy) * r;
    dz = -Math.cos(cy) * f - Math.sin(cy) * r;
  }
  const sp = Math.hypot(p.vx, p.vz);
  if (p.grounded) {
    const jump = p.jumpGo !== undefined && !p.jumpWind && !inp.aim;
    const toward = sp > 0.1 ? (p.vx * dx + p.vz * dz) / sp : 0;
    const runVault = inp.run && sp > 4.2 && len > 0.1 && toward > 0.7;
    if (!jump && !runVault) return false;
    const h = probe(s, w, dx, dz, jump ? 0.95 : 0.45 + sp * 0.09);
    if (!h) return false;
    if (-(h.nx * dx + h.nz * dz) < 0.7) return false; // only when heading into it (within ~45°): beside a bench Space is a hop
    if (h.sh?.ck === CK.ladder) {
      if (!jump || !handsFree(s)) return false;
      ladderStart(s, w, h.sh, true);
      return true;
    }
    const rel = h.top - p.y;
    if (rel <= VAULT_MAX) {
      // over it (thin, free behind) or onto it; only with the keys pointing into it (standing still, Space is a hop)
      if (len <= 0.1 && !runVault) return false;
      const land = h.depth + 0.5;
      const lx = h.hx + dx * land,
        lz = h.hz + dz * land;
      const gy = h.sh ? groundAt(s, w, lx, lz, h.top - 0.2) : Infinity;
      POS.x = lx;
      POS.y = gy;
      POS.z = lz;
      // thin enough (a car bonnet is slid across), lower ground and room behind it
      const free = h.sh && h.depth <= (rel <= 1.05 ? 2.1 : 1.15) && gy < h.top - 0.2 && !w.collide(POS, 0.35, gy) && !(w.collideThin?.(POS, 0.35) ?? false);
      if (free) {
        start(s, CA.vault, 0.32 + 0.1 * rel + 0.12 * h.depth, lx, gy, lz, h, {
          sv: Math.max(2.2, Math.min(6.5, sp * 0.85)),
          fail: drunk > 0.45 && rand(s) < (drunk - 0.45) * 0.9,
        });
        return true;
      }
      if (!jump) return false;
      const inn = Math.min(0.45, h.depth * 0.5);
      const ox = h.hx + dx * inn,
        oz = h.hz + dz * inn;
      gather(s, w, ox, oz, 0.5);
      const ty = Math.max(topUnder(ox, oz, h.top + 0.6).y, h.sh ? -Infinity : h.top);
      start(s, CA.onto, 0.45 + 0.3 * rel, ox, Number.isFinite(ty) ? ty : h.top, oz, h, { fail: h.slick > 0.3 && rand(s) < h.slick * 0.25 + drunk * 0.3 });
      return true;
    }
    if (jump && rel <= LEAP_MAX + (inp.run ? 0.15 : 0) && handsFree(s)) {
      const off = 0.33;
      start(s, CA.leap, 0.22 + 0.1 * rel, h.hx + h.nx * off, Math.max(p.y, h.top - HANG), h.hz + h.nz * off, h);
      return true;
    }
    return false; // a normal jump (the air check below may grab or slap)
  }
  // in the air: grab an edge your hands reach, or slap the wall
  if (!handsFree(s)) return false;
  const mvx = sp > 0.5 ? p.vx / sp : dx,
    mvz = sp > 0.5 ? p.vz / sp : dz;
  const h = probe(s, w, mvx, mvz, 0.85) ?? probe(s, w, dx, dz, 0.85);
  if (!h) return false;
  if (h.sh?.ck === CK.ladder) {
    // jumped at a ladder: hands on a rung
    ladderStart(s, w, h.sh, true);
    return true;
  }
  const rel = h.top - p.y;
  if (rel <= VAULT_MAX * 0.8 && p.vy <= 0 && sp > 0.5 && -(h.nx * mvx + h.nz * mvz) > 0.7) {
    // knee height on the way down: a scramble onto it
    const inn = Math.min(0.45, h.depth * 0.5);
    start(s, CA.onto, 0.35, h.hx - h.nx * inn, h.top, h.hz - h.nz * inn, h);
    return true;
  }
  if (rel <= REACH + 0.12) {
    if (rel < 1.0) return false; // feet nearly up there: the landing handles it
    const off = 0.33;
    start(s, CA.leap, 0.12, h.hx + h.nx * off, Math.max(w.heightAt(p.x, p.z), h.top - HANG), h.hz + h.nz * off, h);
    return true;
  }
  if (p.vy < 1.2 && h.d < 0.85 && rel < 40 && p.y - w.heightAt(p.x, p.z) < 1.6) {
    start(s, CA.slap, 9, h.hx + h.nx * 0.3, p.y, h.hz + h.nz * 0.3, h, { vy: Math.min(0, p.vy) });
    return true;
  }
  return false;
}

function ease(u: number): number {
  return u * u * (3 - 2 * u);
}

function end(s: SimState): void {
  const p = s.player;
  p.clm = null;
  p.vy = 0;
}

/** Stand on top at the act's end point. */
function landOnTop(s: SimState, w: SimWorld, a: ClimbAct): void {
  const p = s.player;
  p.x = a.x1;
  p.z = a.z1;
  p.y = a.y1;
  p.vx = p.vz = 0;
  p.grounded = true;
  end(s);
  setPerch(s, w);
}

function setPerch(s: SimState, w: SimWorld): void {
  const p = s.player;
  gather(s, w, p.x, p.z, 1);
  const t = topUnder(p.x, p.z, p.y + 0.3);
  const terrain = w.heightAt(p.x, p.z) + bankSupport(bankAt(w, p.x, p.z));
  if (!t.sh || t.y < terrain + 0.05) {
    p.perch = null;
    return;
  }
  const sh = t.sh;
  if (p.perch && p.perch.id === sh.id && p.perch.air === undefined) return;
  const yaw = Math.atan2(sh.s, sh.c);
  p.perch = {
    id: sh.id,
    px: sh.x,
    pz: sh.z,
    pyaw: yaw,
    vx: 0,
    vz: 0,
    car: sh.ck >= CK.car && sh.ck <= CK.snow,
    roof: sh.ck === CK.building || (sh.h > 1.9 && sh.id !== STAIR_ID),
    cop: !!sh.cop,
    slick: sh.slick ?? 0,
    seen: p.perch?.seen,
  };
}

function runAct(s: SimState, inp: SimInput, w: SimWorld, dt: number): void {
  const p = s.player;
  const a = p.clm!;
  a.t += dt;
  const u = Math.min(1, a.t / a.dur);
  p.speed = 0;
  p.vy = 0;
  p.grounded = false;
  switch (a.k) {
    case CA.vault: {
      const e = ease(u);
      p.x = a.x0 + (a.x1 - a.x0) * e;
      p.z = a.z0 + (a.z1 - a.z0) * e;
      const base = a.y0 + (a.y1 - a.y0) * u;
      const mid = a.y0 + (a.y1 - a.y0) * 0.5;
      p.y = base + Math.max(0, a.ey + 0.08 - mid) * Math.sin(Math.PI * Math.min(1, u * 1.15));
      if (u >= 1) {
        p.y = a.y1;
        p.grounded = true;
        const dx = a.x1 - a.x0,
          dz = a.z1 - a.z0,
          dl = Math.hypot(dx, dz) || 1;
        p.vx = (dx / dl) * (a.sv ?? 2.5);
        p.vz = (dz / dl) * (a.sv ?? 2.5);
        end(s);
        setPerch(s, w);
        if (a.fail) {
          // the trailing foot catches the top: down onto the hands on the far side
          const b = brawlState(s);
          if (b.downT <= 0) {
            b.downT = b.downTotal = 1.5;
            b.downBack = false;
            b.downHands = true;
            p.vx *= 0.5;
            p.vz *= 0.5;
            s.stats.fun += 2;
          }
        }
      }
      return;
    }
    case CA.onto:
    case CA.pull: {
      // hands on the edge: body up to the edge (chest / hips), then a knee over and stand up on top
      const split = a.k === CA.pull ? 0.55 : 0.45;
      const sy = Math.max(a.y0, a.ey - (a.k === CA.pull ? 1.05 : 0.7)); // hips / chest at the edge
      if (u < split) {
        const k = ease(u / split);
        p.x = a.x0 + (a.fx - a.x0) * k;
        p.z = a.z0 + (a.fz - a.z0) * k;
        p.y = a.y0 + (sy - a.y0) * k;
      } else {
        const k = ease((u - split) / (1 - split));
        p.x = a.fx + (a.x1 - a.fx) * k;
        p.z = a.fz + (a.z1 - a.fz) * k;
        p.y = sy + (a.y1 - sy) * Math.min(1, k * 1.4);
      }
      if (u >= 1) {
        if (a.fail) {
          // the snowy / icy edge goes from under your boots: slide back off it
          start(s, CA.slip, 0.5, a.x1 + a.nx * 0.8, a.y1 - 0.4, a.z1 + a.nz * 0.8, { ...HIT, top: a.ey, nx: a.nx, nz: a.nz, id: a.id });
          return;
        }
        landOnTop(s, w, a);
      }
      return;
    }
    case CA.leap: {
      const k = ease(u);
      p.x = a.x0 + (a.x1 - a.x0) * k;
      p.z = a.z0 + (a.z1 - a.z0) * k;
      p.y = a.y0 + (a.y1 - a.y0) * Math.sin((Math.PI / 2) * u) + 0.25 * Math.sin(Math.PI * u);
      if (u >= 1) {
        a.k = CA.hang;
        a.t = 0;
        a.dur = 6.5 * (1 - 0.4 * Math.max(0, s.stats.intox / 100 - 0.3)); // arms give out after this
        a.x0 = a.x1;
        a.y0 = a.y1;
        a.z0 = a.z1;
      }
      return;
    }
    case CA.hang: {
      p.x = a.x0;
      p.z = a.z0;
      p.y = a.y0;
      // forward (towards the wall) or Space: pull up; back: let go
      const len = Math.hypot(inp.forward, inp.right);
      let into = 0;
      if (len > 0.1) {
        const f = inp.forward / len,
          r = inp.right / len,
          cy = inp.camYaw;
        const dx = -Math.sin(cy) * f + Math.cos(cy) * r,
          dz = -Math.cos(cy) * f - Math.sin(cy) * r;
        into = -(dx * a.nx + dz * a.nz);
      }
      if (into > 0.4 || inp.jump) {
        const drunk = s.stats.intox / 100;
        const inn = 0.5;
        const tx = a.x0 - a.nx * (0.33 + inn),
          tz = a.z0 - a.nz * (0.33 + inn);
        gather(s, w, tx, tz, 0.5);
        const on = topUnder(tx, tz, a.ey + 0.8);
        const ty = on.sh ? on.y : groundAt(s, w, tx, tz, a.ey + 0.8); // no shape: a snowbank
        const slick = on.sh ? (on.sh.slick ?? 0) : 0.5;
        const fail = rand(s) < slick * 0.3 + Math.max(0, drunk - 0.35) * 0.5;
        p.clm = {
          k: CA.pull,
          t: 0,
          dur: 0.95 * (1 + 0.9 * Math.max(0, drunk - 0.2)),
          x0: a.x0,
          y0: a.y0,
          z0: a.z0,
          x1: tx,
          y1: ty,
          z1: tz,
          ey: a.ey,
          nx: a.nx,
          nz: a.nz,
          fx: a.x0,
          fz: a.z0,
          id: a.id,
          fail,
        };
        s.stats.fun += 1;
        return;
      }
      if (into < -0.4 || u >= 1) {
        // drop
        p.clm = null;
        p.grounded = false;
        p.vy = 0;
        p.vx = a.nx * 0.8;
        p.vz = a.nz * 0.8;
        p.x += a.nx * 0.08;
        p.z += a.nz * 0.08;
      }
      return;
    }
    case CA.slap: {
      // hands flat on a wall that is too high: slide down it, step back
      a.vy = (a.vy ?? 0) - G * dt;
      p.y += a.vy * dt;
      p.x = a.x1;
      p.z = a.z1;
      const g = w.heightAt(p.x, p.z) + bankSupport(bankAt(w, p.x, p.z));
      gather(s, w, p.x, p.z, 0.6);
      const gy = Math.max(g, topUnder(p.x, p.z, p.y + 0.1).y);
      if (p.y <= gy) {
        p.y = gy;
        p.grounded = true;
        p.vx = a.nx * 1.3;
        p.vz = a.nz * 1.3;
        p.wobble = 0.6;
        p.clm = null;
        s.stats.fun += 1;
        setPerch(s, w);
      }
      return;
    }
    case CA.ladder: {
      const foot = w.heightAt(a.x1, a.z1);
      if (a.t > LADDER_GRIP) {
        // Space near the bottom: let go and drop to the ground
        if (inp.jump && p.y - foot < LADDER_DROP) {
          p.x = a.x1;
          p.z = a.z1;
          p.vx = a.nx * 0.8;
          p.vz = a.nz * 0.8;
          p.perch = null;
          end(s);
          return;
        }
        // back (S) on the way up: climb down from where you are
        if (inp.forward < -0.5 && a.y1 > a.y0 && p.y - foot > 0.05) {
          a.x0 = p.x;
          a.y0 = p.y;
          a.z0 = p.z;
          a.y1 = foot;
          a.t = 0;
          a.dur = ((p.y - foot) / (LADDER_SPEED * 1.25)) * (1 + 0.8 * Math.max(0, s.stats.intox / 100 - 0.2)) + 0.05;
          return;
        }
      }
      // onto the ladder's line in the first moments, then rung by rung
      const k = ease(Math.min(1, u * 4));
      p.x = a.x0 + (a.x1 - a.x0) * k;
      p.z = a.z0 + (a.z1 - a.z0) * k;
      p.y = a.y0 + (a.y1 - a.y0) * u;
      if (u < 1) return;
      if (a.y1 < a.y0 - 0.01 || a.y1 < a.ey - 1.2) {
        // down at the foot
        p.y = a.y1;
        p.grounded = true;
        p.vx = a.nx * 0.6;
        p.vz = a.nz * 0.6;
        p.perch = null;
        end(s);
        return;
      }
      // at the top: over the edge onto the roof (its walkway) behind the ladder
      const tx = a.x1 - a.nx * (LADDER_STAND + 0.75),
        tz = a.z1 - a.nz * (LADDER_STAND + 0.75);
      gather(s, w, tx, tz, 0.5);
      const on = topUnder(tx, tz, a.ey + 0.8);
      p.clm = {
        k: CA.onto,
        t: 0,
        dur: 0.8 * (1 + 0.8 * Math.max(0, s.stats.intox / 100 - 0.2)),
        x0: p.x,
        y0: p.y,
        z0: p.z,
        x1: tx,
        y1: on.sh ? on.y : a.ey,
        z1: tz,
        ey: a.ey,
        nx: a.nx,
        nz: a.nz,
        fx: a.x1 - a.nx * 0.3,
        fz: a.z1 - a.nz * 0.3,
        id: a.id,
      };
      return;
    }
    case CA.slip: {
      const k = ease(u);
      p.x = a.x0 + (a.x1 - a.x0) * k;
      p.z = a.z0 + (a.z1 - a.z0) * k;
      p.y = a.y0 + (a.y1 - a.y0) * k;
      if (u >= 1) {
        p.clm = null;
        p.grounded = false;
        p.vy = 0.5;
        p.vx = a.nx * 2;
        p.vz = a.nz * 2;
        p.perch = { id: a.id, px: 0, pz: 0, pyaw: 0, vx: 0, vz: 0, car: false, roof: false, cop: false, slick: 1, air: a.ey + 1.5 }; // lands as a fall
        s.stats.fun += 3;
      }
      return;
    }
  }
  p.clm = null;
}

/**
 * stepWalk, after the move + collision: the ground under the feet including climbable tops (steps up onto
 * low ones smoothly), walking off an edge (you fall), slippery pitched roofs. Returns the ground height.
 */
export function climbGround(s: SimState, w: SimWorld, ground: number, dt: number): number {
  const p = s.player;
  const n = gather(s, w, p.x, p.z, 0.8);
  if (!n && !p.perch) return ground;
  const t = topUnder(p.x, p.z, p.y + STEP + 0.02);
  if (t.sh && t.y > ground + 0.02) {
    let y = t.y;
    const stair = t.sh.ck === CK.stair;
    // step up, not a pop; a stair's ramp is followed as it is
    if (p.grounded && y > p.y + 0.02 && !stair) y = Math.min(y, p.y + 3.2 * dt);
    if (p.grounded && stair) {
      const sp = Math.hypot(p.vx, p.vz);
      if (sp > STAIR_PACE) {
        p.vx *= STAIR_PACE / sp;
        p.vz *= STAIR_PACE / sp;
      }
    }
    if (p.grounded) {
      if (!p.perch || p.perch.id !== t.sh.id || p.perch.air !== undefined) setPerch(s, w);
      // pitched snowy roof: your feet creep downhill; drunk, they go
      const sl = slopeAt(t.sh, p.x, p.z);
      const slick = t.sh.slick ?? 0;
      if (sl > 0.3 && slick > 0.2) {
        const e = 0.3;
        const gx = surfaceAt(t.sh, p.x + e, p.z, 0.5) - surfaceAt(t.sh, p.x - e, p.z, 0.5);
        const gz = surfaceAt(t.sh, p.x, p.z + e, 0.5) - surfaceAt(t.sh, p.x, p.z - e, 0.5);
        const gl = Math.hypot(gx, gz);
        if (gl > 1e-3 && Number.isFinite(gl)) {
          const drunk = s.stats.intox / 100;
          const a = G * 0.22 * slick * Math.min(1, sl) * (1 + 1.5 * drunk);
          p.vx -= (gx / gl) * a * dt;
          p.vz -= (gz / gl) * a * dt;
          if (drunk > 0.3 && rand(s) < dt * (drunk - 0.3) * slick) {
            p.vx -= (gx / gl) * 2.5;
            p.vz -= (gz / gl) * 2.5;
          }
        }
      }
    }
    return y;
  }
  // nothing under the feet but the ground: off the edge (walked / jumped)?
  if (p.perch && p.perch.air === undefined) {
    if (!p.grounded) p.perch.air = p.y;
    else if (p.mode === "walk" && p.y - ground > 0.35 && ladderBelow(s, w)) return p.y;
    else if (p.y - ground > 0.35) {
      p.grounded = false;
      p.vy = 0;
      p.perch.air = p.y;
    } else p.perch = null;
  }
  return ground;
}

/**
 * stepWalk landing (before vy is zeroed): a fall from a top. Returns true when it knocked you down (stepWalk returns).
 */
export function climbLand(s: SimState, ground: number): boolean {
  const p = s.player;
  const pr = p.perch;
  if (!pr || pr.air === undefined) return false;
  const drop = pr.air - ground;
  p.perch = null;
  const hs = pr.thrown && pr.tvx !== undefined ? Math.hypot(pr.tvx, pr.tvz ?? 0) : Math.hypot(p.vx, p.vz); // thrown: the speed you left it with
  if (pr.thrown && pr.tvx !== undefined) {
    p.vx = pr.tvx;
    p.vz = pr.tvz ?? 0;
  }
  if (drop > 2.6 || (pr.thrown && hs > 3.5) || (pr.slick >= 1 && drop > 1.2)) {
    p.y = ground;
    p.grounded = true;
    crash(s);
    p.crashT = 3.5 + Math.min(3, Math.max(0, drop - 2)) + hs * 0.2;
    s.stats.fun += 3;
    return true;
  }
  if (drop > 1.7) {
    const b = brawlState(s);
    if (b.downT <= 0) {
      b.downT = b.downTotal = 1.0 + drop * 0.2;
      b.downBack = false;
      b.downHands = true;
    }
  }
  return false;
}

/**
 * Mode "crashed" while up on a top (knocked down on a roof / car): lie / slide on it with the normal fall
 * (sim/fall.ts) on the top's surface; slid or shoved off the edge: drop, and the fall starts again where you land.
 * Returns true when it handled the tick (stepCrashed skips its own stepFall).
 */
export function climbCrashed(s: SimState, w: SimWorld, dt: number): boolean {
  const p = s.player;
  const pr = p.perch;
  if (!pr) return false;
  const ground = w.heightAt(p.x, p.z) + bankSupport(bankAt(w, p.x, p.z));
  if (pr.air === undefined) {
    const y0 = p.y;
    if (y0 - ground < 0.3) {
      p.perch = null;
      return false;
    }
    // the fall, with the top as its floor and the top itself not a wall
    const top = (x: number, z: number): number => {
      gather(s, w, x, z, 0.5);
      const t = topUnder(x, z, y0 + STEP + 0.02);
      return t.sh ? t.y : -Infinity;
    };
    const wt: SimWorld = Object.create(w);
    wt.heightAt = (x, z) => Math.max(w.heightAt(x, z), top(x, z));
    wt.collide = (pos, r) => w.collide(pos, r, y0);
    stepFall(s, wt, dt);
    const g = w.heightAt(p.x, p.z) + bankSupport(bankAt(w, p.x, p.z));
    if (top(p.x, p.z) > g + 0.3) return true; // still on it
    // off the edge (or it drove away): drop from up there
    p.y = y0;
    pr.air = y0;
    p.grounded = false;
    p.vy = Math.min(p.vy, 0);
    return true;
  }
  // airborne off a top, still down: ballistic until the ground, then a fresh fall (sim/fall.ts) from the landing
  p.vy -= G * dt;
  p.x += p.vx * dt;
  p.z += p.vz * dt;
  p.y += p.vy * dt;
  POS.x = p.x;
  POS.y = p.y;
  POS.z = p.z;
  if (w.collide(POS, 0.35, p.y)) {
    p.x = POS.x;
    p.z = POS.z;
  }
  const g = w.heightAt(p.x, p.z) + bankSupport(bankAt(w, p.x, p.z));
  if (p.y > g) return true;
  const drop = pr.air - g;
  p.y = g;
  p.vy = 0;
  p.grounded = true;
  p.perch = null;
  p.fall = null;
  p.crashT = Math.max(p.crashT, 3.5 + Math.min(3, Math.max(0, drop - 1)));
  return false; // the landing tick runs the normal fall
}

/** After the drive tick: carry the player along with a moving top (or the act on its side), throw them off when it gets wild. */
export function tickClimb(s: SimState, w: SimWorld, dt: number): void {
  const p = s.player;
  if (p.mode !== "walk" && p.mode !== "ski") {
    if (p.clm) p.clm = null;
    if (p.perch && p.mode !== "crashed") p.perch = null;
    return;
  }
  const tp = p.perch;
  if (tp && tp.thrown && tp.air !== undefined && !p.grounded && tp.tvx !== undefined) {
    p.vx = tp.tvx; // flying off it: the momentum carries you, the walk's air control does not
    p.vz = tp.tvz ?? 0;
  }
  const id = p.clm ? p.clm.id : p.perch && p.perch.air === undefined ? p.perch.id : -1;
  if (id < 0) return;
  const sh = findShape(s, w, id);
  const pr = p.perch;
  if (!sh) {
    // it drove off / despawned under you
    if (pr && !p.clm) {
      p.grounded = false;
      pr.air = p.y;
    }
    return;
  }
  const yaw = Math.atan2(sh.s, sh.c);
  // the act keeps its own last pose in a perch-like record
  const ref = pr && pr.id === id && pr.air === undefined ? pr : null;
  const last = ref ?? (CARRY.id === id ? CARRY : null);
  if (!last) {
    CARRY.id = id;
    CARRY.px = sh.x;
    CARRY.pz = sh.z;
    CARRY.pyaw = yaw;
    return;
  }
  const dyaw = yaw - last.pyaw;
  const mx = sh.x - last.px,
    mz = sh.z - last.pz;
  if (Math.abs(mx) + Math.abs(mz) > 8) {
    last.px = sh.x;
    last.pz = sh.z;
    last.pyaw = yaw;
    return;
  }
  const move = (x: number, z: number): [number, number] => {
    const rx = x - last.px,
      rz = z - last.pz;
    const c = Math.cos(dyaw),
      sn = Math.sin(dyaw);
    // rotation about +y by dyaw (yaw convention: rotation.y)
    return [sh.x + rx * c + rz * sn, sh.z - rx * sn + rz * c];
  };
  if (mx !== 0 || mz !== 0 || dyaw !== 0) {
    [p.x, p.z] = move(p.x, p.z);
    p.yaw += dyaw;
    const a = p.clm;
    if (a) {
      [a.x0, a.z0] = move(a.x0, a.z0);
      [a.x1, a.z1] = move(a.x1, a.z1);
      [a.fx, a.fz] = move(a.fx, a.fz);
      const c = Math.cos(dyaw),
        sn = Math.sin(dyaw);
      const nx = a.nx * c + a.nz * sn,
        nz = -a.nx * sn + a.nz * c;
      a.nx = nx;
      a.nz = nz;
    }
  }
  const vx = dt > 0 ? mx / dt : 0,
    vz = dt > 0 ? mz / dt : 0;
  const acc = dt > 0 ? Math.hypot(vx - last.vx, vz - last.vz) / dt : 0;
  last.px = sh.x;
  last.pz = sh.z;
  last.pyaw = yaw;
  const spd = Math.hypot(vx, vz);
  // standing on a moving car: hard braking / swerving / speed throws you off
  if (ref && !p.clm && p.grounded && (acc > 7 || (spd > 7 && rand(s) < dt * 0.35 * (spd - 7)) || (Math.abs(dyaw) / Math.max(dt, 1e-3)) * spd > 9)) {
    p.grounded = false;
    p.vy = 1.6;
    p.vx = last.vx + (rand(s) - 0.5) * 2;
    p.vz = last.vz + (rand(s) - 0.5) * 2;
    ref.air = p.y;
    ref.thrown = true;
    ref.tvx = p.vx;
    ref.tvz = p.vz;
  }
  last.vx = vx;
  last.vz = vz;
}
const CARRY = { id: -2, px: 0, pz: 0, pyaw: 0, vx: 0, vz: 0 };

/** Up on something or mid-climb: render-side push-outs (NPC bodies, vans, cars, traffic) leave you alone. */
export function climbBusy(s: SimState): boolean {
  const p = s.player;
  return (p.mode === "walk" || p.mode === "ski") && (!!p.clm || (!!p.perch && p.perch.air === undefined));
}

/** The player is holding a wall ladder: movement controls climb, while unrelated actions wait. */
export function ladderClimbing(s: SimState): boolean {
  return s.player.clm?.k === CA.ladder;
}

/** Feet above this vehicle's lowest top (a push-out from its box must not shove you off its roof). */
export function aboveVehicle(s: SimState, vy: number, kind: string): boolean {
  const p = s.player;
  if (p.mode !== "walk" && p.mode !== "ski" && p.mode !== "crashed") return false; // feet up there (perched, skiing, jumped / lying on it)
  const h = VH[kind];
  const lo = h ? (h[1] === CK.car ? h[0] * 0.66 : h[1] === CK.van || h[1] === CK.pickup ? 1.05 : h[0]) : 1;
  return p.y >= vy + lo - STEP;
}

/** (climb) an officer saw you up there (render glue, src/player/climb.ts): a little heat, once per top */
export function applyClimbCommand(s: SimState, _c: ClimbCommand): void {
  const pr = s.player.perch;
  if (!pr || pr.seen || pr.air !== undefined) return;
  pr.seen = true;
  addHeat(s, pr.cop ? 8 : pr.car ? 4 : 3, pr.cop ? "dancing on a poliisi van" : pr.car ? "climbing on someone's car" : "climbing on a roof");
}
