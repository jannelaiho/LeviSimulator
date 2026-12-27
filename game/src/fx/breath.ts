import { roofDrop } from "../world/drawnRoofs";
import * as THREE from "three";
import type { SimState } from "../sim";
import type { RemotePlayer } from "../net/remotes";
import { wx } from "../weather/state";
import { lowGradeUniforms } from "../render/lowGrade";
import { LOW_END } from "../ui/device";
import { artMaterial } from "../art/hooks";

const N = LOW_END ? 16 : 40;
const REMOTE_RANGE_M = 25;
const REMOTE_MAX = LOW_END ? 3 : 8;
const PUFFS = 4;
const STEAM_WIDE = 2;
const STEAM_PUFFS = LOW_END ? 4 : 9;
const HEAD_M = 1.5;
const COLD_FROM_C = -1;
const COLD_FULL_C = -18;
const THICK_FROM_C = -25;
const THICK_TO_C = -48;
const THICKER = 0.8;
const LIFE_S = 1.5;
/** m/s²: breath sinks from the mouth and then lifts, being warmer than the air. */
const WARM_RISE = 0.3;

/** Soft white air, `maxPx` pixels wide at most. Every art style draws it in its own way. */
export function breathMaterial(maxPx: number): THREE.ShaderMaterial {
  const mat = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, lowGradeUniforms(), { uScale: { value: 400 } }]),
    vertexShader: `
      attribute float aSize;
      attribute float aAlpha;
      uniform float uScale;
      varying float vA;
      #include <fog_pars_vertex>
      void main() {
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        float d = max(-mvPosition.z, 0.3);
        gl_PointSize = clamp(uScale * aSize / d, 0.0, ${maxPx.toFixed(1)});
        vA = aAlpha * smoothstep(0.8, 2.5, d);
        #include <fog_vertex>
      }`,
    fragmentShader: `
      varying float vA;
      #include <fog_pars_fragment>
      void main() {
        float r = length(gl_PointCoord - 0.5) * 2.0;
        float a = smoothstep(1.0, 0.15, r);
        gl_FragColor = vec4(vec3(0.94, 0.96, 0.99), a * a * vA);
        #include <fog_linear_fragment>
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    transparent: true,
    depthWrite: false,
    fog: true,
  });
  artMaterial("breath", mat);
  return mat;
}

/** 0 while breath is not seen, 1 from hard frost, a little more in the hardest. */
export function frost(): number {
  const c = wx.hereC;
  return THREE.MathUtils.clamp((COLD_FROM_C - c) / (COLD_FROM_C - COLD_FULL_C), 0, 1) + THICKER * THREE.MathUtils.smoothstep(-c, -THICK_FROM_C, -THICK_TO_C);
}

export class Breath {
  readonly points: THREE.Points;
  private pos = new Float32Array(N * 3);
  private size = new Float32Array(N);
  private alpha = new Float32Array(N);
  private peak = new Float32Array(N);
  private vel = new Float32Array(N * 3);
  private wide = new Float32Array(N).fill(1);
  private age = new Float32Array(N).fill(LIFE_S);
  private next = 0;
  private clock = 1;
  private remoteClock = new WeakMap<RemotePlayer, number>();
  private live = 0;
  private mat: THREE.ShaderMaterial;

  constructor(scene: THREE.Scene) {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("aSize", new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("aAlpha", new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    this.mat = breathMaterial(64);
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 14;
    this.points.name = "breath";
    this.points.visible = false;
    scene.add(this.points);
  }

  update(dt: number, s: SimState, camera: THREE.PerspectiveCamera, viewportH: number, remotes?: Iterable<RemotePlayer>): void {
    if (dt <= 0) return;
    const p = s.player;
    const cold = frost();
    if (cold > 0 && !s.interior && (p.mode === "walk" || p.mode === "ski") && !p.butt) {
      const exertion = THREE.MathUtils.clamp(Math.hypot(p.vx, p.vz) / 7, 0, 1);
      this.clock -= dt;
      if (this.clock <= 0) {
        this.clock = 3.4 - exertion * 1.9;
        this.exhale(p.x, p.y + HEAD_M - roofDrop(p.x, p.y, p.z), p.z, p.yaw, p.vx, p.vz, exertion, cold);
      }
    }
    if (cold > 0 && remotes && !s.interior) this.remoteBreath(dt, camera, remotes, cold);
    this.step(dt);
    this.upload(camera, viewportH);
  }

  private remoteBreath(dt: number, camera: THREE.PerspectiveCamera, remotes: Iterable<RemotePlayer>, cold: number): void {
    let served = 0;
    for (const r of remotes) {
      const c = r.cur;
      if (!r.visible || !c || c.interior || (c.mode !== "walk" && c.mode !== "ski")) continue;
      if (r.head.distanceToSquared(camera.position) > REMOTE_RANGE_M * REMOTE_RANGE_M) continue;
      if (++served > REMOTE_MAX) break;
      const left = (this.remoteClock.get(r) ?? (r.head.x * 7.3 + r.head.z * 3.1) % 3) - dt;
      if (left > 0) {
        this.remoteClock.set(r, left);
        continue;
      }
      const exertion = THREE.MathUtils.clamp(c.speed / 7, 0, 1);
      this.remoteClock.set(r, 3.4 - exertion * 1.9);
      const vx = -Math.sin(c.yaw) * c.speed,
        vz = -Math.cos(c.yaw) * c.speed;
      this.exhale(r.head.x, r.head.y - 0.1, r.head.z, c.yaw, vx, vz, exertion, cold);
    }
  }

  exhale(x: number, y: number, z: number, yaw: number, vx: number, vz: number, exertion: number, cold: number): void {
    const fx = -Math.sin(yaw),
      fz = -Math.cos(yaw);
    const off = (Math.random() < 0.5 ? -1 : 1) * (0.14 + Math.random() * 0.1);
    for (let n = 0; n < PUFFS; n++) {
      const i = this.next;
      this.next = (this.next + 1) % N;
      const speed = 0.2 + n * 0.2 + Math.random() * 0.1 + exertion * 0.4;
      const side = off * (0.5 + n * 0.55);
      this.pos[i * 3] = x + fx * 0.28 + (Math.random() - 0.5) * 0.06;
      this.pos[i * 3 + 1] = y + (Math.random() - 0.5) * 0.04;
      this.pos[i * 3 + 2] = z + fz * 0.28 + (Math.random() - 0.5) * 0.06;
      this.vel[i * 3] = fx * speed - fz * side + vx * 0.5;
      this.vel[i * 3 + 1] = -0.12 + n * 0.09 + Math.random() * 0.05;
      this.vel[i * 3 + 2] = fz * speed + fx * side + vz * 0.5;
      this.age[i] = 0;
      this.wide[i] = 1;
      this.peak[i] = (0.32 + Math.random() * 0.16) * (0.4 + 0.6 * cold);
    }
  }

  /** A cloud off hot metal in cold water, rising from a place a hand wide. */
  steam(x: number, y: number, z: number): void {
    for (let n = 0; n < STEAM_PUFFS; n++) {
      const i = this.next;
      this.next = (this.next + 1) % N;
      this.pos[i * 3] = x + (Math.random() - 0.5) * 0.2;
      this.pos[i * 3 + 1] = y + Math.random() * 0.1;
      this.pos[i * 3 + 2] = z + (Math.random() - 0.5) * 0.2;
      this.vel[i * 3] = (Math.random() - 0.5) * 0.4;
      this.vel[i * 3 + 1] = 0.5 + Math.random() * 0.9;
      this.vel[i * 3 + 2] = (Math.random() - 0.5) * 0.4;
      this.age[i] = 0;
      this.peak[i] = 1;
      this.wide[i] = STEAM_WIDE;
    }
  }

  private step(dt: number): void {
    const drift = 0.18 * Math.min(1, wx.windMs / 4);
    const damp = Math.exp(-1.6 * dt);
    let live = 0;
    for (let i = 0; i < N; i++) {
      const age = this.age[i];
      if (age >= LIFE_S) {
        this.alpha[i] = 0;
        continue;
      }
      live++;
      this.age[i] = age + dt;
      const k = age / LIFE_S;
      this.vel[i * 3] = this.vel[i * 3] * damp + wx.windX * drift * dt;
      this.vel[i * 3 + 1] = this.vel[i * 3 + 1] * damp + WARM_RISE * dt;
      this.vel[i * 3 + 2] = this.vel[i * 3 + 2] * damp + wx.windZ * drift * dt;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      this.size[i] = (0.08 + 0.3 * Math.sqrt(k)) * this.wide[i];
      this.alpha[i] = this.peak[i] * Math.min(1, k * 8) * (1 - k) * (1 - k);
    }
    this.points.visible = live > 0 || this.live > 0;
    this.live = live;
  }

  private upload(camera: THREE.PerspectiveCamera, viewportH: number): void {
    if (!this.points.visible) return;
    const g = this.points.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.aSize.needsUpdate = true;
    g.attributes.aAlpha.needsUpdate = true;
    this.mat.uniforms.uScale.value = viewportH / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
  }
}
