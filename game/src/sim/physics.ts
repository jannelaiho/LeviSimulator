/** Movement for each player mode. Pure functions over SimState; no three.js. */
import { brawlState } from "./brawl";
import { stepFall } from "./fall";
import { CRASH_LINES } from "./items";
import { clamp, pick, quip, rand, toast } from "./state";
import { trickAir, trickLand } from "./tricks";
import type { SimInput, SimState, SimWorld, Vec3 } from "./types";

const G = 9.81;
export const MAX_SKI_SPEED = 30; // m/s ≈ 108 km/h
const N: Vec3 = { x: 0, y: 1, z: 0 };
const POS: Vec3 = { x: 0, y: 0, z: 0 };

function angleDiff(a: number, b: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return d;
}

/** Refresh surface info (piste / road). The adapter caches these, so calling per tick is cheap. */
function sampleSurface(s: SimState, w: SimWorld): void {
  const p = s.player;
  p.pisteId = w.pisteAt(p.x, p.z)?.id ?? null;
  p.onRoad = w.isOnRoad(p.x, p.z);
}

function collide(s: SimState, w: SimWorld, r: number): boolean {
  const p = s.player;
  POS.x = p.x;
  POS.y = p.y;
  POS.z = p.z;
  const hit = w.collide(POS, r);
  p.x = POS.x;
  p.z = POS.z;
  return hit;
}

export function crash(s: SimState, line?: string): void {
  const p = s.player;
  p.mode = "crashed";
  p.crashT = 3.5; // baseline; callers raise it for harder hits (sim/fall.ts reads it as extra severity)
  p.fall = null; // sim/fall.ts starts the slide from the current velocity on the next tick
  p.trip = null;
  p.wobble = 0;
  p.trick = null;
  p.tuck = false;
  p.plough = false;
  s.record.crashes++;
  s.stats.energy = clamp(s.stats.energy - 6, 0, 100);
  s.stats.fun += 3; // it's funny for everyone else
  quip(s, line ?? pick(s, CRASH_LINES), "bad");
}

