/**
 * (season) New Year fireworks: physically simulated shells over the village and the front slope.
 *
 * Physics (SI units, real seconds; 1 game minute = 1 real second):
 *   shell   leaves the mortar at 85–95 m/s, gravity + quadratic drag (k ≈ 0.004 /m), bursts near apogee
 *           (≈ 160–180 m, ≈ 4.5 s after launch). A rising shell leaves a dim gold spark tail.
 *   stars   ejected at 45–70 m/s, quadratic drag k ≈ 0.03 /m (so a peony opens to ≈ 70–100 m across in 1–2 s and
 *           the stars then sink at their ~15 m/s terminal speed), burn 1.6–4.5 s depending on the composition.
 *   light   the burst flash and the burning stars light the snow (two PointLights on high/medium + a hemisphere
 *           tint everywhere), coloured by the shell.
 *   sound   every boom is scheduled with delay = distance / 343 m/s (flash first, bang later). Launch thumps too.
 *
 * Deterministic: shows are generated from the world day + launch index, launches happen at fixed world-minute
 * times, so everyone online sees the same shells at the same moment (a client that joins mid-show catches up by
 * simulating the shells launched in the last few seconds).
 */
import * as THREE from "three";
import { audio } from "../audio";
import { hash01 } from "../npc/rng";
import { quality } from "../render/quality";
import "./fireworksAudio";

const G = 9.81;
const SOUND = 343;

type BurstKind = "peony" | "chrys" | "willow" | "ring" | "palm" | "crossette" | "strobe" | "small";
/** emitter colours (linear, HDR boosted in the shader): strontium red, barium green, copper blue, sodium gold, magnesium white, purple, orange */
const COLS: [number, number, number][] = [
  [1, 0.12, 0.08],
  [0.25, 1, 0.3],
  [0.22, 0.42, 1],
  [1, 0.68, 0.25],
  [1, 0.97, 0.9],
  [0.78, 0.3, 1],
  [1, 0.45, 0.08],
];
const GOLD: [number, number, number] = [1, 0.62, 0.22];

export interface Launch {
  /** world minute (= real seconds) of the launch */
  t: number;
  x: number;
  z: number;
  kind: BurstKind;
  /** shell size 0..2 (height, star count, boom) */
  size: number;
  seed: number;
  /** hand-held rocket (thin whistle, low burst) */
  rocket?: boolean;
}

interface Shell {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  fuse: number;
  age: number;
  l: Launch;
  c1: [number, number, number];
  c2: [number, number, number];
}

const MAXS = { high: 9000, medium: 5000, low: 2200 };
/** Burst log for tests / the report: flash time and the sound delay at the camera. */
export interface BurstLog {
  t: number;
  x: number;
  y: number;
  z: number;
  dist: number;
  delay: number;
  kind: BurstKind;
}

export class FireworksShow {
  readonly group = new THREE.Group();
  private n: number;
  // star / spark pool (SoA)
  private px: Float32Array;
  private py: Float32Array;
  private pz: Float32Array;
  private vx: Float32Array;
  private vy: Float32Array;
  private vz: Float32Array;
  private age: Float32Array;
  private life: Float32Array;
  private drag: Float32Array;
  private cr: Float32Array;
  private cg: Float32Array;
  private cb: Float32Array;
  private sz: Float32Array;
  private fl: Uint8Array;
  private bright: Float32Array;
  private live = 0;
  private shells: Shell[] = [];
  private pts: THREE.Points;
  private lines: THREE.LineSegments;
  private pPos: Float32Array;
  private pCol: Float32Array;
  private pSize: Float32Array;
  private lPos: Float32Array;
  private lCol: Float32Array;
  private mat: THREE.ShaderMaterial;
  private lights: THREE.PointLight[] = [];
  private lightE: number[] = [];
  private lightC: THREE.Color[] = [];
  private lightNext = 0;
  /** hemisphere flash (read by applyFlash after the sky sets its colours) */
  readonly flash = new THREE.Color(0, 0, 0);
  readonly log: BurstLog[] = [];
  private _c = new THREE.Color();

