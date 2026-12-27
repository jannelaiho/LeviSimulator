import { prefs } from "../ui/prefs";
import { calmMotion, swayOn } from "../comfort/motion";
import { OffEaves } from "./offEaves";
import { swayRoom } from "./swayRoom";
import * as THREE from "three";
import { angleDiff } from "../math.ts";
import type { PlayerState } from "../sim";

// At speed on skis the camera drops, closes in and widens, so the slope ahead falls away.
const SPEED_PITCH = 0.16;
const SPEED_CLOSE = 0.2;
const SPEED_FOV = 14;

const BIG_AIR_H = 3;
const BIG_AIR_T = 0.35;
const BIG_AIR_SWING = 0.85;
const BIG_AIR_BACK = 0.35;

/** metres: as near behind the player as the zoom goes */
export const CLOSEST = 2.5;

const _eye = new THREE.Vector3();

const TIGHT_FREE = 1.8;
const TIGHT_PITCH = 0.6;
const SELFIE_TIGHT_PITCH = 1.0;
/** With a wall behind, the view looks on into the street over the player's head, which stays in the lower part of the picture. */
const HEAD_BELOW = 0.42;
const HAT_ABOVE_LOOK = 0.45;
const HAT_LOWEST = 0.85;
const STREET_PITCH = 0.55;
/** The picture cuts away what is nearer than 0.3 m, so any closer than this and the head is gone; any higher and a door's canopy is in the way. */
const HEAD_CLEAR = 1.0;
// Metres a second the camera comes in when something steps between: quicker than a run, so a wall behind you never catches it.
const PULL_IN = 9;
const PULL_IN_FAR = 3;
const LIFT_RATE = 9;
const STEEPEST = 1.5;
const CEILING_GAP = 0.25;
const LOOK_PAST = 3;
const AIM_LEAST = 0.45;
const NO_FACE_PITCH = 1.15;

const LIFT_DIST = 9;
const LIFT_DIST_RATE = 1.5;
/** Getting on or off a lift moves the player several metres in one frame; the camera glides after in this many seconds. */
const GLIDE_S = 1;
const GLIDE_MOST_M = 30;
/** The player is drawn between two ticks, so the move can take one more tick to show in full. */
const MOVE_SHOWN_S = 0.016;
const DUCK_RATE = 14;
const RISE_RATE = 2;
/** A chair hangs this far under its cable, which the camera would rise through on its way out of a station: it passes beside it. */
const CABLE_UP = 2.5;
const CABLE_NEAR = 1.2;
const CABLE_ASIDE = 1;
const ASIDE_RATE = 5;

/** How high the camera goes in a room: with a wall right behind the player it climbs over the head instead of into it. */
export function overHead(eyeY: number, sinPitch: number, dist: number, ceiling: number): number {
  const flat = eyeY + sinPitch * dist;
  if (dist >= HEAD_CLEAR) return flat;
  const back = dist * dist * (1 - sinPitch * sinPitch);
  return Math.max(flat, Math.min(eyeY + Math.sqrt(HEAD_CLEAR * HEAD_CLEAR - back), ceiling - CEILING_GAP));
}

/** How far past the player a room's camera looks: from over the head with a wall behind, it shows the room and not the hat. */
export function pastHead(dist: number): number {
  return Math.max(0, 1 - dist / HEAD_CLEAR) * LOOK_PAST;
}

const LOWEST_PITCH = -0.25;
const FOCUS_DIST = 3.2;
const FOCUS_SIDE = 1.1;
const FOCUS_TURN = 3;
const FOCUS_TURNED = 0.01;
const FOCUS_CUT = 0.3;