// ---------------------------------------------------------------- WALK
export function stepWalk(s: SimState, inp: SimInput, w: SimWorld, dt: number): void {
  const p = s.player;
  const st = s.stats;
  const drunk = st.intox / 100;
  sampleSurface(s, w);
  if (p.fall) p.fall = null;

  let tvx = 0;
  let tvz = 0;
  const len = Math.hypot(inp.forward, inp.right);
  if (len > 0.01) {
    const f = inp.forward / len;
    const r = inp.right / len;
    // drunk: walking direction drifts
    const drift = drunk > 0.3 ? (drunk - 0.3) * 0.8 * Math.sin(s.time * 1.7) : 0;
    const cy = inp.camYaw + drift;
    const dx = -Math.sin(cy) * f + Math.cos(cy) * r;
    const dz = -Math.cos(cy) * f - Math.sin(cy) * r;
    let speed = inp.run ? 6.5 : 3.0;
    if (st.energy < 15) speed *= 0.6;
    speed *= 1 - 0.35 * (st.hangover / 100);
    if (!p.onRoad) speed *= 0.8; // knee-deep snow
    // Steep uphill is slow: rise per metre along walking direction
    w.normalAt(p.x, p.z, N);
    const rise = -(N.x * dx + N.z * dz) / Math.max(N.y, 0.2);
    if (rise > 0.3) speed *= clamp(1 - (rise - 0.3) * 1.6, 0.12, 1);
    tvx = dx * speed;
    tvz = dz * speed;
    p.yaw += angleDiff(p.yaw, Math.atan2(-dx, -dz)) * Math.min(1, 10 * dt);
  }
  const k = 1 - Math.exp(-(10 - 6 * drunk) * dt);
  p.vx += (tvx - p.vx) * k;
  p.vz += (tvz - p.vz) * k;

  // Drunk trips: a stumble step or two to catch yourself, and now and then down onto your hands
  if (p.trip) {
    p.trip.t += dt;
    if (p.trip.t >= p.trip.dur) p.trip = null;
  }
  if (p.wobble) p.wobble = Math.max(0, p.wobble - dt);
  if (drunk > 0.35 && !p.trip && rand(s) < dt * (drunk - 0.35) * 0.7) {
    const sp = Math.hypot(p.vx, p.vz);
    // mostly a toe catching: the body pitches the way it was going
    const a = sp > 0.6 ? Math.atan2(p.vz, p.vx) + (rand(s) - 0.5) * 1.2 : rand(s) * Math.PI * 2;
    const down = drunk > 0.6 && rand(s) < (drunk - 0.55) * (inp.run ? 0.9 : 0.5);
    const b = brawlState(s);
    if (down && b.downT <= 0 && b.swing === null) {
      b.downT = b.downTotal = 1.4 + drunk * 1.2;
      b.downBack = false;
      b.downHands = true;
      p.yaw = Math.atan2(-Math.cos(a), -Math.sin(a));
      const v = Math.max(sp, 1.2) * 0.7;
      p.vx = Math.cos(a) * v;
      p.vz = Math.sin(a) * v;
      p.stumbleX = p.stumbleZ = 0;
      if (s.cooldown.stumbleMsg <= 0) {
        toast(s, pick(s, ["Down you go, onto your hands. The snow is very close and very cold.", "Your feet stay, the rest of you leaves. Hands first, luckily.", "You trip over absolutely nothing and end up on all fours."]), "drunk");
        s.cooldown.stumbleMsg = 90;
      }
      return;
    }
    const f = 1.2 + 1.8 * drunk + sp * 0.15;
    p.stumbleX += Math.cos(a) * f;
    p.stumbleZ += Math.sin(a) * f;
    p.trip = { t: 0, dur: 0.5 + 0.35 * drunk, ang: a };
    if (s.cooldown.stumbleMsg <= 0) {
      toast(s, pick(s, ["You trip over absolutely nothing.", "The ground moved. Definitely the ground.", "Whoa! Ice. Invisible, personal ice.", "A couple of quick steps and you catch yourself. Smooth. Ish."]), "drunk");
      s.cooldown.stumbleMsg = 90;
    }
  }
  const decay = Math.exp(-3 * dt);
  p.stumbleX *= decay;
  p.stumbleZ *= decay;

  p.x += (p.vx + p.stumbleX) * dt;
  p.z += (p.vz + p.stumbleZ) * dt;
  collide(s, w, 0.4);
  const ground = w.heightAt(p.x, p.z);
  // Jump on foot (Space). Drunk = lower, wobblier jumps and the odd faceplant on landing.
  if (p.grounded && inp.jump && st.energy > 3) {
    p.vy = 3.8 * (1 - 0.3 * drunk) * (inp.run ? 1.1 : 1);
    p.grounded = false;
    st.energy = clamp(st.energy - 0.3, 0, 100);
  }
  if (!p.grounded) {
    p.vy -= G * dt;
    p.y += p.vy * dt;
    trickAir(s, inp, dt, false);
    if (p.y <= ground) {
      p.y = ground;
      p.vy = 0;
      p.grounded = true;
      const bad = trickLand(s, false);
      if (bad) {
        crash(s, bad);
        return;
      }
      if (drunk > 0.6 && rand(s) < (drunk - 0.6) * 0.5) {
        // landing goes wrong: down onto the hands
        const b = brawlState(s);
        if (b.downT <= 0) {
          b.downT = b.downTotal = 1.6 + drunk;
          b.downBack = false;
          b.downHands = true;
          p.vx *= 0.6;
          p.vz *= 0.6;
        }
        quip(s, pick(s, ["You stick the landing. With your hands. And knees.", "Gravity: 1, You: 0."]), "drunk");
      } else if (drunk > 0.35) p.wobble = 0.5 + drunk * 0.4;
    }
  } else {
    p.y = ground;
    p.vy = 0;
  }
  p.speed = Math.hypot(p.vx, p.vz);
  p.walkPhase += p.speed * dt * 2.4;
  p.tuck = false;
  p.plough = false;
}

