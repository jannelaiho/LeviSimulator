import * as THREE from "three";
import type { SimState } from "../sim";
import { wx } from "../weather/state";
import { LOW_END } from "../ui/device";

const N = LOW_END ? 10 : 24;
const PUFFS = 4;
const HEAD_M = 1.5;
const COLD_FROM_C = -1;
const COLD_FULL_C = -18;
const LIFE_S = 1.5;

export class Breath {
  readonly points: THREE.Points;
  private pos = new Float32Array(N * 3);
  private size = new Float32Array(N);
  private alpha = new Float32Array(N);
  private peak = new Float32Array(N);
  private vel = new Float32Array(N * 3);
  private age = new Float32Array(N).fill(LIFE_S);
  private next = 0;
  private clock = 1;
  private live = 0;
  private mat: THREE.ShaderMaterial;

  constructor(scene: THREE.Scene) {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("aSize", new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("aAlpha", new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    this.mat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uScale: { value: 400 } }]),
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
          gl_PointSize = clamp(uScale * aSize / d, 0.0, 64.0);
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
          #include <fog_fragment>
        }`,
      transparent: true,
      depthWrite: false,
      fog: true,
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 14;
    this.points.name = "breath";
    this.points.visible = false;
    scene.add(this.points);
  }

  private cold(): number {
    return THREE.MathUtils.clamp((COLD_FROM_C - wx.tempC) / (COLD_FROM_C - COLD_FULL_C), 0, 1);
  }

  update(dt: number, s: SimState, camera: THREE.PerspectiveCamera, viewportH: number): void {
    if (dt <= 0) return;
    const p = s.player;
    const cold = this.cold();
    const breathing = cold > 0 && !s.interior && (p.mode === "walk" || p.mode === "ski") && !p.butt;
    if (breathing) {
      const exertion = THREE.MathUtils.clamp(Math.hypot(p.vx, p.vz) / 7, 0, 1);
      this.clock -= dt;
      if (this.clock <= 0) {
        this.clock = 3.4 - exertion * 1.9;
        this.exhale(p, exertion, cold);
      }
    }
    this.step(dt);
    this.upload(camera, viewportH);
  }

  exhale(p: SimState["player"], exertion: number, cold: number): void {
    const fx = -Math.sin(p.yaw),
      fz = -Math.cos(p.yaw);
    for (let n = 0; n < PUFFS; n++) {
      const i = this.next;
      this.next = (this.next + 1) % N;
      const speed = 0.25 + n * 0.12 + Math.random() * 0.2 + exertion * 0.4;
      this.pos[i * 3] = p.x + fx * 0.28 + (Math.random() - 0.5) * 0.06;
      this.pos[i * 3 + 1] = p.y + HEAD_M + (Math.random() - 0.5) * 0.04;
      this.pos[i * 3 + 2] = p.z + fz * 0.28 + (Math.random() - 0.5) * 0.06;
      this.vel[i * 3] = fx * speed + p.vx * 0.5;
      this.vel[i * 3 + 1] = 0.1 + Math.random() * 0.12;
      this.vel[i * 3 + 2] = fz * speed + p.vz * 0.5;
      this.age[i] = -n * 0.06;
      this.peak[i] = (0.32 + Math.random() * 0.16) * (0.4 + 0.6 * cold);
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
      if (age < 0) {
        this.alpha[i] = 0;
        continue;
      }
      const k = age / LIFE_S;
      this.vel[i * 3] = this.vel[i * 3] * damp + wx.windX * drift * dt;
      this.vel[i * 3 + 1] = this.vel[i * 3 + 1] * damp + 0.05 * dt;
      this.vel[i * 3 + 2] = this.vel[i * 3 + 2] * damp + wx.windZ * drift * dt;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
      this.size[i] = 0.08 + 0.3 * Math.sqrt(k);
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