export class CameraRig {
  yaw = 0;
  pitch = 0.3;
  dist = 6;
  /** How far the view is lifted above the player's own `pitch`, for a show in the sky. */
  lookUp = 0;
  private idle = 0;
  private target = new THREE.Vector3();
  private lookH = 1.5;
  private pos = new THREE.Vector3();
  private initialised = false;
  private freeDist = NaN;
  private boom = 0;
  private tightK = 0;
  private lift = 0;
  private hitWall = false;
  /** A wall leaves the camera no room but straight above, where no face is in the picture. */
  overHead = false;
  /** Set every frame that the front camera is open: the picture is of the face, not of the street. */
  selfie = false;

  aim = 0;
  aimFov = 0.72;
  side = 1;
  private sideK = 1;
  shoulder = 0;
  gunOut = 0;
  private gunK = 0;
  scope = 0;
  scopeMag = 4;
  private fovBase = 0;
  focus: THREE.Vector3 | null = null;
  focusDist = FOCUS_DIST;
  /** How far to the player's right the camera steps to see `focus` past them; negative is left. Both go back to usual once `focus` is let go. */
  focusSide = FOCUS_SIDE;
  /** Where the view turns while `focus` lasts, moved along by the player's own turns; null once it is there, and the view is all theirs again. */
  focusYaw: number | null = null;
  private turnV = 0;
  private focusK = 0;
  private spdK = 0;
  private lead = 0;
  /** A fall turns the body round at once; the view keeps looking the way the skis went. */
  private aimYaw = 0;
  private roll = 0;
  private dip = 0;
  private dipV = 0;
  private airVy = 0;
  private airT = 0;
  private fovAdd = 0;
  private fovSet = 0;
  private bigK = 0;
  private bigSide = 1;
  private onLift = false;
  private sinceMove = MOVE_SHOWN_S;
  private liftK = 0;
  private duck = 0;
  private glide = 0;
  private aside = 0;
  private readonly glideFrom = new THREE.Vector3();
  private readonly offEaves = new OffEaves();
  private readonly anchor = new THREE.Vector3();

  constructor(private camera: THREE.PerspectiveCamera) {}

  snap(): void {
    this.initialised = false;
    this.freeDist = NaN;
    this.lastX = NaN;
  }

  autoFollow = true;
  indoors = false;
  /** The picture is taken from the player's own eyes, and only `yaw`, `pitch` and `tipsy` are used of this camera. */
  ownEyes = false;
  /** Nothing has taken the camera or the player: no ride, fall, fight, aim or room. `OwnEyes` says so every frame. */
  free = false;
  tipsy = 0;
  private lastX = NaN;
  private lastZ = 0;
  private moveSpeed = 0;
  follow(heading: number, x: number, z: number, dt: number, always = false): void {
    if (dt > 0 && Number.isFinite(this.lastX)) {
      const v = Math.hypot(x - this.lastX, z - this.lastZ) / dt;
      this.moveSpeed += (Math.min(v, 40) - this.moveSpeed) * (1 - Math.exp(-8 * dt));
    }
    this.lastX = x;
    this.lastZ = z;
    if (!this.autoFollow || this.focus || this.idle < 0.8 || dt <= 0) return;
    if (!always && this.moveSpeed < 0.8) return;
    let d = heading - this.yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    // walking back towards the camera: don't spin around
    if (!always && Math.abs(d) > 2.2) return;
    const rate = always ? 2 : 1.2 + Math.min(this.moveSpeed, 15) * 0.12;
    this.yaw += d * (1 - Math.exp(-rate * dt));
  }

