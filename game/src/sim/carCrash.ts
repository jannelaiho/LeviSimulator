/**
 * Car crashes: zone damage (crumple, bumpers, airbag, cracked glass), collision spin, flying off kickers /
 * crests, rollovers (tumble -> side / roof), pushing it back onto its wheels, and the tow truck
 * ("Hinaus", phone). Plain TS over SimState (no three.js); everything random goes through rand(s).
 *
 * Hooks in sim/vehicle.ts:
 *   registerImpact(s, v, speed, nx?, nz?) -> crashHit()           (every solid hit)
 *   driveVehicle():  if (crashPre(s, v, w, dt)) return;  ...  groundFollow(s, v, w, dt) instead of v.y = heightAt
 *   rollDriverless(): tumbling vehicles are stepped by tickCrash() instead
 *   tickDrive():     tickCrash(s, w, dt)
 *   stepSnow():      if (pushFlipped(s, inp, dt)) return;  (hold E next to a flipped vehicle)
 *   applyDriveCommand: { a: "tow" } -> callTow(s)
 *
 * Render side (src/drive/crash.ts) drains `crashEvents` for sounds, sparks, debris and camera shake.
 */
import { clamp, pick, rand, toast } from "./state";
import { bankAt, vehicleBankRide } from "./snowBank"; // (banks)
import { crash } from "./physics";
import { collideVehicle, driveOf, exitVehicle, VEHICLE_SPECS } from "./vehicle";
import { addHeat as wantedHeat, policeNoise } from "./wanted"; // (policeintel) policeNoise
import type { FlipState, VehicleState } from "./driveTypes";
import type { SimInput, SimState, SimWorld, Vec3 } from "./types";

const G = 9.81;
const QUARTER = Math.PI / 2;

export interface CrashEvent {
  /** vehicle id (-1 = not a sim vehicle) */
  vid: number;
  kind: "hit" | "roll" | "land" | "trip" | "push" | "tow";
  x: number;
  y: number;
  z: number;
  /** contact normal (from the obstacle towards the car) */
  nx: number;
  nz: number;
  /** impact speed m/s */
  speed: number;
  /** 0 front, 1 rear, 2 left, 3 right, 4 roof/underside */
  zone: number;
  bumperOff?: boolean;
  airbag?: boolean;
  glass?: boolean;
}

/** Render-side queue (not saved). Drained by src/drive/crash.ts. */
export const crashEvents: CrashEvent[] = [];
function emit(e: CrashEvent): void {
  if (crashEvents.length > 40) crashEvents.shift();
  crashEvents.push(e);
}

const sled = (v: VehicleState) => v.kind === "snowmobile" || v.kind === "kicksled";
const carLike = (v: VehicleState) => v.kind !== "snowmobile" && v.kind !== "kicksled" && v.kind !== "snowcat";

/** Vehicle masses (kg) for two-way collisions (render side uses these too). */
export const VEHICLE_MASS: Record<string, number> = {
  car: 1400,
  van: 2000,
  taxi: 1600,
  pickup: 1900,
  police: 2300,
  snowmobile: 320,
  kicksled: 90,
  snowcat: 8500,
};

export function isFlipped(v: VehicleState): boolean {
  return !!v.flip && v.flip.rest;
}

/** up-vector y of the body (Euler YXZ: pitch x, roll z) */
const upY = (f: FlipState) => Math.cos(f.roll) * Math.cos(f.pitch);

/** Clear all crash damage (tow / repair / respawn). */
export function repairVehicle(v: VehicleState): void {
  v.damage = 0;
  v.dent = [0, 0, 0, 0];
  v.bumper = [0, 0];
  v.airbag = false;
  v.cracked = false;
  v.flip = null;
  v.air = false;
  v.vy = 0;
  v.spinV = 0;
}

// ---------------------------------------------------------------- hits

const AIRBAG_LINES = [
  "The airbag goes off with a bang. Your face now smells of talcum powder.",
  "Airbag deployed. You're fine. Your pride and the bonnet are not.",
];
const ROLL_LINES = ["The car goes over. Sky, snow, sky, snow…", "Rollover! Everything loose in the car is now on the ceiling. So are you."];