// ---------------------------------------------------------------- SKI
export function stepSki(s: SimState, inp0: SimInput, w: SimWorld, dt: number): void {
  const p = s.player;
  // on your butt: no pushing, lazy steering, S = heels in (plough), a lot more drag
  // (W scoots you along with your hands when slow)
  const inp = p.butt ? { ...inp0, forward: inp0.forward > 0 ? (p.speed < 3 ? 0.45 : 0) : inp0.forward, right: inp0.right * 0.55 } : inp0;
  const st = s.stats;
  const drunk = st.intox / 100;
  sampleSurface(s, w);
  if (p.fall) p.fall = null;
  if (p.trip) p.trip = null;
  if (p.wobble) p.wobble = Math.max(0, p.wobble - dt * 0.7);

  // Drunk steering: delayed response + slow wobble
  const rate = 12 * (1 - 0.85 * drunk) + 0.8;
  p.steer += (inp.right - p.steer) * (1 - Math.exp(-rate * dt));
  const wobble = drunk > 0.25 ? (drunk - 0.25) * 1.0 * Math.sin(s.time * 2.1) * Math.sin(s.time * 0.73 + 1) : 0;
  const steer = clamp(p.steer + wobble, -1, 1);

  w.normalAt(p.x, p.z, N);
  let v = Math.hypot(p.vx, p.vy, p.vz);

  // Turn rate: pivot at low speed, radius grows with speed (R = 4 + 0.55 v)
  const t = clamp(v / 5, 0, 1);
  const yawRate = 1.6 * (1 - t) + t * clamp(v / (4 + 0.55 * v), 0.8, 2.0);
  p.yaw -= steer * yawRate * dt * (p.grounded ? 1 : 0.15); // in the air A/D spin you instead (sim/tricks.ts)
  if (p.butt && p.grounded) {
    // no edges on a behind: you swing round to face down the fall line (A/D still nudge you)
    const hs = Math.hypot(N.x, N.z);
    if (hs > 0.03) {
      let d = Math.atan2(-N.x, -N.z) - p.yaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      p.yaw += d * Math.min(1, dt * (0.8 + hs * 6));
    }
  }

  // Ski direction projected on the slope plane
  const fx = -Math.sin(p.yaw);
  const fz = -Math.cos(p.yaw);
  const fn = fx * N.x + fz * N.z;
  let dx = fx - fn * N.x;
  let dy = -fn * N.y;
  let dz = fz - fn * N.z;
  const dl = Math.hypot(dx, dy, dz) || 1;
  dx /= dl;
  dy /= dl;
  dz /= dl;

  p.plough = inp.forward < -0.1;
  // W: double-pole for speed up to ~30 km/h; faster than that you tuck instead
  const poling = inp.forward > 0.1 && !p.butt && p.grounded && v < 8.5;
  p.tuck = inp.forward > 0.1 && !poling && v > 8;

  if (p.grounded) {
    // keep velocity on the surface
    const vn = p.vx * N.x + p.vy * N.y + p.vz * N.z;
    p.vx -= vn * N.x;
    p.vy -= vn * N.y;
    p.vz -= vn * N.z;

    // gravity along the slope
    let ax = G * N.y * N.x;
    let ay = -G + G * N.y * N.y;
    let az = G * N.y * N.z;
    // double-poling: rhythmic strokes (Shift = harder, faster), fading out as you get fast
    if (poling) {
      p.pole = ((p.pole ?? 0) + dt * (inp.run ? 1.75 : 1.3)) % 1;
      const fade = clamp((8.5 - v) / 4, 0, 1);
      const pulse = Math.max(0, Math.sin(p.pole * Math.PI * 2)) * 2.2; // push phase of the stroke
      const push = (inp.run ? 4.6 : 3.4) * fade * pulse + 0.6 * fade; // + a little skating in between
      ax += dx * push;
      ay += dy * push;
      az += dz * push;
    } else p.pole = undefined;
    p.vx += ax * dt;
    p.vy += ay * dt;
    p.vz += az * dt;

    // Carving: edges kill sideways sliding. Aligned skis keep their speed, a sideways skid brakes.
    v = Math.hypot(p.vx, p.vy, p.vz);
    if (v > 0.01) {
      const along = p.vx * dx + p.vy * dy + p.vz * dz;
      const lx = p.vx - along * dx;
      const ly = p.vy - along * dy;
      const lz = p.vz - along * dz;
      const grip = p.pisteId ? 7 : 4.5;
      const keep = Math.exp(-grip * dt);
      p.vx = along * dx + lx * keep;
      p.vy = along * dy + ly * keep;
      p.vz = along * dz + lz * keep;
      const nv = Math.hypot(p.vx, p.vy, p.vz);
      const target = nv + (v - nv) * 0.6 * (Math.abs(along) / v);
      if (nv > 1e-4) {
        const sc = target / nv;
        p.vx *= sc;
        p.vy *= sc;
        p.vz *= sc;
      }
    }

    // Friction (snow type) + air drag, applied to speed magnitude
    v = Math.hypot(p.vx, p.vy, p.vz);
    if (v > 0) {
      let mu = p.pisteId ? 0.035 : p.onRoad ? 0.5 : 0.12;
      if (p.plough) mu += 0.35;
      const drag = p.tuck ? 0.0042 : 0.0058;
      let nvMag = v - (mu * G * N.y + drag * v * v) * dt;
      if (nvMag < 0.05 && (inp.forward <= 0.1 || p.plough) && !(p.butt && !p.plough)) nvMag = 0;
      nvMag = Math.min(Math.max(nvMag, 0), MAX_SKI_SPEED);
      const sc = nvMag / v;
      p.vx *= sc;
      p.vy *= sc;
      p.vz *= sc;
      v = nvMag;
    }

    // Jump
    if (inp.jump) {
      p.vx += N.x * 4.5;
      p.vy += N.y * 4.5;
      p.vz += N.z * 4.5;
      p.grounded = false;
      p.airTime = 0;
    }
  } else {
    p.vy -= G * dt;
    p.airTime += dt;
    trickAir(s, inp, dt, true);
  }

  // Move
  const nx = p.x + p.vx * dt;
  const nz = p.z + p.vz * dt;
  const ny = p.y + p.vy * dt;
  const h = w.heightAt(nx, nz);
  p.x = nx;
  p.z = nz;
  if (p.grounded) {
    // fly off lips when the ground drops away faster than our path
    if (ny > h + 0.4 && v > 9) {
      p.grounded = false;
      p.airTime = 0;
      p.y = ny;
    } else {
      p.y = h;
    }
  } else if (ny <= h) {
    // Landing
    w.normalAt(p.x, p.z, N);
    const vn = p.vx * N.x + p.vy * N.y + p.vz * N.z;
    p.vx -= vn * N.x;
    p.vy -= vn * N.y;
    p.vz -= vn * N.z;
    p.y = h;
    p.grounded = true;
    const bad = trickLand(s, true);
    if (bad) {
      p.airTime = 0;
      crash(s, bad);
    } else if (p.airTime > 0.7) {
      st.fun += p.airTime * 4;
      if (p.airTime > 1.2) quip(s, `Big air! ${p.airTime.toFixed(1)} s`, "good", 20);
    }
    // sketchy (hard, or drunk) landing that you still ride away: arms out, balance wobble
    if (!bad && (vn < -8 || (drunk > 0.45 && p.airTime > 0.5))) p.wobble = clamp(0.35 + Math.max(0, -vn - 8) * 0.08 + drunk * 0.4, 0.3, 1.3);
    if (!bad && (vn < -17 || (vn < -12 && drunk > 0.6))) crash(s, "You landed like a dropped wardrobe. YARD SALE!");
    p.airTime = 0;
  } else {
    p.y = ny;
  }

  // Buildings
  const bx = p.x;
  const bz = p.z;
  if (collide(s, w, 0.4) && p.mode === "ski") {
    // Wall normal = direction we were pushed out. Remove the velocity going into the wall.
    const nx = p.x - bx;
    const nz = p.z - bz;
    const nl = Math.hypot(nx, nz);
    if (nl > 1e-6) {
      const into = -(p.vx * nx + p.vz * nz) / nl;
      if (into > 11) crash(s, "You skied into a building at full speed. The building won. YARD SALE!");
      else if (into > 0) {
        p.vx += (nx / nl) * into;
        p.vz += (nz / nl) * into;
        p.vx *= 0.9;
        p.vz *= 0.9;
      }
    }
  }

  // Drunk on steep slopes → crash
  if (p.mode === "ski" && p.grounded && st.intox > 55 && N.y < 0.94 && v > 6) {
    if (rand(s) < dt * 0.12 * ((st.intox - 55) / 45)) crash(s, "Your skis went left. You went right. Alcohol went everywhere. YARD SALE!");
  }

  if (p.butt) {
    // trousers are not skis: extra drag, and you get up when you've stopped
    const k = Math.exp(-(0.22 + (inp.forward < 0 ? 1.6 : 0)) * dt);
    p.vx *= k;
    p.vz *= k;
    if (p.grounded) {
      const sp = Math.hypot(p.vx, p.vz);
      p.buttStill = sp < 0.4 ? (p.buttStill ?? 0) + dt : 0;
      if (sp > 2.5) p.buttMoved = true;
      if (sp > 6) s.stats.fun += sp * 0.01 * dt;
      // get up once you've slid somewhere and stopped (not while sitting at the top deciding)
      if (p.buttStill > (p.buttMoved ? 1.5 : 12)) {
        p.buttMoved = false;
        p.mode = "walk";
        p.butt = false;
        p.buttStill = 0;
        p.vx = p.vy = p.vz = 0;
      }
    }
  }
  p.speed = Math.hypot(p.vx, p.vy, p.vz);
  s.record.topSpeed = Math.max(s.record.topSpeed, p.speed);
  s.record.distanceSkied += p.speed * dt;
  if (p.speed > 8) st.fun += p.speed * 0.01 * dt; // speed is fun
}