  private march(
    ox: number,
    oz: number,
    px: number,
    pz: number,
    oy: number,
    pitch: number,
    dist: number,
    y0: number,
    heightAt: (x: number, z: number) => number,
    blocked?: (x: number, z: number, y?: number) => boolean,
  ): number {
    const cp0 = Math.cos(pitch);
    const sx = Math.sin(oy) * cp0;
    const sz = Math.cos(oy) * cp0;
    const sy = Math.sin(pitch);
    const steps = Math.min(48, Math.max(6, Math.ceil(dist / 0.35)));
    const camY = Math.max(y0 + sy * dist, heightAt(px + sx * dist, pz + sz * dist) + 0.8);
    const slope = (camY - y0) / dist;
    this.hitWall = false;
    for (let i = 1; i <= steps; i++) {
      const d = (dist * i) / steps;
      const x = ox + sx * d;
      const z = oz + sz * d;
      const wall = blocked ? blocked(x, z, y0 + slope * d) : false;
      // terrain: only beyond the first couple of metres (the slope under your own feet doesn't count)
      const hill = d > 2 && d < dist - 0.5 && y0 + slope * d < heightAt(x, z) + 0.25;
      if (wall || hill) {
        this.hitWall = wall;
        return Math.max(wall ? (this.aim > 0 ? AIM_LEAST : 0.1) : 1.8, (dist * (i - 1)) / steps - 0.15);
      }
    }
    return dist;
  }

  update(
    px: number,
    py: number,
    pz: number,
    p: PlayerState,
    mouse: { dx: number; dy: number; wheel: number },
    dt: number,
    time: number,
    intox: number,
    heightAt: (x: number, z: number) => number,
    blocked?: (x: number, z: number, y?: number) => boolean,
    heading = p.yaw,
    clearLogEnds?: (pos: THREE.Vector3) => void,
    slopeUnderCover?: (x: number, y: number, z: number, ux: number, uz: number, reach: number, slope: number) => number,
    clearEaves?: (pos: THREE.Vector3) => void,
  ): void {
    const aim = this.aim;
    this.glideAfter(px, py, pz, p.mode === "lift", dt);
    px = this.anchor.x;
    py = this.anchor.y;
    pz = this.anchor.z;
    this.readMouse(p, heading, px, pz, mouse, dt);
    this.turnToFocus(dt);

    let dist = this.dist + Math.max(0, LIFT_DIST - this.dist) * this.liftK;
    const shA = this.shoulderOffset(px, py, pz, dt, blocked) + this.besideCable(py, dt);
    const ox = px + Math.cos(this.yaw) * shA,
      oz = pz - Math.sin(this.yaw) * shA;
    const skiing = p.mode === "ski" && !p.butt && !this.indoors;
    {
      const u = THREE.MathUtils.clamp(((skiing ? p.speed : 0) - 6) / 15, 0, 1);
      this.spdK += (u * u * (3 - 2 * u) - this.spdK) * (1 - Math.exp(-1.6 * dt));
    }
    const sk = this.spdK;
    let pitch = Math.max(Math.min(this.pitch, 0.1), this.pitch - SPEED_PITCH * sk);
    pitch = Math.max(Math.min(pitch, LOWEST_PITCH), pitch - this.lookUp * (1 - aim));
    dist *= 1 - SPEED_CLOSE * sk;
    if (aim > 0) dist += (2.1 - dist) * aim;
    this.lookH += ((p.mode === "crashed" ? 0.7 : 1.5) - this.lookH) * (1 - Math.exp(-3.5 * dt));
    const big = !calmMotion() && skiing && !p.grounded && aim <= 0 && this.idle > 0.8 && p.airTime > BIG_AIR_T && py - heightAt(px, pz) > BIG_AIR_H;
    if (big && this.bigK < 0.02) this.bigSide = (p.trick?.sv ?? 0) < 0 ? -1 : 1;
    this.bigK += ((big ? 1 : 0) - this.bigK) * (1 - Math.exp(-(big ? 2.2 : 3) * dt));
    if (this.bigK < 1e-3) this.bigK = 0;
    dist *= 1 + BIG_AIR_BACK * this.bigK;
    const oy = this.yaw + BIG_AIR_SWING * this.bigSide * this.bigK;
    pitch = this.duckUnder(px, py, pz, oy, pitch, dist, p.mode === "lift", dt, slopeUnderCover);
    pitch = this.avoidWall(ox, oz, px, py, pz, oy, pitch, dist, dt, heightAt, blocked);
    dist = Math.min(dist, this.boom);
    const fk = this.aimTarget(px, py, pz, ox, oz, p, heading, sk, skiing, dt);
    if (fk && this.focus) dist += (this.focusDist - dist) * fk;
    const sh = this.focusSide * fk;
    const fresh = !this.initialised;
    this.settleCamera(ox, oz, py, pitch, oy, dist, fk, heightAt, intox, time, dt, blocked);
    if (clearLogEnds && aim < 1) {
      clearLogEnds(this.camera.position);
      this.camera.position.lerp(this.pos, aim);
    }
    if (clearEaves) this.offEaves.move(this.camera.position, clearEaves, fresh, dt, 1 - this.aim);
    if (!this.selfie) this.lookPast(oy);
    this.selfie = false;
    this.airDip(p, skiing, dt);
    this.scopeView(px, py, pz, pitch);
    if (sh) {
      this.camera.position.x += Math.cos(this.yaw) * sh;
      this.camera.position.z -= Math.sin(this.yaw) * sh;
    }
    this.camera.lookAt(this.target);
    this.rollAndShake(p, skiing, sk, dt, time);
    this.updateFov(sk, dt);
    const d = intox / 100;
    this.tipsy = d > 0.1 && swayOn() ? (Math.sin(time * 0.6) * 0.6 + Math.sin(time * 1.7) * 0.4) * (d - 0.1) * 0.25 : 0;
    if (this.tipsy !== 0) this.camera.rotateZ(this.tipsy);
  }