/** Zone damage for a hit of `speed` m/s with contact normal (nx, nz) pointing from the obstacle to the car. */
export function crashHit(s: SimState, v: VehicleState, speed: number, nx: number, nz: number, cx?: number, cz?: number): void {
  if (speed < 2.5 || v.kind === "snowcat") return;
  const fx = -Math.sin(v.yaw),
    fz = -Math.cos(v.yaw);
  const rx = Math.cos(v.yaw),
    rz = -Math.sin(v.yaw);
  // direction from the car towards what it hit; with a contact point (OBB car-on-car), where on the body it was hit
  let hf = -(nx * fx + nz * fz),
    hr = -(nx * rx + nz * rz);
  if (cx !== undefined && cz !== undefined) {
    const sp = VEHICLE_SPECS[v.kind];
    hf = ((cx - v.x) * fx + (cz - v.z) * fz) / (sp.len / 2);
    hr = ((cx - v.x) * rx + (cz - v.z) * rz) / (sp.wid / 2);
  }
  const zone = Math.abs(hf) >= Math.abs(hr) * 0.9 ? (hf > 0 ? 0 : 1) : hr > 0 ? 3 : 2;
  const dent = v.dent ?? (v.dent = [0, 0, 0, 0]);
  dent[zone] = Math.min(1, dent[zone] + speed / 28);
  const bumper = v.bumper ?? (v.bumper = [0, 0]);
  let bumperOff = false;
  if (zone < 2 && carLike(v)) {
    const b = bumper[zone];
    if (b < 2 && (speed > 15 || (b === 1 && speed > 7))) {
      bumper[zone] = 2;
      bumperOff = true;
    } else if (b === 0 && speed > 9) bumper[zone] = 1;
  }
  let airbag = false;
  if (zone === 0 && speed > 8.5 && VEHICLE_SPECS[v.kind].enclosed && !v.airbag) {
    v.airbag = airbag = true;
    s.stats.energy = clamp(s.stats.energy - 4, 0, 100);
    if (driveOf(s).current === v.id) toast(s, pick(s, AIRBAG_LINES), "bad");
  }
  let glass = false;
  if (!v.cracked && VEHICLE_SPECS[v.kind].enclosed && ((zone === 0 && speed > 11) || v.damage >= 60)) v.cracked = glass = true;
  emit({ vid: v.id, kind: "hit", x: v.x, y: v.y, z: v.z, nx, nz, speed, zone, bumperOff, airbag, glass });
  if (speed > 6 && driveOf(s).current === v.id) policeNoise(s, v.x, v.z, 25); // (policeintel) a crunch the whole street hears

  // rollovers: a hard side hit, or a very hard frontal one at an angle
  if (v.flip || v.air) return;
  const side = zone >= 2;
  const angled = Math.abs(hr) > 0.35;
  const chance = side ? clamp((speed - 11) / 8, 0, 0.75) : angled ? clamp((speed - 17) / 12, 0, 0.35) : 0;
  if (chance > 0 && rand(s) < chance) {
    const dir = zone === 3 ? 1 : zone === 2 ? -1 : hr > 0 ? 1 : -1;
    startFlip(s, v, dir * (3.2 + speed * 0.18), 0);
  }
}

/** Start a tumble (roll rate vr, pitch rate vp, rad/s). */
export function startFlip(s: SimState, v: VehicleState, vr: number, vp: number): void {
  if (v.kind === "snowcat") return;
  v.flip = { roll: v.flip?.roll ?? 0, pitch: v.flip?.pitch ?? 0, vr, vp, rest: false, push: 0, q: 0 };
  if (driveOf(s).current === v.id && (Math.abs(vr) > 2 || Math.abs(vp) > 2)) {
    s.stats.fun += 6;
    s.record.crashes++;
    if (carLike(v)) toast(s, pick(s, ROLL_LINES), "bad");
  }
}

// ---------------------------------------------------------------- per step (driven vehicle)

/**
 * Top of driveVehicle(): collision spin, flying, tumbling, lying on the roof, tripping in deep snow.
 * Returns true when the crash side moved the vehicle this step (no driving).
 */