  constructor(
    private heightAt: (x: number, z: number) => number,
    withLights: boolean,
  ) {
    const n = (this.n = MAXS[quality.tier]);
    const f = () => new Float32Array(n);
    this.px = f();
    this.py = f();
    this.pz = f();
    this.vx = f();
    this.vy = f();
    this.vz = f();
    this.age = f();
    this.life = f();
    this.drag = f();
    this.cr = f();
    this.cg = f();
    this.cb = f();
    this.sz = f();
    this.bright = f();
    this.fl = new Uint8Array(n);
    this.pPos = new Float32Array(n * 3);
    this.pCol = new Float32Array(n * 3);
    this.pSize = new Float32Array(n);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(this.pPos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("aCol", new THREE.BufferAttribute(this.pCol, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("aSize", new THREE.BufferAttribute(this.pSize, 1).setUsage(THREE.DynamicDrawUsage));
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 400 } },
      vertexShader: `
        attribute vec3 aCol; attribute float aSize; uniform float uScale; varying vec3 vC;
        void main() {
          vC = aCol;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = clamp(uScale * aSize / max(-mv.z, 1.0), 2.0, 96.0);
        }`,
      fragmentShader: `
        varying vec3 vC;
        void main() {
          float d = length(gl_PointCoord - 0.5) * 2.0;
          float a = exp(-d * d * 4.0) + 0.6 * exp(-d * d * 40.0);
          gl_FragColor = vec4(vC * a, 1.0);
        }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    });
    this.pts = new THREE.Points(g, this.mat);
    this.pts.frustumCulled = false;
    this.pts.renderOrder = 31;
    this.pts.name = "nye-fireworks";
    // motion streaks (the eye's persistence / a camera's shutter): head → tail per star, not on the low tier
    this.lPos = new Float32Array(quality.tier === "low" ? 6 : n * 6);
    this.lCol = new Float32Array(this.lPos.length);
    const lg = new THREE.BufferGeometry();
    lg.setAttribute("position", new THREE.BufferAttribute(this.lPos, 3).setUsage(THREE.DynamicDrawUsage));
    lg.setAttribute("color", new THREE.BufferAttribute(this.lCol, 3).setUsage(THREE.DynamicDrawUsage));
    this.lines = new THREE.LineSegments(
      lg,
      new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }),
    );
    this.lines.frustumCulled = false;
    this.lines.renderOrder = 30;
    this.group.add(this.lines, this.pts);
    if (withLights) {
      for (let i = 0; i < 2; i++) {
        const l = new THREE.PointLight(0xffffff, 0, 1400, 2);
        l.position.set(0, -9999, 0);
        this.lights.push(l);
        this.lightE.push(0);
        this.lightC.push(new THREE.Color());
        this.group.add(l);
      }
    }
    this.group.name = "season-fireworks";
  }

  get active(): number {
    return this.live + this.shells.length;
  }

  private spawn(
    x: number,
    y: number,
    z: number,
    vx: number,
    vy: number,
    vz: number,
    life: number,
    drag: number,
    c: [number, number, number],
    size: number,
    flags: number,
    bright = 1,
  ): number {
    if (this.live >= this.n) return -1;
    const i = this.live++;
    this.px[i] = x;
    this.py[i] = y;
    this.pz[i] = z;
    this.vx[i] = vx;
    this.vy[i] = vy;
    this.vz[i] = vz;
    this.age[i] = 0;
    this.life[i] = life;
    this.drag[i] = drag;
    this.cr[i] = c[0];
    this.cg[i] = c[1];
    this.cb[i] = c[2];
    this.sz[i] = size;
    this.fl[i] = flags;
    this.bright[i] = bright;
    return i;
  }

  /** Launch a shell `late` seconds ago (catch-up for clients that see it mid-flight). cam = listener. */
  launch(l: Launch, late: number, cam: THREE.Vector3): void {
    const r = (k: number) => hash01(l.seed, k, 0xf1e);
    const y0 = this.heightAt(l.x, l.z) + 0.5;
    const v0 = l.rocket ? 48 + 10 * r(1) : 84 + 6 * l.size + 6 * r(1);
    const tilt = (r(2) - 0.5) * 0.12,
      az = r(3) * Math.PI * 2;
    const c1 = COLS[Math.floor(r(4) * COLS.length)];
    const c2 = r(5) < 0.35 ? COLS[Math.floor(r(6) * COLS.length)] : c1;
    const sh: Shell = {
      x: l.x,
      y: y0,
      z: l.z,
      vx: Math.sin(tilt) * Math.cos(az) * v0,
      vy: Math.cos(tilt) * v0,
      vz: Math.sin(tilt) * Math.sin(az) * v0,
      fuse: l.rocket ? 2.2 + 0.4 * r(7) : 4.1 + 0.5 * r(7) + 0.15 * l.size,
      age: 0,
      l,
      c1,
      c2,
    };
    this.shells.push(sh);
    const d = Math.hypot(l.x - cam.x, y0 - cam.y, l.z - cam.z);
    if (late < 0.5 && d < 2500) {
      if (l.rocket) audio.play("fwWhistle", { x: l.x, y: y0 + 20, z: l.z }, { delay: d / SOUND, gain: 0.9, ref: 25, bus: "amb", pitch: 0.9 + 0.2 * r(8) });
      else audio.play("fwLaunch", { x: l.x, y: y0, z: l.z }, { delay: d / SOUND, gain: 1, ref: 60, reverb: 0.4, bus: "amb", pitch: 0.9 + 0.2 * r(8) });
    }
    // catch up (joined mid-flight)
    let t = late;
    while (t > 0 && this.shells.includes(sh)) {
      const h = Math.min(0.05, t);
      this.stepShell(sh, h, cam, true);
      t -= h;
    }
  }

  private stepShell(s: Shell, dt: number, cam: THREE.Vector3, quiet = false): boolean {
    const k = s.l.rocket ? 0.006 : 0.004;
    const v = Math.hypot(s.vx, s.vy, s.vz);
    s.vx -= k * v * s.vx * dt;
    s.vy -= (G + k * v * s.vy) * dt;
    s.vz -= k * v * s.vz * dt;
    s.x += s.vx * dt;
    s.y += s.vy * dt;
    s.z += s.vz * dt;
    s.age += dt;
    // the tail: a few dim gold sparks per frame
    if (this.live < this.n * 0.9 && Math.random() < (quality.tier === "low" ? 0.4 : 1))
      this.spawn(
        s.x,
        s.y,
        s.z,
        s.vx * 0.15 + (Math.random() - 0.5) * 3,
        s.vy * 0.15,
        s.vz * 0.15 + (Math.random() - 0.5) * 3,
        0.5 + Math.random() * 0.4,
        0.4,
        GOLD,
        0.7,
        2,
        0.6,
      );
    if (s.age >= s.fuse || s.vy < 2) {
      this.burst(s, cam, quiet);
      return false;
    }
    return true;
  }

  private burst(s: Shell, cam: THREE.Vector3, quiet: boolean): void {
    const i = this.shells.indexOf(s);
    if (i >= 0) this.shells.splice(i, 1);
    const l = s.l;
    const r = (k: number) => hash01(l.seed, 20 + k, 0xb0);
    const tierK = quality.tier === "low" ? 0.45 : quality.tier === "medium" ? 0.75 : 1;
    const size = l.rocket ? 0 : l.size;
    let n = Math.round(
      (l.kind === "palm" ? 9 : l.kind === "crossette" ? 18 : l.kind === "small" ? 40 : l.kind === "willow" ? 85 : l.kind === "ring" ? 72 : 110 + 25 * size) *
        tierK,
    );
    if (l.kind === "palm" || l.kind === "crossette") n = Math.max(n, l.kind === "palm" ? 7 : 12);
    const v0 = l.kind === "small" ? 32 : l.kind === "willow" ? 48 : l.kind === "palm" ? 42 : 52 + 8 * size;
    const drag = l.kind === "willow" ? 0.075 : l.kind === "palm" ? 0.02 : 0.032;
    const life = l.kind === "willow" ? 4.2 : l.kind === "palm" ? 2.6 : l.kind === "strobe" ? 2.2 : l.kind === "small" ? 1.3 : 1.9;
    // ring plane normal
    const nx = r(1) - 0.5,
      ny = 0.6 + r(2),
      nz = r(3) - 0.5;
    const nl = Math.hypot(nx, ny, nz);
    const flags = l.kind === "willow" || l.kind === "palm" ? 1 : l.kind === "chrys" ? 1 : l.kind === "strobe" ? 4 : l.kind === "crossette" ? 8 : 0;
    for (let j = 0; j < n; j++) {
      // fibonacci sphere + jitter: even like a real hand-packed shell
      let dx: number, dy: number, dz: number;
      if (l.kind === "ring") {
        const a = (j / n) * Math.PI * 2;
        // two vectors in the plane
        const ux = 1,
          uy = 0,
          uz = 0;
        let ax = uy * (nz / nl) - uz * (ny / nl),
          ay = uz * (nx / nl) - ux * (nz / nl),
          az = ux * (ny / nl) - uy * (nx / nl);
        const al = Math.hypot(ax, ay, az) || 1;
        ax /= al;
        ay /= al;
        az /= al;
        const bx = (ny / nl) * az - (nz / nl) * ay,
          by = (nz / nl) * ax - (nx / nl) * az,
          bz = (nx / nl) * ay - (ny / nl) * ax;
        dx = Math.cos(a) * ax + Math.sin(a) * bx;
        dy = Math.cos(a) * ay + Math.sin(a) * by;
        dz = Math.cos(a) * az + Math.sin(a) * bz;
      } else {
        const y = 1 - (2 * (j + 0.5)) / n,
          rr = Math.sqrt(1 - y * y),
          th = j * 2.39996 + r(4) * 6.28;
        dx = rr * Math.cos(th) + (Math.random() - 0.5) * 0.12;
        dy = y + (Math.random() - 0.5) * 0.12;
        dz = rr * Math.sin(th) + (Math.random() - 0.5) * 0.12;
      }
      const sp = v0 * (0.9 + Math.random() * 0.2);
      const c = j % 2 ? s.c1 : s.c2;
      const col = l.kind === "willow" || l.kind === "palm" ? GOLD : c;
      this.spawn(
        s.x,
        s.y,
        s.z,
        s.vx * 0.3 + dx * sp,
        s.vy * 0.3 + dy * sp,
        s.vz * 0.3 + dz * sp,
        life * (0.85 + Math.random() * 0.3),
        drag,
        col,
        l.kind === "palm" ? 3.6 : l.kind === "small" ? 1.8 : 2.5,
        flags,
        l.kind === "willow" ? 0.8 : 1.4,
      );
    }
    // the flash: a big short-lived glow at the burst centre
    this.spawn(s.x, s.y, s.z, 0, 0, 0, 0.22, 0, [1, 0.95, 0.85], 34 + 14 * size, 16, 3);
    // light on the snow
    const lc = this._c.setRGB(...(l.kind === "willow" || l.kind === "palm" ? GOLD : s.c1));
    if (this.lights.length) {
      const k = this.lightNext++ % this.lights.length;
      const L = this.lights[k];
      L.position.set(s.x, s.y, s.z);
      this.lightC[k].copy(lc).lerp(new THREE.Color(1, 1, 1), 0.3);
      this.lightE[k] = (l.rocket ? 0.35 : 1) * (0.8 + 0.3 * size);
    }
    this.flash.r = Math.min(1.5, this.flash.r + lc.r * 0.25);
    this.flash.g = Math.min(1.5, this.flash.g + lc.g * 0.25);
    this.flash.b = Math.min(1.5, this.flash.b + lc.b * 0.25);
    // sound: flash now, bang at distance / 343 m/s
    const d = Math.hypot(s.x - cam.x, s.y - cam.y, s.z - cam.z);
    const delay = d / SOUND;
    this.log.push({ t: performance.now(), x: s.x, y: s.y, z: s.z, dist: d, delay, kind: l.kind });
    if (this.log.length > 60) this.log.shift();
    if (!quiet && d < 4000) {
      audio.play(
        "fwBoom",
        { x: s.x, y: s.y, z: s.z },
        {
          delay,
          variant: l.rocket ? 0 : Math.min(2, size + (l.kind === "willow" ? 0 : 1)),
          gain: l.rocket ? 0.6 : 1.1,
          ref: l.rocket ? 60 : 180,
          reverb: 0.7,
          bus: "amb",
          pitch: l.rocket ? 1.4 : 0.9 + 0.2 * r(9),
        },
      );
      if (l.kind === "strobe" || l.kind === "chrys" || (l.kind === "willow" && r(10) < 0.5))
        audio.play("fwCrackle", { x: s.x, y: s.y - 20, z: s.z }, { delay: delay + 0.9, gain: 0.8, ref: 120, reverb: 0.5, bus: "amb" });
    }
  }

  update(dt: number, cam: THREE.Camera, viewportH: number): void {
    dt = Math.min(dt, 0.05);
    const cp = cam.position;
    for (let i = this.shells.length - 1; i >= 0; i--) this.stepShell(this.shells[i], dt, cp);
    // stars
    const n0 = this.live;
    for (let i = 0; i < this.live; i++) {
      const a = (this.age[i] += dt);
      if (a >= this.life[i]) {
        // crossette: the star splits into four as it burns out
        if (this.fl[i] & 8 && this.life[i] > 0.9) this.split(i);
        this.kill(i--);
        continue;
      }
      const k = this.drag[i];
      if (k > 0) {
        const v = Math.hypot(this.vx[i], this.vy[i], this.vz[i]);
        const f = 1 / (1 + k * v * dt);
        this.vx[i] *= f;
        this.vy[i] *= f;
        this.vz[i] *= f;
        this.vy[i] -= G * dt;
      }
      this.px[i] += this.vx[i] * dt;
      this.py[i] += this.vy[i] * dt;
      this.pz[i] += this.vz[i] * dt;
      // trailing stars shed glitter
      if (this.fl[i] & 1 && this.live < this.n * 0.8 && Math.random() < (quality.tier === "high" ? 0.55 : 0.25) * (1 - this.live / this.n))
        this.spawn(
          this.px[i],
          this.py[i],
          this.pz[i],
          (Math.random() - 0.5) * 1.5,
          -0.5,
          (Math.random() - 0.5) * 1.5,
          0.6 + Math.random() * 0.8,
          0.5,
          GOLD,
          0.55,
          2,
          0.45,
        );
    }
    void n0;
    this.write(cam, viewportH);
    // lights + the hemisphere flash decay
    for (let k = 0; k < this.lights.length; k++) {
      this.lightE[k] *= Math.exp(-dt / 0.55);
      const L = this.lights[k];
      L.intensity = this.lightE[k] * 60000;
      L.color.copy(this.lightC[k]);
      if (this.lightE[k] < 0.01) L.intensity = 0;
    }
    this.flash.multiplyScalar(Math.exp(-dt / 0.45));
  }

  private split(i: number): void {
    const c: [number, number, number] = [this.cr[i], this.cg[i], this.cb[i]];
    for (let q = 0; q < 4; q++) {
      const a = q * Math.PI * 0.5 + this.age[i];
      this.spawn(this.px[i], this.py[i], this.pz[i], Math.cos(a) * 22, (Math.random() - 0.3) * 8, Math.sin(a) * 22, 0.8, 0.05, c, 1.2, 0, 1.2);
    }
  }

  private kill(i: number): void {
    const j = --this.live;
    if (i === j) return;
    this.px[i] = this.px[j];
    this.py[i] = this.py[j];
    this.pz[i] = this.pz[j];
    this.vx[i] = this.vx[j];
    this.vy[i] = this.vy[j];
    this.vz[i] = this.vz[j];
    this.age[i] = this.age[j];
    this.life[i] = this.life[j];
    this.drag[i] = this.drag[j];
    this.cr[i] = this.cr[j];
    this.cg[i] = this.cg[j];
    this.cb[i] = this.cb[j];
    this.sz[i] = this.sz[j];
    this.fl[i] = this.fl[j];
    this.bright[i] = this.bright[j];
  }

  private write(cam: THREE.Camera, viewportH: number): void {
    this.mat.uniforms.uScale.value = viewportH * 0.9;
    const n = this.live;
    const lines = this.lPos.length > 6;
    let L = 0;
    for (let i = 0; i < n; i++) {
      const t = this.age[i] / this.life[i];
      // stars burn bright, then flicker and die; strobes blink; the flash is a quick pop
      let b = this.bright[i] * (t < 0.7 ? 1 : 1 - (t - 0.7) / 0.3);
      if (this.fl[i] & 4) b *= Math.sin(this.age[i] * 38 + i) > 0.2 ? 1.6 : 0.05;
      if (this.fl[i] & 16) b = this.bright[i] * Math.pow(1 - t, 2);
      else if (t > 0.75 && (i & 3) === 0) b *= 0.6 + 0.4 * Math.sin(this.age[i] * 50 + i);
      // a hot white core that cools into the emitter's colour
      const hot = Math.max(0, 1 - this.age[i] * 3);
      const r = (this.cr[i] + (1 - this.cr[i]) * hot) * b,
        g = (this.cg[i] + (1 - this.cg[i]) * hot) * b,
        bl = (this.cb[i] + (1 - this.cb[i]) * hot) * b;
      this.pPos[i * 3] = this.px[i];
      this.pPos[i * 3 + 1] = this.py[i];
      this.pPos[i * 3 + 2] = this.pz[i];
      this.pCol[i * 3] = r * 4.5;
      this.pCol[i * 3 + 1] = g * 4.5;
      this.pCol[i * 3 + 2] = bl * 4.5; // HDR: blooms on medium / high
      this.pSize[i] = this.sz[i];
      if (lines && !(this.fl[i] & 16) && !(this.fl[i] & 2)) {
        const st = this.fl[i] & 1 ? 0.16 : 0.07; // shutter: trails look longer
        const o = L * 6;
        this.lPos[o] = this.px[i];
        this.lPos[o + 1] = this.py[i];
        this.lPos[o + 2] = this.pz[i];
        this.lPos[o + 3] = this.px[i] - this.vx[i] * st;
        this.lPos[o + 4] = this.py[i] - this.vy[i] * st;
        this.lPos[o + 5] = this.pz[i] - this.vz[i] * st;
        this.lCol[o] = r * 2.6;
        this.lCol[o + 1] = g * 2.6;
        this.lCol[o + 2] = bl * 2.6;
        this.lCol[o + 3] = 0;
        this.lCol[o + 4] = 0;
        this.lCol[o + 5] = 0;
        L++;
      }
    }
    const g = this.pts.geometry;
    g.setDrawRange(0, n);
    for (const k of ["position", "aCol", "aSize"]) {
      const a = g.getAttribute(k) as THREE.BufferAttribute;
      a.clearUpdateRanges();
      a.addUpdateRange(0, n * a.itemSize);
      a.needsUpdate = true;
    }
    const lg = this.lines.geometry;
    lg.setDrawRange(0, L * 2);
    for (const k of ["position", "color"]) {
      const a = lg.getAttribute(k) as THREE.BufferAttribute;
      a.clearUpdateRanges();
      a.addUpdateRange(0, L * 6);
      a.needsUpdate = true;
    }
    this.pts.visible = n > 0;
    this.lines.visible = L > 0;
  }
}

// ------------------------------------------------------------------ the programme

export interface ShowSites {
  /** the main launch sites: [x, z] (village field by the front slope, half-way up the slope) */
  main: [number, number][];
  /** the village (hand-held rockets from the streets): centre + radius */
  village: [number, number, number];
}

const KINDS: BurstKind[] = ["peony", "peony", "chrys", "willow", "ring", "palm", "crossette", "strobe", "peony", "chrys"];

/**
 * The midnight programme for New Year day `day` (midnight = T0 = day * 1440 world minutes), as launches relative
 * to T0 (seconds = game minutes):
 *   −150 .. +200   people's own rockets around the village (sparse, peaking at midnight)
 *   0              opening salvo from both sites
 *   +2 .. +110     the show: a shell every 1.2–2.6 s, alternating sites, sometimes in pairs
 *   +110 .. +150   the finale: 3–6 shells a second
 */
export function midnightShow(day: number, S: ShowSites, big = false): Launch[] {
  const T0 = day * 1440;
  const out: Launch[] = [];
  const h = (a: number, b: number) => hash01(day * 977 + a, b, 0x4e7);
  const [vx, vz, vr] = S.village;
  for (let j = -150; j < 200; j++) {
    const p = j < -30 ? 0.12 : j < 0 ? 0.22 : j < 40 ? 0.45 : 0.18 * Math.exp(-(j - 40) / 120);
    if (h(j, 1) < p) {
      const a = h(j, 2) * Math.PI * 2,
        r = vr * Math.sqrt(h(j, 3));
      out.push({ t: T0 + j + h(j, 4), x: vx + Math.cos(a) * r, z: vz + Math.sin(a) * r, kind: "small", size: 0, seed: day * 100003 + j + 7000, rocket: true });
    }
  }
  const site = (i: number) => S.main[i % S.main.length];
  let i = 0;
  const add = (t: number, sz: number) => {
    const s = site(i);
    const k = KINDS[Math.floor(h(i, 10) * KINDS.length)];
    out.push({ t: T0 + t, x: s[0] + (h(i, 11) - 0.5) * 24, z: s[1] + (h(i, 12) - 0.5) * 24, kind: k, size: sz, seed: day * 100003 + i, rocket: false });
    i++;
  };
  for (let q = 0; q < 5; q++) add(q * 0.12, 1);
  let t = 2;
  while (t < 110) {
    add(t, h(i, 13) < 0.25 ? 2 : 1);
    if (h(i, 14) < 0.3 || big) add(t + 0.25, 1);
    t += (big ? 0.7 : 1.2) + h(i, 15) * 1.4;
  }
  while (t < 150) {
    add(t, h(i, 16) < 0.4 ? 2 : 1);
    t += (big ? 0.12 : 0.17) + h(i, 17) * 0.2;
  }
  out.sort((a, b) => a.t - b.t);
  return out;
}