  private glideAfter(px: number, py: number, pz: number, onLift: boolean, dt: number): void {
    const moved = onLift !== this.onLift;
    if (moved) this.sinceMove = 0;
    if (this.sinceMove < MOVE_SHOWN_S && this.initialised) {
      this.glideFrom.set(this.anchor.x - px, this.anchor.y - py, this.anchor.z - pz);
      this.glide = this.glideFrom.length() < GLIDE_MOST_M ? 1 : 0;
    }
    if (!this.initialised) this.glide = 0;
    if (!moved) this.sinceMove += dt;
    this.onLift = onLift;
    this.glide = Math.max(0, this.glide - dt / GLIDE_S);
    this.glideFrom.multiplyScalar(1 - this.aim);
    this.anchor.set(px, py, pz).addScaledVector(this.glideFrom, this.glide * this.glide * (3 - 2 * this.glide));
  }

  private besideCable(py: number, dt: number): number {
    const near = this.onLift ? Math.max(0, 1 - Math.abs(this.pos.y - py - CABLE_UP) / CABLE_NEAR) : 0;
    const want = near * Math.min(1, this.duck * 8) * CABLE_ASIDE;
    this.aside += (want - this.aside) * (this.initialised ? 1 - Math.exp(-ASIDE_RATE * dt) : 1);
    if (this.aside < 1e-3) this.aside = 0;
    return this.aside * (1 - this.aim);
  }

  /** Keeps the camera and its view of the player under a lift station's roof and wheel. */
  private duckUnder(
    px: number,
    py: number,
    pz: number,
    oy: number,
    pitch: number,
    dist: number,
    onLift: boolean,
    dt: number,
    slopeUnderCover?: (x: number, y: number, z: number, ux: number, uz: number, reach: number, slope: number) => number,
  ): number {
    const slope = slopeUnderCover?.(px, py + this.lookH, pz, Math.sin(oy), Math.cos(oy), dist + 0.5, Math.tan(pitch)) ?? Infinity;
    const want = Math.max(0, pitch - Math.atan(slope)) * (1 - this.aim);
    const fresh = !this.initialised;
    this.duck += (want - this.duck) * (fresh ? 1 : 1 - Math.exp(-(want > this.duck ? DUCK_RATE : RISE_RATE) * dt));
    if (this.duck < 1e-3) this.duck = 0;
    this.liftK += ((onLift && slope === Infinity ? 1 : 0) - this.liftK) * (fresh ? 1 : 1 - Math.exp(-LIFT_DIST_RATE * dt));
    if (this.liftK < 1e-3) this.liftK = 0;
    return pitch - this.duck;
  }