export function crashPre(s: SimState, v: VehicleState, w: SimWorld, dt: number): boolean {
  if (v.spinV) {
    v.yaw += v.spinV * dt;
    v.spinV *= Math.exp(-2.2 * dt);
    if (Math.abs(v.spinV) < 0.03) v.spinV = 0;
  }
  if (v.flip || v.air) {
    stepTumble(s, v, w, dt);
    v.braking = false;
    v.steer *= Math.exp(-4 * dt);
    return true;
  }
  // sliding sideways into deep snow trips a car over (the classic Lapland ditch roll)
  if (carLike(v) && (v.offD ?? 0) > 20 && !w.isOnRoad(v.x, v.z) && !w.pisteAt(v.x, v.z)) {
    const rx = Math.cos(v.yaw),
      rz = -Math.sin(v.yaw);
    const vs = v.vx * rx + v.vz * rz;
    if (Math.abs(vs) > 7.5) {
      emit({ vid: v.id, kind: "trip", x: v.x, y: v.y, z: v.z, nx: -Math.sign(vs) * rx, nz: -Math.sign(vs) * rz, speed: Math.abs(vs), zone: vs > 0 ? 3 : 2 });
      startFlip(s, v, Math.sign(vs) * (2.6 + Math.abs(vs) * 0.25), 0);
      if (driveOf(s).current === v.id) toast(s, "The wheels dig into the deep snow while the car is still going sideways. Over it goes.", "bad");
    }
  }
  return false;
}

/** End of driveVehicle(): follow the ground, or leave it when it drops away faster than gravity (kicker lips, crests). */
export function groundFollow(s: SimState, v: VehicleState, w: SimWorld, dt: number): void {
  const br = vehicleBankRide(v.kind, bankAt(w, v.x, v.z));
  const g = w.heightAt(v.x, v.z) + br; // (banks) up and over snowbanks
  const vy = v.vy ?? 0;
  const hs = Math.hypot(v.vx, v.vz);
  if (br > 0.25 && hs > 6 && v.kind !== "snowcat" && v.kind !== "kicksled") {
    // (banks) cresting a snowbank at speed: it was a ramp. Off you go.
    const ux = v.vx / hs,
      uz = v.vz / hs;
    const ahead = vehicleBankRide(v.kind, bankAt(w, v.x + ux * 0.6, v.z + uz * 0.6));
    if (ahead < br - 0.12) {
      const slope = (br - vehicleBankRide(v.kind, bankAt(w, v.x - ux * 1.2, v.z - uz * 1.2))) / 1.2;
      if (slope > 0.25) {
        v.air = true;
        v.vy = Math.min(5, hs * Math.min(slope, 1.2) * 0.45);
        v.y = g;
        launch(s, v, hs);
        return;
      }
    }
  }
  const yb = v.y + vy * dt - 0.5 * G * dt * dt;
  if (g < yb - 0.12 && hs > 7 && vy > -2 && v.kind !== "snowcat" && v.kind !== "kicksled") {
    v.air = true;
    v.vy = vy - G * dt;
    v.y = yb;
    launch(s, v, hs);
    return;
  }
  let ny = (g - v.y) / dt;
  if (!Number.isFinite(ny) || Math.abs(ny) > 15) ny = 0;
  v.vy = ny;
  v.y = g;
}

function launch(s: SimState, v: VehicleState, hs: number): void {
  const rx = Math.cos(v.yaw),
    rz = -Math.sin(v.yaw);
  const vs = v.vx * rx + v.vz * rz;
  const kmh = hs * 3.6;
  // the front wheels leave the lip first: the nose drops a little in the air
  let vr = 0,
    vp = -0.25 - Math.min(0.4, hs * 0.012);
  const wild = clamp((kmh - 40) / 35, 0, 0.8) + Math.min(0.4, Math.abs(vs) * 0.07) + Math.abs(v.steer) * 0.15;
  if (kmh > 40 && rand(s) < wild) {
    if (Math.abs(vs) > 2 || rand(s) < 0.55) vr = (vs >= 0 ? 1 : -1) * (1.8 + rand(s) * 1.6 + Math.abs(vs) * 0.15);
    else vp = -(1.4 + rand(s) * 1.2);
  }
  v.flip = { roll: 0, pitch: 0, vr, vp, rest: false, push: 0, q: 0 };
  if (driveOf(s).current === v.id) s.stats.fun += 3;
}

