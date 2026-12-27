import * as THREE from "three";
import { artMaterial, artValue } from "../art/hooks";
import { audio } from "../audio";
import { FlashGate } from "../comfort/flashes";
import { calmMotion } from "../comfort/motion";
import { hash01 } from "../npc/rng";
import { quality } from "../render/quality";
import type { SimState } from "../sim/types";
import "./fireworksAudio";

const G = 9.81;
const SOUND = 343;
const EAR_UP = 1.6;
/** Where the show is heard from: a room's camera is not in the world, so indoors it is the player at the door. */
export function heardFrom(out: THREE.Vector3, s: Pick<SimState, "interior" | "player">, camera: THREE.Vector3): THREE.Vector3 {
  const p = s.player;
  return s.interior || p.mode === "inside" ? out.set(p.x, p.y + EAR_UP, p.z) : out.copy(camera);
}
const LAUNCH_HEARD = 250;
const FAR_SOUND = 150;
const FAR_SHARE = 16;
const LAUNCH_SHARE = 12;
const FULL_SHARE = 9;
const BURST_LIGHT = 25000;
const ROCKET_LEAN = 0.7;
const FLASH_GONE = 0.001;

export type BurstKind = "peony" | "chrys" | "willow" | "ring" | "palm" | "crossette" | "strobe" | "small";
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
  t: number;
  x: number;
  z: number;
  kind: BurstKind;
  size: number;
  seed: number;
  rocket?: boolean;
  lean?: number;
  /** seconds from the ground to the burst */
  fuse?: number;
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
  private pTrail: Float32Array;
  private lPos: Float32Array;
  private lCol: Float32Array;
  private mat: THREE.ShaderMaterial;
  private flicker = artValue("rocketFlicker", true);
  /** Added to the scene on their own: the group is hidden indoors, and the number of lights in the scene must not change. */
  readonly lights: THREE.PointLight[] = [];
  private lightE: number[] = [];
  private lightC: THREE.Color[] = [];
  private lightNext = 0;
  readonly flash = new THREE.Color(0, 0, 0);
  private readonly flashes = new FlashGate();
  private lightT = 0;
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
    this.pTrail = new Float32Array(n * 3);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(this.pPos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("aCol", new THREE.BufferAttribute(this.pCol, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("aSize", new THREE.BufferAttribute(this.pSize, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("aTrail", new THREE.BufferAttribute(this.pTrail, 3).setUsage(THREE.DynamicDrawUsage));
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
    artMaterial("rocketSparks", this.mat);
    this.pts = new THREE.Points(g, this.mat);
    this.pts.frustumCulled = false;
    this.pts.renderOrder = 31;
    this.pts.name = "nye-fireworks";
    this.lPos = new Float32Array(quality.tier === "low" ? 6 : n * 6);
    this.lCol = new Float32Array(this.lPos.length);
    const lg = new THREE.BufferGeometry();
    lg.setAttribute("position", new THREE.BufferAttribute(this.lPos, 3).setUsage(THREE.DynamicDrawUsage));
    lg.setAttribute("color", new THREE.BufferAttribute(this.lCol, 3).setUsage(THREE.DynamicDrawUsage));
    this.lines = new THREE.LineSegments(
      lg,
      artMaterial(
        "rocketStreaks",
        new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }),
      ),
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

  launch(l: Launch, late: number, cam: THREE.Vector3): void {
    const r = (k: number) => hash01(l.seed, k, 0xf1e);
    const y0 = this.heightAt(l.x, l.z) + 0.5;
    const v0 = l.rocket ? 48 + 10 * r(1) : 54 + 4 * l.size + 4 * r(1);
    const tilt = l.lean === undefined ? (r(2) - 0.5) * 0.12 : ROCKET_LEAN,
      az = l.lean === undefined ? r(3) * Math.PI * 2 : Math.PI / 2 - l.lean;
    const c1 = COLS[Math.floor(r(4) * COLS.length)];
    const c2 = r(5) < 0.35 ? COLS[Math.floor(r(6) * COLS.length)] : c1;
    const sh: Shell = {
      x: l.x,
      y: y0,
      z: l.z,
      vx: Math.sin(tilt) * Math.cos(az) * v0,
      vy: Math.cos(tilt) * v0,
      vz: Math.sin(tilt) * Math.sin(az) * v0,
      fuse: l.fuse ?? (l.rocket ? 2.2 + 0.4 * r(7) : 4.1 + 0.5 * r(7) + 0.15 * l.size),
      age: 0,
      l,
      c1,
      c2,
    };
    this.shells.push(sh);
    const d = Math.hypot(l.x - cam.x, y0 - cam.y, l.z - cam.z);
    if (late < 0.5 && d < 2500) {
      const share = d > FAR_SOUND ? FAR_SHARE : l.rocket ? 0 : LAUNCH_SHARE;
      if (l.rocket)
        audio.play(
          "fwWhistle",
          { x: l.x, y: y0 + 20, z: l.z },
          { delay: d / SOUND, gain: 0.9, ref: 25, bus: "amb", outside: true, pitch: 0.9 + 0.2 * r(8), share },
        );
      else if (d < LAUNCH_HEARD)
        audio.play(
          "fwLaunch",
          { x: l.x, y: y0, z: l.z },
          { delay: d / SOUND, gain: 1, ref: 60, reverb: 0.4, bus: "amb", outside: true, pitch: 0.9 + 0.2 * r(8), share },
        );
    }
    let t = late;
    while (t > 0 && this.shells.includes(sh)) {
      const h = Math.min(0.05, t);
      this.stepShell(sh, h, cam, true);
      t -= h;
    }
  }

  private stepShell(s: Shell, dt: number, cam: THREE.Vector3, quiet = false): boolean {
    const k = s.l.rocket ? 0.006 : 0.004;
    const v = Math.sqrt(s.vx * s.vx + s.vy * s.vy + s.vz * s.vz);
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
    const nx = r(1) - 0.5,
      ny = 0.6 + r(2),
      nz = r(3) - 0.5;
    const nl = Math.hypot(nx, ny, nz);
    const flags = l.kind === "willow" || l.kind === "palm" ? 1 : l.kind === "chrys" ? 1 : l.kind === "strobe" ? 4 : l.kind === "crossette" ? 8 : 0;
    for (let j = 0; j < n; j++) {
      let dx: number, dy: number, dz: number;
      if (l.kind === "ring") {
        const a = (j / n) * Math.PI * 2;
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
    this.spawn(s.x, s.y, s.z, 0, 0, 0, 0.22, 0, [1, 0.95, 0.85], 34 + 14 * size, 16, 3);
    const lc = this._c.setRGB(...(l.kind === "willow" || l.kind === "palm" ? GOLD : s.c1));
    const lit = !calmMotion() && this.flashes.pass(this.lightT);
    if (lit && this.lights.length) {
      const k = this.lightNext++ % this.lights.length;
      const L = this.lights[k];
      L.position.set(s.x, s.y, s.z);
      this.lightC[k].copy(lc).lerp(new THREE.Color(1, 1, 1), 0.3);
      this.lightE[k] = (l.rocket ? 0.35 : 1) * (0.8 + 0.3 * size);
    }
    if (lit) {
      this.flash.r = Math.min(1.5, this.flash.r + lc.r * 0.25);
      this.flash.g = Math.min(1.5, this.flash.g + lc.g * 0.25);
      this.flash.b = Math.min(1.5, this.flash.b + lc.b * 0.25);
    }
    const d = Math.hypot(s.x - cam.x, s.y - cam.y, s.z - cam.z);
    const delay = d / SOUND;
    this.log.push({ t: performance.now(), x: s.x, y: s.y, z: s.z, dist: d, delay, kind: l.kind });
    if (this.log.length > 60) this.log.shift();
    if (!quiet && d < 4000) {
      const far = d > FAR_SOUND;
      const full = far ? FAR_SHARE : l.rocket ? 0 : FULL_SHARE;
      const at = { x: s.x, y: s.y, z: s.z };
      const bang = {
        delay,
        variant: l.rocket ? 0 : Math.min(2, size + (l.kind === "willow" ? 0 : 1)),
        gain: l.rocket ? 0.6 : 1.1,
        ref: l.rocket ? 60 : 180,
        reverb: 0.7,
        bus: "amb" as const,
        outside: true,
        pitch: l.rocket ? 1.4 : 0.9 + 0.2 * r(9),
        share: full,
      };
      if (!audio.play(far ? "fwBoomFar" : "fwBoom", at, bang) && full === FULL_SHARE) {
        bang.share = FAR_SHARE;
        audio.play("fwBoomFar", at, bang);
      }
      if (l.kind === "strobe" || l.kind === "chrys" || (l.kind === "willow" && r(10) < 0.5)) {
        at.y -= 20;
        const crackle = { delay: delay + 0.9, gain: 0.8, ref: 120, reverb: 0.5, bus: "amb" as const, outside: true, share: full };
        if (!audio.play(far ? "fwCrackleFar" : "fwCrackle", at, crackle) && full === FULL_SHARE) {
          crackle.share = FAR_SHARE;
          audio.play("fwCrackleFar", at, crackle);
        }
      }
    }
  }

  private get resting(): boolean {
    if (this.live || this.shells.length || this.flash.r + this.flash.g + this.flash.b > 0) return false;
    for (const e of this.lightE) if (e > 0) return false;
    return true;
  }

  /** `seen` is false indoors, where the show goes on but is not drawn. */
  update(dt: number, cam: THREE.Camera, viewportH: number, seen = true, ear: THREE.Vector3 = cam.position): void {
    this.lightT += dt;
    if (this.resting) {
      this.pts.visible = this.lines.visible = false;
      return;
    }
    dt = Math.min(dt, 0.05);
    for (let i = this.shells.length - 1; i >= 0; i--) this.stepShell(this.shells[i], dt, ear);
    for (let i = 0; i < this.live; i++) {
      const a = (this.age[i] += dt);
      if (a >= this.life[i]) {
        if (this.fl[i] & 8 && this.life[i] > 0.9) this.split(i);
        this.kill(i--);
        continue;
      }
      const k = this.drag[i];
      if (k > 0) {
        const vx = this.vx[i],
          vy = this.vy[i],
          vz = this.vz[i];
        const f = 1 / (1 + k * Math.sqrt(vx * vx + vy * vy + vz * vz) * dt);
        this.vx[i] = vx * f;
        this.vy[i] = vy * f - G * dt;
        this.vz[i] = vz * f;
      }
      this.px[i] += this.vx[i] * dt;
      this.py[i] += this.vy[i] * dt;
      this.pz[i] += this.vz[i] * dt;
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
    if (seen) this.write(viewportH);
    for (let k = 0; k < this.lights.length; k++) {
      this.lightE[k] *= Math.exp(-dt / 0.55);
      const L = this.lights[k];
      L.intensity = this.lightE[k] * BURST_LIGHT;
      L.color.copy(this.lightC[k]);
      if (this.lightE[k] < 0.01) L.intensity = this.lightE[k] = 0;
    }
    this.flash.multiplyScalar(Math.exp(-dt / 0.45));
    if (this.flash.r + this.flash.g + this.flash.b < FLASH_GONE) this.flash.setRGB(0, 0, 0);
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

  private write(viewportH: number): void {
    this.mat.uniforms.uScale.value = viewportH * 0.9;
    const n = this.live;
    const lines = this.lPos.length > 6 && (this.lines.material as THREE.Material).visible;
    let L = 0;
    for (let i = 0; i < n; i++) {
      const t = this.age[i] / this.life[i];
      let b = this.bright[i] * (t < 0.7 ? 1 : 1 - (t - 0.7) / 0.3);
      if (this.flicker && this.fl[i] & 4) b *= Math.sin(this.age[i] * 38 + i) > 0.2 ? 1.6 : 0.05;
      if (this.fl[i] & 16) b = this.bright[i] * Math.pow(1 - t, 2);
      else if (this.flicker && t > 0.75 && (i & 3) === 0) b *= 0.6 + 0.4 * Math.sin(this.age[i] * 50 + i);
      const hot = Math.max(0, 1 - this.age[i] * 3);
      const r = (this.cr[i] + (1 - this.cr[i]) * hot) * b,
        g = (this.cg[i] + (1 - this.cg[i]) * hot) * b,
        bl = (this.cb[i] + (1 - this.cb[i]) * hot) * b;
      this.pPos[i * 3] = this.px[i];
      this.pPos[i * 3 + 1] = this.py[i];
      this.pPos[i * 3 + 2] = this.pz[i];
      this.pCol[i * 3] = r * 4.5;
      this.pCol[i * 3 + 1] = g * 4.5;
      this.pCol[i * 3 + 2] = bl * 4.5;
      this.pSize[i] = this.sz[i];
      const back = Math.min(this.age[i], this.fl[i] & 1 ? 0.4 : 0.26);
      this.pTrail[i * 3] = this.vx[i] * back;
      this.pTrail[i * 3 + 1] = this.vy[i] * back;
      this.pTrail[i * 3 + 2] = this.vz[i] * back;
      if (lines && !(this.fl[i] & 16) && !(this.fl[i] & 2)) {
        const st = this.fl[i] & 1 ? 0.16 : 0.07;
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
    for (const k of ["position", "aCol", "aSize", "aTrail"]) {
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