  private readMouse(p: PlayerState, heading: number, px: number, pz: number, mouse: { dx: number; dy: number; wheel: number }, dt: number): void {
    const aim = this.aim;
    let sm = 1;
    if (aim > 0) {
      const base = this.fovBase || this.camera.fov;
      const ratio = Math.tan((this.camera.fov * Math.PI) / 360) / Math.tan((base * Math.PI) / 360);
      const pref = prefs.aimSens + (prefs.scopeSens - prefs.aimSens) * this.scope;
      sm = 1 + (ratio * pref - 1) * aim;
    }
    const turn = mouse.dx * 0.0025 * sm;
    this.yaw -= turn;
    if (this.focusYaw !== null) this.focusYaw -= turn;
    this.pitch = THREE.MathUtils.clamp(this.pitch + mouse.dy * 0.0022 * sm, LOWEST_PITCH - aim * 0.5, 1.3);
    if (aim <= 0) this.dist = THREE.MathUtils.clamp(this.dist * (1 + mouse.wheel * 0.12), CLOSEST, 40);

    this.idle = mouse.dx !== 0 || mouse.dy !== 0 ? 0 : this.idle + dt;
    if (!this.indoors && ((p.mode === "walk" && !this.ownEyes) || p.mode === "ski" || p.mode === "lift")) this.follow(heading, px, pz, dt, p.mode === "lift");
  }

  private turnToFocus(dt: number): void {
    if (!this.focus) this.focusYaw = null;
    if (this.focusYaw === null) {
      this.turnV = 0;
      return;
    }
    const left = angleDiff(this.yaw, this.focusYaw);
    if (calmMotion()) {
      this.yaw += left;
      this.focusYaw = null;
      if (Math.abs(left) > FOCUS_CUT) this.snap();
      return;
    }
    const h = Math.min(dt, 0.1);
    this.turnV += (FOCUS_TURN * FOCUS_TURN * left - 2 * FOCUS_TURN * this.turnV) * h;
    this.yaw += this.turnV * h;
    if (Math.abs(left) < FOCUS_TURNED && Math.abs(this.turnV) < FOCUS_TURNED) this.focusYaw = null;
  }

  private shoulderOffset(px: number, py: number, pz: number, dt: number, blocked?: (x: number, z: number, y?: number) => boolean): number {
    const aim = this.aim;
    this.sideK += (this.side - this.sideK) * (1 - Math.exp(-dt / 0.05));
    this.gunK += (this.gunOut - this.gunK) * (1 - Math.exp(-dt / 0.12));
    if (this.gunK < 1e-3 && !this.gunOut) this.gunK = 0;
    let shA = 0;
    if (aim > 0 || this.gunK > 0) {
      shA = (0.35 * this.gunK * (1 - aim) + 0.6 * aim) * this.sideK;
      if (blocked && Math.abs(shA) > 1e-3) {
        const rx = Math.cos(this.yaw) * Math.sign(shA),
          rz = -Math.sin(this.yaw) * Math.sign(shA);
        const need = Math.abs(shA) + 0.3;
        for (let d = 0.1; d <= need + 1e-6; d += 0.1) {
          if (blocked(px + rx * d, pz + rz * d, py + this.lookH)) {
            shA = Math.sign(shA) * Math.min(Math.abs(shA), Math.max(0, d - 0.1 - 0.3));
            break;
          }
        }
      }
    }
    this.shoulder = shA;
    return shA;
  }