const P: Vec3 = { x: 0, y: 0, z: 0 };

/** Flying / tumbling / settling. */
export function stepTumble(s: SimState, v: VehicleState, w: SimWorld, dt: number): void {
  const f = v.flip ?? (v.flip = { roll: 0, pitch: 0, vr: 0, vp: 0, rest: false, push: 0, q: 0 });
  if (f.rest) {
    v.vx = v.vz = v.speed = 0;
    v.y = w.heightAt(v.x, v.z);
    return;
  }
  const fx = -Math.sin(v.yaw),
    fz = -Math.cos(v.yaw);
  if (v.air) {
    v.vy = (v.vy ?? 0) - G * dt;
    v.x += v.vx * dt;
    v.z += v.vz * dt;
    v.y += v.vy * dt;
    f.roll += f.vr * dt;
    f.pitch += f.vp * dt;
    collideVehicle(s, v, w);
    const g = w.heightAt(v.x, v.z);
    if (v.y <= g) land(s, v, f, g);
    v.speed = v.vx * fx + v.vz * fz;
    return;
  }
  // on the ground: sliding on the side / roof bleeds speed fast, on its wheels less
  const up = upY(f);
  const hs = Math.hypot(v.vx, v.vz);
  const dec = (up > 0.7 ? 2.5 : 6.5) * dt;
  const k = hs > dec ? (hs - dec) / hs : 0;
  v.vx *= k;
  v.vz *= k;
  v.x += v.vx * dt;
  v.z += v.vz * dt;
  collideVehicle(s, v, w);
  v.y = w.heightAt(v.x, v.z);
  v.vy = 0;
  v.speed = v.vx * fx + v.vz * fz;
  const hs2 = Math.hypot(v.vx, v.vz);
  // rolling: the roll rate follows the slide (rolling contact), pitch rate dies out on the snow
  if (Math.abs(f.vr) > 0.3) {
    const tgt = Math.sign(f.vr) * Math.min(6.5, Math.max(2.2, hs2 * 0.45));
    f.vr += (tgt - f.vr) * (1 - Math.exp(-2 * dt));
    if (hs2 < 2.5) f.vr *= Math.exp(-1.5 * dt);
  }
  f.vp *= Math.exp(-(Math.abs(f.vp) > 2 ? 0.8 : 2.5) * dt);
  f.roll += f.vr * dt;
  f.pitch += f.vp * dt;
  // each quarter turn: a crunch, roof / pillar damage, glass
  const q = Math.floor(Math.abs(f.roll) / QUARTER + 0.5) + Math.floor(Math.abs(f.pitch) / QUARTER + 0.5);
  if (q > f.q) {
    f.q = q;
    v.damage += sled(v) ? 3 : 6;
    const dent = v.dent ?? (v.dent = [0, 0, 0, 0]);
    const z = Math.abs(f.vr) > Math.abs(f.vp) ? (f.vr > 0 ? 3 : 2) : 0;
    dent[z] = Math.min(1, dent[z] + 0.12);
    let glass = false;
    if (!v.cracked && VEHICLE_SPECS[v.kind].enclosed && q >= 2) v.cracked = glass = true;
    emit({ vid: v.id, kind: "roll", x: v.x, y: v.y, z: v.z, nx: 0, nz: 0, speed: Math.max(3, hs2), zone: 4, glass });
  }
  // nearly back on its wheels and slow: drop onto them
  if (Math.abs(f.vr) < 1.2 && Math.abs(f.vp) < 1.2 && up > 0.85) {
    v.flip = null;
    return;
  }
  // slow: settle onto the nearest face (side / roof / wheels), continuing the way it turns
  if (hs2 < 2.2 && Math.abs(f.vr) < 2.6 && Math.abs(f.vp) < 2.6) {
    const tr =
      (Math.abs(f.vr) > 0.4 ? (f.vr > 0 ? Math.ceil(f.roll / QUARTER - 0.15) : Math.floor(f.roll / QUARTER + 0.15)) : Math.round(f.roll / QUARTER)) * QUARTER;
    const tp = Math.round(f.pitch / Math.PI) * Math.PI;
    const sr = Math.max(1.5, Math.abs(f.vr)) * dt,
      sp = Math.max(1.5, Math.abs(f.vp)) * dt;
    f.roll += clamp(tr - f.roll, -sr, sr);
    f.pitch += clamp(tp - f.pitch, -sp, sp);
    f.vr = Math.sign(tr - f.roll) * Math.min(Math.abs(f.vr), 2.5);
    f.vp = Math.sign(tp - f.pitch) * Math.min(Math.abs(f.vp), 2.5);
    if (Math.abs(tr - f.roll) < 0.01 && Math.abs(tp - f.pitch) < 0.01) {
      f.roll = tr;
      f.pitch = tp;
      f.vr = f.vp = 0;
      const u = upY(f);
      const mine = driveOf(s).current === v.id;
      if (u > 0.7) {
        v.flip = null;
        if (mine) toast(s, "…and it lands back on its wheels. Somehow. The engine is still running.", "good");
      } else {
        f.rest = true;
        v.vx = v.vz = v.speed = 0;
        // keep angles small (render)
        f.roll = Math.atan2(Math.sin(f.roll), Math.cos(f.roll));
        f.pitch = Math.atan2(Math.sin(f.pitch), Math.cos(f.pitch));
        if (mine) {
          toast(
            s,
            u < -0.7
              ? "On the roof. You hang in the seatbelt, upside down, very calm, very Finnish. E to crawl out."
              : "It comes to rest on its side. You climb out through the window like a submarine captain. E to get out.",
            "bad",
          );
        }
      }
    }
  }
}

