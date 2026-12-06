/** Third-person orbit camera with drunk sway. */
import { prefs } from "../ui/prefs"; // (settings)
import { SKIFUN_ENABLED } from "../flags";
import * as THREE from "three";
import type { PlayerState } from "../sim";

const _eye = new THREE.Vector3(); // (shoot)

export class CameraRig {
  yaw = 0;
  pitch = 0.3;
  dist = 6;
  private idle = 0;
  private target = new THREE.Vector3();
  /** look-at height above the player's feet, eased (drops smoothly when you fall over) */
  private lookH = 1.5;
  private pos = new THREE.Vector3();
  private initialised = false;
  /** eased unobstructed camera distance (snaps in, eases out) */
  private freeDist = NaN;

  /** (guns, src/player/guns.ts) 0..1 aiming down the sights: over-the-shoulder, closer, narrower FOV */
  aim = 0;
  /** (shoot) FOV multiplier at aim 1 (the gun sets it: rifle 0.75, pistol 0.85) */
  aimFov = 0.72;
  /** (shoot) which shoulder: 1 = right, -1 = left (middle mouse swaps; eased) */
  side = 1;
  private sideK = 1;
  /** (shoot) the shoulder offset actually used after the wall test (m, + = right) */
  shoulder = 0;
  /** (shoot) 1 = a gun is drawn (set by src/player/guns.ts only): the hip view sits a little over the shoulder, so the
   * reticle is not on your own head; eased here */
  gunOut = 0;
  private gunK = 0;
  /** (shoot) 0..1 the rifle scope is up (eased by src/player/guns.ts): first person from the eye, FOV / scopeMag */
  scope = 0;
  scopeMag = 4;
  private fovBase = 0;
  /** (molkky) a point to look towards (e.g. the pins): the camera rises over the right shoulder and
   * aims between the player and it, so the body doesn't hide the target; null = normal follow */
  focus: THREE.Vector3 | null = null;
  private focusK = 0;
  // (skifun) downhill speed feel: eased speed factor, lead into turns, carve roll, landing dip, FOV widening
  private spdK = 0;
  private lead = 0;
  private roll = 0;
  private dip = 0;
  private dipV = 0;
  private airVy = 0;
  private airT = 0;
  private fovAdd = 0;
  private fovSet = 0;

  constructor(private camera: THREE.PerspectiveCamera) {}

  snap(): void {
    this.initialised = false;
    this.freeDist = NaN;
    this.lastX = NaN;
  }