  private avoidWall(
    ox: number,
    oz: number,
    px: number,
    py: number,
    pz: number,
    oy: number,
    pitchIn: number,
    dist: number,
    dt: number,
    heightAt: (x: number, z: number) => number,
    blocked?: (x: number, z: number, y?: number) => boolean,
  ): number {
    const aim = this.aim;
    let pitch = pitchIn;
    const y0 = py + this.lookH;
    let free = this.march(ox, oz, px, pz, oy, pitch, dist, y0, heightAt, blocked);
    const fresh = !Number.isFinite(this.freeDist);
    const want = this.hitWall && aim <= 0 ? THREE.MathUtils.clamp((TIGHT_FREE - free) / (TIGHT_FREE - 0.45), 0, 1) : 0;
    this.tightK += (want - this.tightK) * (fresh ? 1 : 1 - Math.exp(-(want > this.tightK ? 10 : 2.5) * dt));
    // aiming fires along the camera, so it never tips up
    if (aim > 0 || this.tightK < 1e-3) this.tightK = 0;
    if (this.tightK > 0) {
      pitch = Math.min(1.3, pitch + (this.selfie ? SELFIE_TIGHT_PITCH : TIGHT_PITCH) * this.tightK);
      free = this.march(ox, oz, px, pz, oy, pitch, dist, y0, heightAt, blocked);
    }
    if (fresh) this.freeDist = free;
    if (aim > 0) this.freeDist = Math.max(this.freeDist, Math.min(free, AIM_LEAST));
    if (free >= this.freeDist) this.freeDist += (free - this.freeDist) * (1 - Math.exp(-2.5 * dt));
    else this.freeDist = aim > 0 ? free : Math.max(free, this.freeDist - (PULL_IN + PULL_IN_FAR * this.freeDist) * dt);
    this.boom = this.freeDist;
    const room = Math.min(free, this.freeDist);
    const over = aim <= 0 && room < Math.min(HEAD_CLEAR, dist) ? Math.acos(THREE.MathUtils.clamp((Math.cos(pitch) * room) / HEAD_CLEAR, 0.02, 1)) - pitch : 0;
    this.lift += (Math.max(0, over) - this.lift) * (fresh ? 1 : 1 - Math.exp(-LIFT_RATE * dt));
    if (aim > 0 || this.lift < 1e-3) this.lift = 0;
    if (this.lift > 0) {
      this.boom = Math.max(this.boom, Math.min(HEAD_CLEAR, dist));
      pitch = Math.min(pitch + this.lift, Math.max(pitch, STEEPEST));
    }
    this.overHead = this.tightK > 0 && pitch > NO_FACE_PITCH;
    return pitch;
  }

  private aimTarget(
    px: number,
    py: number,
    pz: number,
    ox: number,
    oz: number,
    p: PlayerState,
    heading: number,
    sk: number,
    skiing: boolean,
    dt: number,
  ): number {
    const aim = this.aim;
    this.target.set(px, py + this.lookH, pz);
    if (skiing) this.aimYaw = heading;
    this.lead += ((skiing ? p.steer : 0) * sk - this.lead) * (1 - Math.exp(-3 * dt));
    if (sk > 0.001 || Math.abs(this.lead) > 0.001) {
      const fx = -Math.sin(this.aimYaw),
        fz = -Math.cos(this.aimYaw);
      this.target.x += fx * 2.2 * sk + Math.cos(this.aimYaw) * this.lead * 1.4;
      this.target.z += fz * 2.2 * sk - Math.sin(this.aimYaw) * this.lead * 1.4;
      this.target.y -= 0.2 * sk;
    }
    this.focusK += ((this.focus ? 1 : 0) - this.focusK) * (1 - Math.exp(-5 * dt));
    const fk = this.focusK > 0.001 ? this.focusK : 0;
    if (!fk) {
      this.focusDist = FOCUS_DIST;
      this.focusSide = FOCUS_SIDE;
    }
    if (fk && this.focus) {
      this.target.x += (this.focus.x - px) * 0.8 * fk;
      this.target.z += (this.focus.z - pz) * 0.8 * fk;
      this.target.y += (this.focus.y + 0.15 - this.target.y) * 0.85 * fk;
    }
    if (fk) {
      this.target.x += Math.cos(this.yaw) * 1.1 * fk;
      this.target.z -= Math.sin(this.yaw) * 1.1 * fk;
    }
    if (aim > 0 || this.gunK > 0) {
      this.target.x += ox - px;
      this.target.z += oz - pz;
      this.target.y += 0.1 * aim;
    }
    return fk;
  }