function land(s: SimState, v: VehicleState, f: FlipState, g: number): void {
  const impact = -(v.vy ?? 0);
  v.y = g;
  v.vy = 0;
  v.air = false;
  const up = upY(f);
  const fx = -Math.sin(v.yaw),
    fz = -Math.cos(v.yaw);
  const hs = Math.hypot(v.vx, v.vz);
  if (up > 0.82 && Math.abs(f.vr) < 2.2 && Math.abs(f.vp) < 2.2) {
    // on its wheels: suspension bottoms out
    v.flip = null;
    if (impact > 4.5) {
      v.damage += (impact - 4.5) * 3.5;
      const dent = v.dent ?? (v.dent = [0, 0, 0, 0]);
      if (f.pitch < -0.2) dent[0] = Math.min(1, dent[0] + (impact - 4.5) * 0.05);
      emit({ vid: v.id, kind: "land", x: v.x, y: v.y, z: v.z, nx: 0, nz: 0, speed: impact, zone: f.pitch < -0.2 ? 0 : 4 });
      if (driveOf(s).current === v.id && impact > 7 && driveOf(s).msgCd <= 0) {
        driveOf(s).msgCd = 6;
        toast(s, "Hard landing. The suspension makes a noise it has never made before.", "bad");
      }
    }
    // the wheels grab: lose some speed
    v.vx *= 0.85;
    v.vz *= 0.85;
    return;
  }
  // nose / side / roof first: it keeps tumbling along the ground
  v.damage += 4 + impact * 2.5;
  const dent = v.dent ?? (v.dent = [0, 0, 0, 0]);
  const zone = Math.abs(Math.sin(f.pitch)) > Math.abs(Math.sin(f.roll)) ? (Math.sin(f.pitch) < 0 ? 0 : 1) : Math.sin(f.roll) > 0 ? 3 : 2;
  dent[zone] = Math.min(1, dent[zone] + 0.1 + impact * 0.03);
  if (zone === 0 && impact > 5 && !v.airbag && VEHICLE_SPECS[v.kind].enclosed) v.airbag = true;
  // landing energy turns into rotation
  if (Math.abs(f.vr) >= Math.abs(f.vp)) f.vr += Math.sign(f.vr || 1) * impact * 0.25;
  else f.vp += Math.sign(f.vp || -1) * impact * 0.2;
  v.vx *= 0.8;
  v.vz *= 0.8;
  emit({ vid: v.id, kind: "land", x: v.x, y: v.y, z: v.z, nx: -fx, nz: -fz, speed: Math.max(impact, hs * 0.4), zone, airbag: v.airbag });
}