// ---------------------------------------------------------------- CRASHED
export function stepCrashed(s: SimState, w: SimWorld, dt: number): void {
  stepFall(s, w, dt); // slide / tumble with friction, lie, get up (sim/fall.ts)
}

// ---------------------------------------------------------------- LIFT
export function liftSpeed(type: string): number {
  if (type === "gondola" || type === "chair_lift") return 5;
  if (type === "magic_carpet") return 1.5;
  return 3;
}

export function isSurfaceLift(type: string): boolean {
  return type === "t-bar" || type === "platter" || type === "drag_lift" || type === "magic_carpet";
}

export function stepLift(s: SimState, w: SimWorld, dt: number): void {
  const p = s.player;
  const path = p.liftId ? w.liftPath(p.liftId) : null;
  if (!path || path.points.length < 2) {
    p.mode = "walk";
    p.liftId = null;
    return;
  }
  const spd = liftSpeed(path.type);
  p.liftS += spd * dt;
  const pts = path.points;
  if (p.liftS >= path.total) {
    // Drop-off at the top, a few metres beyond the station
    const a = pts[pts.length - 2];
    const b = pts[pts.length - 1];
    const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
    const ux = (b.x - a.x) / l;
    const uz = (b.z - a.z) / l;
    // Find a free spot past the top station (stations / restaurants sit right there)
    let fx = b.x + ux * 6;
    let fz = b.z + uz * 6;
    search: for (const d of [6, 12, 20, 30, 45]) {
      for (const side of [0, 1, -1, 2, -2]) {
        const x = b.x + ux * d - uz * side * 8;
        const z = b.z + uz * d + ux * side * 8;
        POS.x = x;
        POS.y = 0;
        POS.z = z;
        if (!w.collide(POS, 1.5)) {
          fx = x;
          fz = z;
          break search;
        }
      }
    }
    p.x = fx;
    p.z = fz;
    collide(s, w, 0.4);
    p.y = w.heightAt(p.x, p.z);
    // Face down the fall line (or close to it) where nothing is in the way
    w.normalAt(p.x, p.z, N);
    const fall = Math.hypot(N.x, N.z) > 0.02 ? Math.atan2(-N.x, -N.z) : Math.atan2(-ux, -uz);
    p.yaw = fall;
    look: for (const off of [0, 0.5, -0.5, 1, -1, 1.6, -1.6, 2.4, -2.4, Math.PI]) {
      const yaw = fall + off;
      for (let d = 4; d <= 24; d += 5) {
        POS.x = p.x - Math.sin(yaw) * d;
        POS.z = p.z - Math.cos(yaw) * d;
        if (w.collide(POS, 1)) continue look;
      }
      p.yaw = yaw;
      break;
    }
    p.vx = p.vy = p.vz = 0;
    p.grounded = true;
    p.liftId = null;
    p.fastForward = false;
    p.mode = s.stats.hasSkis ? "ski" : "walk";
    if (!s.stats.hasSkis) quip(s, `Top of ${path.name}. You rode up in boots.`, "info");
    return;
  }
  let i = 0;
  while (i < pts.length - 2 && path.cum[i + 1] < p.liftS) i++;
  const a = pts[i];
  const b = pts[i + 1];
  const segLen = path.cum[i + 1] - path.cum[i] || 1;
  const f = clamp((p.liftS - path.cum[i]) / segLen, 0, 1);
  p.x = a.x + (b.x - a.x) * f;
  p.z = a.z + (b.z - a.z) * f;
  const ground = w.heightAt(p.x, p.z);
  if (isSurfaceLift(path.type)) p.y = ground;
  else p.y = Math.max(ground + 0.5, a.y + (b.y - a.y) * f - 2.5);
  p.yaw = Math.atan2(-(b.x - a.x), -(b.z - a.z));
  p.speed = spd;
  p.vx = p.vy = p.vz = 0;
  p.tuck = false;
  p.plough = false;
}