  private settleCamera(
    ox: number,
    oz: number,
    py: number,
    pitch: number,
    oy: number,
    dist: number,
    fk: number,
    heightAt: (x: number, z: number) => number,
    intox: number,
    time: number,
    dt: number,
    blocked?: (x: number, z: number, y?: number) => boolean,
  ): void {
    const aim = this.aim;
    const cp = Math.cos(pitch);
    let cx = ox + Math.sin(oy) * cp * dist;
    let cz = oz + Math.cos(oy) * cp * dist;
    let cy = this.target.y + Math.sin(pitch) * dist;
    if (fk) cy = Math.max(cy, py + 1.5 + 1.0 * fk);
    const ground = heightAt(cx, cz) + 0.8;
    if (cy < ground) cy = ground;

    const d = intox / 100;
    if (d > 0.15 && swayOn()) {
      const a = (d - 0.15) * 1.2;
      const dx = Math.sin(time * 0.9) * a,
        dz = Math.cos(time * 0.7) * a;
      cy += Math.sin(time * 1.3 + 1) * a * 0.4;
      const k = swayRoom(cx, cz, dx, dz, cy, blocked);
      cx += dx * k;
      cz += dz * k;
    }

    if (!this.initialised) {
      this.pos.set(cx, cy, cz);
      this.initialised = true;
    } else {
      const k = aim > 0 ? 1 : 1 - Math.exp(-12 * dt);
      this.pos.x += (cx - this.pos.x) * k;
      this.pos.y += (cy - this.pos.y) * k;
      this.pos.z += (cz - this.pos.z) * k;
      // the smoothed position must not lag through a wall: never farther out than the free distance
      const lx = this.pos.x - ox,
        lz = this.pos.z - oz;
      const oh = Math.hypot(lx, lz);
      const maxH = Math.cos(pitch) * dist + 0.15;
      if (oh > maxH && oh > 1e-3) {
        this.pos.x = ox + (lx / oh) * maxH;
        this.pos.z = oz + (lz / oh) * maxH;
      }
      const g2 = heightAt(this.pos.x, this.pos.z) + 0.8;
      if (this.pos.y < g2) this.pos.y = g2;
    }
    this.camera.position.copy(this.pos);
  }

  private lookPast(oy: number): void {
    const k = Math.min(1, this.tightK * 1.6 + this.lift * 2);
    const up = this.pos.y - this.target.y;
    if (k <= 0 || up < 0.05) return;
    const back = Math.hypot(this.pos.x - this.target.x, this.pos.z - this.target.z);
    const down = Math.atan2(up, back);
    const hat = Math.atan2(up - HAT_ABOVE_LOOK, back) - Math.atan(HAT_LOWEST * Math.tan((this.camera.fov * Math.PI) / 360));
    const street = Math.max(this.pitch, Math.min(down - HEAD_BELOW, STREET_PITCH), hat, 0.1);
    if (street >= down) return;
    const past = up / Math.tan(down + (street - down) * k) - back;
    this.target.x -= Math.sin(oy) * past;
    this.target.z -= Math.cos(oy) * past;
  }