// ---------------------------------------------------------------- per step (bookkeeping)

const THROWN = [
  "The snowmobile goes one way, you go the other. You land in a metre of powder.",
  "You are thrown off the sled and plough a long furrow through the snow with your face.",
];

/** Every step from tickDrive(): sleds throw their rider, parked / abandoned vehicles finish tumbling, the tow truck. */
export function tickCrash(s: SimState, w: SimWorld, dt: number): void {
  const d = driveOf(s);
  const p = s.player;
  // a sled that tips over throws its rider (player "crashed" tumble)
  if (p.mode === "drive" && d.current >= 0) {
    const v = d.vehicles.find((q) => q.id === d.current);
    if (v && sled(v) && v.flip && !v.air && (Math.abs(v.flip.vr) > 1 || Math.abs(v.flip.vp) > 1 || upY(v.flip) < 0.8)) {
      const vx = v.vx,
        vz = v.vz,
        vy = v.vy ?? 0;
      exitVehicle(s, v, w);
      v.vx = vx * 0.55;
      v.vz = vz * 0.55;
      v.vy = vy;
      if (Math.abs(v.flip.vr) < 1.5) v.flip.vr = (v.flip.vr >= 0 ? 1 : -1) * 2.5;
      p.x = v.x;
      p.z = v.z;
      p.vx = vx * 0.85;
      p.vz = vz * 0.85;
      p.speed = Math.hypot(p.vx, p.vz);
      crash(s, pick(s, THROWN));
      p.crashT = Math.max(p.crashT, 3.5 + Math.min(2, p.speed * 0.1));
    }
  }
  for (const v of d.vehicles) {
    if (v.id === d.current) continue;
    if ((v.flip && !v.flip.rest) || v.air) {
      v.rolling = false;
      stepTumble(s, v, w, dt);
    }
  }
  const t = d.tow;
  if (t) {
    t.t -= dt;
    const v = d.vehicles.find((q) => q.id === t.id);
    if (!v) d.tow = null;
    else if (t.t <= 0) {
      d.tow = null;
      // far away: Pertti brings it to you
      if (d.current !== v.id && Math.hypot(v.x - p.x, v.z - p.z) > 60 && (p.mode === "walk" || p.mode === "ski")) {
        const rx = Math.cos(p.yaw),
          rz = -Math.sin(p.yaw);
        P.x = p.x + rx * 5;
        P.z = p.z + rz * 5;
        w.collide(P, VEHICLE_SPECS[v.kind].wid / 2 + 0.5);
        v.x = P.x;
        v.z = P.z;
        v.y = w.heightAt(v.x, v.z);
        v.yaw = p.yaw;
      }
      repairVehicle(v);
      v.vx = v.vz = v.speed = 0;
      v.rolling = false;
      emit({ vid: v.id, kind: "tow", x: v.x, y: v.y, z: v.z, nx: 0, nz: 0, speed: 0, zone: 4 });
      toast(
        s,
        `Hinaus-Pertti's tow truck rumbles off. Your ${v.name} is on its wheels, bumpers zip-tied back on, airbag stuffed back in. €${t.fee}. "Älä kerro kenellekään." (Don't tell anyone.)`,
        "good",
      );
    }
  }
}