  /** Auto-follow: swing the camera in behind the heading while moving (no mouse needed). */
  autoFollow = true;
  /** set by the interiors module: it feeds follow() with the indoor position instead */
  indoors = false;
  private lastX = NaN;
  private lastZ = 0;
  private moveSpeed = 0;
  follow(heading: number, x: number, z: number, dt: number, always = false): void {
    if (dt > 0 && Number.isFinite(this.lastX)) {
      const v = Math.hypot(x - this.lastX, z - this.lastZ) / dt;
      this.moveSpeed += (Math.min(v, 40) - this.moveSpeed) * Math.min(1, dt * 8);
    }
    this.lastX = x;
    this.lastZ = z;
    if (!this.autoFollow || this.idle < 0.8 || dt <= 0) return;
    if (!always && this.moveSpeed < 0.8) return;
    let d = heading - this.yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    // walking back towards the camera: don't spin around
    if (!always && Math.abs(d) > 2.2) return;
    const rate = always ? 2 : 1.2 + Math.min(this.moveSpeed, 15) * 0.12;
    this.yaw += d * Math.min(1, dt * rate);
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
    blocked?: (x: number, z: number, y?: number) => boolean, // (roofcam) y = height of the line of sight there
  ): void {
    const aim = this.aim;
    // (shoot) aiming: look speed scales with the field of view (what moves on screen stays the same), times the
    // "Aim sensitivity" / "Scope sensitivity" settings (was 1 - 0.45 aim); the wheel is the scope's then, not the zoom
    let sm = 1;
    if (aim > 0) {
      const base = this.fovBase || this.camera.fov;
      const ratio = Math.tan((this.camera.fov * Math.PI) / 360) / Math.tan((base * Math.PI) / 360);
      const pref = prefs.aimSens + (prefs.scopeSens - prefs.aimSens) * this.scope;
      sm = 1 + (ratio * pref - 1) * aim;
    }
    this.yaw -= mouse.dx * 0.0025 * sm;
    this.pitch = THREE.MathUtils.clamp(this.pitch + mouse.dy * 0.0022 * sm, -0.25 - aim * 0.5, 1.3);
    if (aim <= 0) this.dist = THREE.MathUtils.clamp(this.dist * (1 + mouse.wheel * 0.12), 2.5, 40);

    this.idle = mouse.dx !== 0 || mouse.dy !== 0 ? 0 : this.idle + dt;
    if (!this.indoors && (p.mode === "walk" || p.mode === "ski" || p.mode === "lift")) this.follow(p.yaw, px, pz, dt, p.mode === "lift");

    let dist = p.mode === "lift" ? Math.max(this.dist, 9) : this.dist;
    // (shoot) the aiming shoulder offset is part of the collision test: shrink it where a wall is closer than that, then
    // march the distance out from the shoulder (was: added after the test, which put the camera inside walls)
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
            // (roofcam) at head height
            shA = Math.sign(shA) * Math.min(Math.abs(shA), Math.max(0, d - 0.1 - 0.3));
            break;
          }
        }
      }
    }
    this.shoulder = shA;
    const ox = px + Math.cos(this.yaw) * shA,
      oz = pz - Math.sin(this.yaw) * shA; // (shoot) where the orbit starts (= the player at aim 0)
    // (skifun) skiing fast: a slightly lower, closer chase (eased, so it breathes with the speed)
    const skiing = SKIFUN_ENABLED && p.mode === "ski" && !p.butt && !this.indoors;
    {
      const u = THREE.MathUtils.clamp(((skiing ? p.speed : 0) - 6) / 15, 0, 1); // ≈ 22 → 76 km/h
      this.spdK += (u * u * (3 - 2 * u) - this.spdK) * (1 - Math.exp(-1.6 * dt));
    }
    const sk = this.spdK;
    const pitch = Math.max(Math.min(this.pitch, 0.1), this.pitch - 0.1 * sk);
    dist *= 1 - 0.14 * sk;
    if (aim > 0) dist += (2.1 - dist) * aim; // (guns) in close over the shoulder
    this.lookH += ((p.mode === "crashed" ? 0.7 : 1.5) - this.lookH) * (1 - Math.exp(-3.5 * dt));
    // Don't put the camera inside a building or behind a hill: march out from the player (~0.35 m
    // steps) and stop just before the first wall, or where the line of sight dips into the terrain.
    {
      const cp0 = Math.cos(pitch);
      const sx = Math.sin(this.yaw) * cp0;
      const sz = Math.cos(this.yaw) * cp0;
      const sy = Math.sin(pitch);
      const y0 = py + this.lookH;
      const steps = Math.min(48, Math.max(6, Math.ceil(dist / 0.35)));
      // where the camera ends up vertically (raised off the ground) -> the actual line of sight
      const camY = Math.max(y0 + sy * dist, heightAt(px + sx * dist, pz + sz * dist) + 0.8);
      const slope = (camY - y0) / dist;
      let free = dist;
      for (let i = 1; i <= steps; i++) {
        const d = (dist * i) / steps;
        const x = ox + sx * d; // (shoot) from the shoulder (= px at aim 0)
        const z = oz + sz * d;
        // (roofcam) tested at the line of sight's height: a car / bus / roof you stand on (or anything else whose top is
        // below the boom) is no wall; was a 2D test, so on a car roof the first step hit the car under your feet -> 0.45 m
        const wall = blocked ? blocked(x, z, y0 + slope * d) : false;
        // terrain: only beyond the first couple of metres (the slope under your own feet doesn't count)
        const hill = d > 2 && d < dist - 0.5 && y0 + slope * d < heightAt(x, z) + 0.25;
        if (wall || hill) {
          free = Math.max(wall ? 0.45 : 1.8, (dist * (i - 1)) / steps - 0.15);
          break;
        }
      }
      // pull in at once, ease back out (no popping in and out as you walk past a corner)
      if (!Number.isFinite(this.freeDist)) this.freeDist = free;
      this.freeDist = free < this.freeDist ? free : this.freeDist + (free - this.freeDist) * (1 - Math.exp(-2.5 * dt));
      dist = Math.min(dist, this.freeDist);
    }
    this.target.set(px, py + this.lookH, pz);
    // (skifun) at speed: look a little further down the slope and lead into the turn
    this.lead += ((skiing ? p.steer : 0) * sk - this.lead) * (1 - Math.exp(-3 * dt));
    if (sk > 0.001 || Math.abs(this.lead) > 0.001) {
      const fx = -Math.sin(p.yaw),
        fz = -Math.cos(p.yaw);
      this.target.x += fx * 2.2 * sk + Math.cos(p.yaw) * this.lead * 1.4;
      this.target.z += fz * 2.2 * sk - Math.sin(p.yaw) * this.lead * 1.4;
      this.target.y -= 0.2 * sk;
    }
    // (molkky) ease in/out of the focus view
    this.focusK += ((this.focus ? 1 : 0) - this.focusK) * (1 - Math.exp(-5 * dt));
    const fk = this.focusK > 0.001 ? this.focusK : 0;
    if (fk && this.focus) {
      this.target.x += (this.focus.x - px) * 0.8 * fk;
      this.target.z += (this.focus.z - pz) * 0.8 * fk;
      this.target.y += (this.focus.y + 0.15 - this.target.y) * 0.85 * fk;
      dist += (3.2 - dist) * fk; // close behind the thrower
    }
    const sh = 1.1 * fk; // sideways over the right shoulder (molkky focus; (shoot) the gun's shoulder is in ox / oz now)
    if (fk) {
      // (molkky) shift the look point sideways with the camera: the thrower sits left of centre, the pins in the middle
      this.target.x += Math.cos(this.yaw) * 1.1 * fk;
      this.target.z -= Math.sin(this.yaw) * 1.1 * fk;
    }
    if (aim > 0 || this.gunK > 0) {
      // (guns) over the shoulder ((shoot) the wall-tested offset, either side)
      this.target.x += ox - px;
      this.target.z += oz - pz;
      this.target.y += 0.1 * aim;
    }
    const cp = Math.cos(pitch);
    let cx = ox + Math.sin(this.yaw) * cp * dist;
    let cz = oz + Math.cos(this.yaw) * cp * dist;
    let cy = this.target.y + Math.sin(pitch) * dist;
    if (fk) cy = Math.max(cy, py + 1.5 + 1.0 * fk); // (molkky) look down at the target from above head height
    const ground = heightAt(cx, cz) + 0.8;
    if (cy < ground) cy = ground;

    // Drunk sway of the camera position
    const d = intox / 100;
    if (d > 0.15 && prefs.shake) {
      // (settings) "Camera sway" off = steady camera
      const a = (d - 0.15) * 1.2;
      cx += Math.sin(time * 0.9) * a;
      cy += Math.sin(time * 1.3 + 1) * a * 0.4;
      cz += Math.cos(time * 0.7) * a;
    }

    if (!this.initialised) {
      this.pos.set(cx, cy, cz);
      this.initialised = true;
    } else {
      // (shoot) aiming: the aim spring (src/player/guns.ts) is the only smoothing (no follow lag drifting the reticle for
      // half a second after aim-in)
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
    // (skifun) landing: the camera dips with the knees (damped spring kicked by the impact speed)
    if (skiing && !p.grounded) {
      this.airT += dt;
      this.airVy = Math.min(this.airVy, p.vy);
    } else {
      if (skiing && this.airT > 0.2) this.dipV -= Math.min(2.4, Math.max(0, -this.airVy - 1) * 0.22);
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
    if (this.scope > 0 && aim > 0) {
      // (shoot) the rifle scope: first person from the eye, looking straight down the yaw / pitch (same line as the
      // shoulder view, so the reticle doesn't jump)
      const k = Math.min(1, this.scope);
      const cp2 = Math.cos(pitch);
      this.camera.position.lerp(_eye.set(px, py + 1.62, pz), k);
      this.target.set(
        this.camera.position.x - Math.sin(this.yaw) * cp2 * 50,
        this.camera.position.y - Math.sin(pitch) * 50,
        this.camera.position.z - Math.cos(this.yaw) * cp2 * 50,
      );
    }
    if (sh > 0) {
      // (guns / molkky) shift sideways: over the right shoulder (not smoothed: no lag when you turn)
      this.camera.position.x += Math.cos(this.yaw) * sh;
      this.camera.position.z -= Math.sin(this.yaw) * sh;
    }
    this.camera.lookAt(this.target);
    // (skifun) carve roll into the turn, plus a fine high-frequency buzz from the snow that grows with speed (rougher
    // off-piste and when skidding); off with the "camera sway" setting
    this.roll += ((skiing && p.grounded ? -p.steer * sk * 0.045 : 0) - this.roll) * (1 - Math.exp(-4 * dt));
    if (Math.abs(this.roll) > 1e-4) this.camera.rotateZ(this.roll);
    if (skiing && p.grounded && sk > 0.01 && prefs.shake) {
      const vx = p.vx,
        vz = p.vz,
        sp = Math.hypot(vx, vz);
      const slip = sp > 1 ? Math.abs(Math.sin(p.yaw) * vz - Math.cos(p.yaw) * vx) / sp : 0;
      const a = 0.0022 * sk * sk * (p.pisteId ? 1 : 1.8) * (1 + 2 * slip);
      this.camera.rotateX(a * (Math.sin(time * 71) * 0.6 + Math.sin(time * 113 + 1.3) * 0.4));
      this.camera.rotateY(a * 0.6 * (Math.sin(time * 89 + 0.7) * 0.6 + Math.sin(time * 131 + 2.1) * 0.4));
    }
    // (guns) narrower field of view while aiming; restored when done
    if (aim > 0.001) {
      if (!this.fovBase) this.fovBase = this.camera.fov - this.fovSet; // (skifun) without the speed widening
      this.fovAdd = this.fovSet = 0;
      let f = this.fovBase * (1 - (1 - this.aimFov) * aim); // (shoot) per gun (was 0.72 for all)
      if (this.scope > 0) {
        // (shoot) scope: magnification against the base FOV, blended in tan space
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
    } else if (SKIFUN_ENABLED) {
      // (skifun) field of view widens gently with speed (+11° at ~75 km/h) on top of the player's FOV setting
      this.fovAdd += (11 * sk - this.fovAdd) * (1 - Math.exp(-2 * dt));
      const add = this.fovAdd > 0.02 ? this.fovAdd : 0;
      if (add !== this.fovSet) {
        this.camera.fov = prefs.fov + add;
        this.camera.updateProjectionMatrix();
        this.fovSet = add;
      }
    }
    if (d > 0.1) {
      const roll = Math.sin(time * 0.6) * 0.6 + Math.sin(time * 1.7) * 0.4;
      this.camera.rotateZ(roll * (d - 0.1) * 0.25);
    }
  }
}