  private airDip(p: PlayerState, skiing: boolean, dt: number): void {
    if (skiing && !p.grounded) {
      this.airT += dt;
      this.airVy = Math.min(this.airVy, p.vy);
    } else {
      if (skiing && this.airT > 0.2 && !calmMotion()) this.dipV -= Math.min(2.4, Math.max(0, -this.airVy - 1) * 0.22);
      this.airT = 0;
      this.airVy = 0;
    }
    if (this.dip !== 0 || this.dipV !== 0) {
      const h = Math.min(dt, 1 / 30);
      this.dipV += (-196 * this.dip - 16.8 * this.dipV) * h;
      this.dip += this.dipV * h;
      if (Math.abs(this.dip) < 1e-4 && Math.abs(this.dipV) < 1e-3) this.dip = this.dipV = 0;
      this.camera.position.y += this.dip;
      this.target.y += this.dip * 0.6;
    }
  }

  private scopeView(px: number, py: number, pz: number, pitch: number): void {
    const aim = this.aim;
    if (this.scope > 0 && aim > 0) {
      const k = Math.min(1, this.scope);
      const cp2 = Math.cos(pitch);
      this.camera.position.lerp(_eye.set(px, py + 1.62, pz), k);
      this.target.set(
        this.camera.position.x - Math.sin(this.yaw) * cp2 * 50,
        this.camera.position.y - Math.sin(pitch) * 50,
        this.camera.position.z - Math.cos(this.yaw) * cp2 * 50,
      );
    }
  }

  private rollAndShake(p: PlayerState, skiing: boolean, sk: number, dt: number, time: number): void {
    this.roll += ((skiing && p.grounded && !calmMotion() ? -p.steer * sk * 0.045 : 0) - this.roll) * (1 - Math.exp(-4 * dt));
    if (Math.abs(this.roll) > 1e-4) this.camera.rotateZ(this.roll);
    if (skiing && p.grounded && sk > 0.01 && swayOn()) {
      const vx = p.vx,
        vz = p.vz,
        sp = Math.hypot(vx, vz);
      const slip = sp > 1 ? Math.abs(Math.sin(p.yaw) * vz - Math.cos(p.yaw) * vx) / sp : 0;
      const a = 0.0022 * sk * sk * (p.pisteId ? 1 : 1.8) * (1 + 2 * slip);
      this.camera.rotateX(a * (Math.sin(time * 71) * 0.6 + Math.sin(time * 113 + 1.3) * 0.4));
      this.camera.rotateY(a * 0.6 * (Math.sin(time * 89 + 0.7) * 0.6 + Math.sin(time * 131 + 2.1) * 0.4));
    }
  }

  private updateFov(sk: number, dt: number): void {
    const aim = this.aim;
    if (aim > 0.001) {
      if (!this.fovBase) this.fovBase = this.camera.fov - this.fovSet;
      this.fovAdd = this.fovSet = 0;
      let f = this.fovBase * (1 - (1 - this.aimFov) * aim);
      if (this.scope > 0) {
        const tS = Math.tan((f * Math.PI) / 360),
          tZ = Math.tan((this.fovBase * Math.PI) / 360) / this.scopeMag;
        f = (Math.atan(tS + (tZ - tS) * Math.min(1, this.scope)) * 360) / Math.PI;
      }
      if (Math.abs(this.camera.fov - f) > 0.01) {
        this.camera.fov = f;
        this.camera.updateProjectionMatrix();
      }
    } else if (this.fovBase) {
      this.camera.fov = this.fovBase;
      this.camera.updateProjectionMatrix();
      this.fovBase = 0;
    } else {
      this.fovAdd += ((calmMotion() ? 0 : SPEED_FOV * sk) - this.fovAdd) * (1 - Math.exp(-2 * dt));
      const add = this.fovAdd > 0.02 ? this.fovAdd : 0;
      if (add !== this.fovSet) {
        this.camera.fov = prefs.fov + add;
        this.camera.updateProjectionMatrix();
        this.fovSet = add;
      }
    }
  }
}