// ---------------------------------------------------------------- INSIDE (walkable interiors)
/** Walking around inside a building: flat floors (with steps), interior walls, drunk drift and stumbles. */
export function stepInside(s: SimState, inp: SimInput, w: SimWorld, dt: number): void {
  const it = s.interior;
  const iw = it ? w.interior?.(it.id) ?? null : null;
  const p = s.player;
  if (!it || !iw) return; // legacy menu-only venue
  const st = s.stats;
  const drunk = st.intox / 100;
  const moving = Math.hypot(inp.forward, inp.right) > 0.01;
  const seat = it.seat >= 0 ? iw.seats[it.seat] : undefined;
  if (seat) {
    if (!moving) {
      it.x = seat.x;
      it.z = seat.z;
      it.y = seat.y;
      it.yaw = seat.yaw;
      p.vx = p.vz = p.speed = 0;
      return;
    }
    // stand up, one step forward
    it.seat = -1;
    it.x -= Math.sin(seat.yaw) * 0.55;
    it.z -= Math.cos(seat.yaw) * 0.55;
  } else it.seat = -1;

  let tvx = 0;
  let tvz = 0;
  if (moving) {
    const len = Math.hypot(inp.forward, inp.right);
    const f = inp.forward / len;
    const r = inp.right / len;
    const drift = drunk > 0.3 ? (drunk - 0.3) * 0.8 * Math.sin(s.time * 1.7) : 0;
    const cy = inp.camYaw + drift;
    const dx = -Math.sin(cy) * f + Math.cos(cy) * r;
    const dz = -Math.cos(cy) * f - Math.sin(cy) * r;
    let speed = inp.run ? 4.6 : 2.4;
    if (st.energy < 15) speed *= 0.6;
    speed *= 1 - 0.35 * (st.hangover / 100);
    tvx = dx * speed;
    tvz = dz * speed;
    it.yaw += angleDiff(it.yaw, Math.atan2(-dx, -dz)) * Math.min(1, 10 * dt);
  }
  const k = 1 - Math.exp(-(12 - 6 * drunk) * dt);
  p.vx += (tvx - p.vx) * k;
  p.vz += (tvz - p.vz) * k;
  if (drunk > 0.4 && rand(s) < dt * (drunk - 0.4) * 0.6) {
    const a = rand(s) * Math.PI * 2;
    p.stumbleX += Math.cos(a) * (1.5 + 2 * drunk);
    p.stumbleZ += Math.sin(a) * (1.5 + 2 * drunk);
    if (s.cooldown.stumbleMsg <= 0) {
      toast(s, pick(s, ["You bump into a table. You apologise to the table.", "The floor is sticky AND moving. Bold combination.", "You do a little stumble-dance. Nobody saw. (Everybody saw.)"]), "drunk");
      s.cooldown.stumbleMsg = 90;
    }
  }
  const decay = Math.exp(-3 * dt);
  p.stumbleX *= decay;
  p.stumbleZ *= decay;
  POS.x = it.x + (p.vx + p.stumbleX) * dt;
  POS.y = it.y;
  POS.z = it.z + (p.vz + p.stumbleZ) * dt;
  iw.collide(POS, 0.3);
  it.x = POS.x;
  it.z = POS.z;
  const fy = iw.floorAt(it.x, it.z);
  it.y += (fy - it.y) * Math.min(1, 18 * dt);
  p.vy = 0;
  p.speed = Math.hypot(p.vx, p.vz);
  p.walkPhase += p.speed * dt * 2.6;
  p.tuck = false;
  p.plough = false;
}