/** Hold E next to a flipped vehicle: push it back onto its wheels (faster with friends). True = handled (no brushing). */
export function pushFlipped(s: SimState, inp: SimInput, dt: number): boolean {
  const d = driveOf(s);
  const p = s.player;
  d.pushing = -1;
  if (!inp.brush || (p.mode !== "walk" && p.mode !== "ski")) return false;
  let best: VehicleState | null = null;
  let bd = 2.3;
  for (const v of d.vehicles) {
    if (!v.flip?.rest) continue;
    const sp = VEHICLE_SPECS[v.kind];
    const dx = p.x - v.x,
      dz = p.z - v.z;
    const lf = dx * -Math.sin(v.yaw) + dz * -Math.cos(v.yaw);
    const lr = dx * Math.cos(v.yaw) - dz * Math.sin(v.yaw);
    const dist = Math.hypot(Math.max(0, Math.abs(lf) - sp.len / 2), Math.max(0, Math.abs(lr) - sp.wid / 2));
    if (dist < bd) {
      bd = dist;
      best = v;
    }
  }
  if (!best || !best.flip) return false;
  const f = best.flip;
  const roof = upY(f) < -0.5;
  const helpers = Math.max(0, Math.min(6, d.pushHelpers ?? 0));
  const base = sled(best) ? 1.6 : roof ? 7 : 4.5;
  const need = base / (1 + 0.9 * helpers);
  f.push += dt / need;
  d.pushing = best.id;
  if (f.push >= 1) {
    best.flip = null;
    best.damage += sled(best) ? 0 : 2;
    s.stats.fun += 4;
    emit({ vid: best.id, kind: "push", x: best.x, y: best.y, z: best.z, nx: 0, nz: 0, speed: 3, zone: 4 });
    toast(
      s,
      helpers > 0
        ? `"Yksi, kaksi, KOLME!" Together you roll the ${best.name} back onto its wheels. Teamwork.`
        : sled(best)
          ? `You heave the ${best.name} back upright.`
          : `With a lot of grunting you rock the ${best.name} back onto its wheels. It lands with a heavy bounce.`,
      "good",
    );
    d.pushing = -1;
  }
  return true;
}

// ---------------------------------------------------------------- traffic, tow

/** The player's vehicle hit an NPC car (render side detects it). Mild heat: fender bender, worse when fast. */
export function npcCarCrash(s: SimState, kmh: number): void {
  const d = driveOf(s);
  s.stats.fun += 2;
  d.heat = clamp(d.heat + 4 + kmh * 0.12, 0, 100);
  if (kmh > 45) wantedHeat(s, 3, "car crash", true);
  if (d.msgCd <= 0) {
    d.msgCd = 6;
    toast(
      s,
      kmh > 45
        ? "You T-boned a local. The other driver is out of the car and already on the phone to the vakuutusyhtiö (insurance)."
        : pick(s, [
            "Fender bender. The other driver gets out to inspect the damage, slowly, in silence.",
            "Kolari! A small one. Somebody's Saturday just got worse.",
          ]),
      "bad",
    );
  }
}

/** Tow fee for a vehicle. */
export function towFee(v: VehicleState): number {
  return Math.round(45 + Math.min(100, v.damage) * 0.8 + (v.flip ? 40 : 0));
}

/** The vehicle a tow call would fix: the one you're in, else the nearest damaged / flipped one you've used. */
export function towTarget(s: SimState): VehicleState | null {
  const d = driveOf(s);
  const p = s.player;
  const cur = d.current >= 0 ? d.vehicles.find((q) => q.id === d.current) : undefined;
  if (cur && (cur.damage > 1 || cur.flip)) return cur;
  let best: VehicleState | null = null;
  let bd = Infinity;
  for (const v of d.vehicles) {
    if (!(v.damage > 1 || v.flip) || !v.entered) continue;
    const dist = Math.hypot(v.x - p.x, v.z - p.z);
    if (dist < bd) {
      bd = dist;
      best = v;
    }
  }
  return best;
}

/** Phone "Hinaus": Pertti comes (~25 s) and fixes it for a fee. */
export function callTow(s: SimState): void {
  const d = driveOf(s);
  if (d.tow) return toast(s, "Pertti is already on his way. He says ten minutes. He always says ten minutes.", "info");
  const v = towTarget(s);
  if (!v) return toast(s, "Nothing to tow: none of your vehicles is damaged. Yet.", "info");
  const fee = towFee(v);
  if (s.stats.money < fee) return toast(s, `Hinaus-Pertti wants €${fee} up front. You have €${Math.round(s.stats.money)}.`, "bad");
  s.stats.money -= fee;
  d.tow = { id: v.id, t: 25, fee };
  toast(s, `Hinaus-Pertti: "Joo. Ten minutes." (€${fee}) He'll fix your ${v.name} wherever it is${v.flip ? ", wheels down" : ""}.`, "info");
}
