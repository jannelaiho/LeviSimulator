import * as THREE from "three";
import { rng } from "./util";
import "../render/atmosphere";
import { lowGradeUniforms } from "../render/lowGrade";
import { weather } from "../render/weather";
import { artMaterial } from "../art/hooks";

const SMOKE_REACH = 14;
const SMOKE_RISE_CALM = 9;
const SMOKE_RISE_STORM = 2.4;
const SPRAY_REACH = 10;
const WIND_TAU = 2.5;
const ALOFT_TAU = 5;

export const smokeReach = (windMs: number): number => SMOKE_REACH * (1 - Math.exp(-windMs / 4.5));
export const smokeRise = (windMs: number): number => SMOKE_RISE_STORM + (SMOKE_RISE_CALM - SMOKE_RISE_STORM) * Math.exp(-windMs / 5);
export const sprayReach = (windMs: number): number => SPRAY_REACH * (1 - Math.exp(-windMs / 6));
export const frostSmoke = (tempC: number): number => 1 + 0.8 * THREE.MathUtils.smoothstep(-tempC, 8, 28);

export interface PlumeLight {
  readonly hemi: THREE.HemisphereLight;
  readonly dir: THREE.DirectionalLight;
}

const SPRAY_CYCLES_PER_S = 0.45;
const COUGH_LENGTH = 0.16;
export const COUGH_S = 1 / SPRAY_CYCLES_PER_S;

const LAMP = new THREE.Color("#ff9a4a");

const SMOKE_V = `
  float life = fract(uTime * 0.09 + seed + fract(position.x * 0.37));
  vec2 drift = mix(uDrift, uDriftAloft, life);
  float reach = length(uDrift);
  vec2 across = vec2(-drift.y, drift.x) / max(length(drift), 0.001);
  float meander = sin(life * 9.0 - uTime * 0.7 + position.x) * life * (0.25 + reach * 0.07);
  vec3 p = position;
  p.xz += drift * pow(life, 1.25) + across * meander;
  p.y += uRise * (1.0 - pow(1.0 - life, 1.5)) + sin(seed * 20.0 + uTime * 0.5) * 0.3 * life;
  float size = (1.3 + pow(life, 0.75) * (4.0 + reach * 0.1)) * projectionMatrix[1][1];
  float maxPx = max(120.0, uScale * 0.45);
  vA = smoothstep(0.0, 0.03, life) * pow(1.0 - life, 1.2) * (1.0 + 0.8 * (1.0 - life)) * uAmount;
  vLife = life;
  vSeed = seed * 37.0 + position.x;
  vSun = mat3(viewMatrix) * uSunDir;`;

const SMOKE_PARS_F = `
  uniform vec3 uAmbient, uSun, uLamp;
  varying float vLife, vSeed;
  varying vec3 vSun;
  float hash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
  }`;

const SMOKE_F = `
  vec2 c = gl_PointCoord - 0.5;
  float r = length(c);
  vec2 q = c * 4.0 + vec2(vSeed, vSeed * 0.7 + vLife * 3.0);
  float n = noise(q) * 0.65 + noise(q * 2.3 + 7.0) * 0.35;
  float a = (1.0 - smoothstep(0.08, 0.42, r + (n - 0.5) * 0.4)) * (1.0 - smoothstep(0.36, 0.5, r));
  a *= 0.7 + 0.6 * n;
  vec3 bulge = vec3(c.x * 2.0, -c.y * 2.0, sqrt(max(0.0, 1.0 - 4.0 * r * r)));
  float lit = 0.5 + 0.5 * dot(normalize(bulge), vSun);
  float lamp = (1.0 - vLife) * (1.0 - vLife) * (0.6 + c.y);
  gl_FragColor = vec4(uAmbient + uSun * lit * (0.75 + 0.5 * n) + uLamp * lamp, min(a * vA, 1.0));`;

const SPRAY_V = `
  float life = fract(uTime * ${SPRAY_CYCLES_PER_S} + seed);
  vec3 d = normalize(vec3(dir.x, 0.0, dir.z));
  vec3 side = vec3(-d.z, 0.0, d.x);
  float spread = (dir.y - 0.5);
  vec3 p = position + d * life * 16.0 + side * spread * life * 6.0 + vec3(0.0, life * 4.5 - life * life * 6.5, 0.0);
  p.xz += uDrift * life * life;
  float size = 0.5 + life * 3.5;
  float maxPx = 120.0;
  vA = smoothstep(0.0, 0.08, life) * (1.0 - life) * 0.75;`;

const SPRAY_F = `
  float a = 1.0 - smoothstep(0.15, 0.5, length(gl_PointCoord - 0.5));
  gl_FragColor = vec4(vec3(0.9, 0.94, 1.0) * uBright, a * a * vA);`;

export class Plumes {
  readonly group = new THREE.Group();
  private readonly time = { value: 0 };
  private readonly scale = { value: 400 };
  private readonly amount = { value: 1 };
  private readonly bright = { value: 1 };
  private readonly rise = { value: SMOKE_RISE_CALM };
  private readonly smokeDrift = { value: new THREE.Vector2() };
  private readonly smokeDriftAloft = { value: new THREE.Vector2() };
  private readonly sprayDrift = { value: new THREE.Vector2() };
  private readonly ambient = { value: new THREE.Color() };
  private readonly sun = { value: new THREE.Color() };
  private readonly sunDir = { value: new THREE.Vector3(0, 1, 0) };
  private readonly lamp = { value: new THREE.Color() };
  private readonly wind = new THREE.Vector2();
  private readonly windAloft = new THREE.Vector2();
  private settled = false;

  constructor(chimneys: number[], sprays: number[], coughing = false) {
    this.group.name = "plumes";
    const r = rng(23);
    if (chimneys.length) {
      const per = 9;
      const n = (chimneys.length / 3) * per;
      const pos = new Float32Array(n * 3);
      const seed = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const c = Math.floor(i / per) * 3;
        pos[i * 3] = chimneys[c];
        pos[i * 3 + 1] = chimneys[c + 1];
        pos[i * 3 + 2] = chimneys[c + 2];
        seed[i] = (i % per) / per + r() * 0.05;
      }
      const mat = this.makeMat(
        {
          uAmount: this.amount,
          uRise: this.rise,
          uDrift: this.smokeDrift,
          uDriftAloft: this.smokeDriftAloft,
          uAmbient: this.ambient,
          uSun: this.sun,
          uSunDir: this.sunDir,
          uLamp: this.lamp,
        },
        `uniform float uAmount, uRise;
        uniform vec2 uDrift, uDriftAloft;
        uniform vec3 uSunDir;
        varying float vLife, vSeed;
        varying vec3 vSun;`,
        SMOKE_V,
        SMOKE_PARS_F,
        SMOKE_F,
      );
      artMaterial("smoke", mat);
      this.group.add(this.points(pos, seed, mat, "chimney-smoke"));
    }
    if (sprays.length) {
      const per = 46;
      const k = sprays.length / 5;
      const n = k * per;
      const pos = new Float32Array(n * 3);
      const seed = new Float32Array(n);
      const dir = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        const c = Math.floor(i / per) * 5;
        pos[i * 3] = sprays[c];
        pos[i * 3 + 1] = sprays[c + 1];
        pos[i * 3 + 2] = sprays[c + 2];
        dir[i * 3] = sprays[c + 3];
        dir[i * 3 + 1] = r();
        dir[i * 3 + 2] = sprays[c + 4];
        seed[i] = coughing ? 1 - r() * COUGH_LENGTH : r();
      }
      const mat = this.makeMat(
        { uBright: this.bright, uDrift: this.sprayDrift },
        `attribute vec3 dir;
        uniform vec2 uDrift;`,
        SPRAY_V,
        "uniform float uBright;",
        SPRAY_F,
      );
      artMaterial("cannonSpray", mat);
      const pts = this.points(pos, seed, mat, "cannon-spray");
      pts.geometry.setAttribute("dir", new THREE.BufferAttribute(dir, 3));
      this.group.add(pts);
    }
  }

  private makeMat(uniforms: Record<string, THREE.IUniform>, parsV: string, bodyV: string, parsF: string, bodyF: string): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...lowGradeUniforms(), uTime: this.time, uScale: this.scale, ...uniforms },
      vertexShader: `
        attribute float seed;
        uniform float uTime, uScale;
        varying float vA;
        ${parsV}
        #include <fog_pars_vertex>
        void main() {
          ${bodyV}
          vec4 mvPosition = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          gl_PointSize = clamp(uScale * size / max(-mvPosition.z, 0.5), 0.0, maxPx);
          #include <fog_vertex>
        }`,
      fragmentShader: `
        varying float vA;
        ${parsF}
        #include <fog_pars_fragment>
        void main() {
          ${bodyF}
          #include <fog_linear_fragment>
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      transparent: true,
      depthWrite: false,
      fog: true,
    });
  }

  private points(pos: Float32Array, seed: Float32Array, mat: THREE.ShaderMaterial, name: string): THREE.Points {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("seed", new THREE.BufferAttribute(seed, 1));
    g.computeBoundingSphere();
    if (g.boundingSphere) g.boundingSphere.radius += 30;
    const p = new THREE.Points(g, mat);
    p.name = name;
    p.renderOrder = 12;
    return p;
  }

  get coughs(): number {
    return this.time.value / COUGH_S;
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const p of this.group.children)
      if (p instanceof THREE.Points) {
        p.geometry.dispose();
        (p.material as THREE.Material).dispose();
      }
  }

  setLight(sky: PlumeLight, night: number, lamps: number): void {
    this.ambient.value
      .copy(sky.hemi.color)
      .lerp(sky.hemi.groundColor, 0.4)
      .multiplyScalar((sky.hemi.intensity * 0.95) / Math.PI);
    this.sun.value.copy(sky.dir.color).multiplyScalar((sky.dir.intensity * 0.95) / Math.PI);
    this.sunDir.value.copy(sky.dir.position).normalize();
    this.lamp.value.copy(LAMP).multiplyScalar(0.35 * lamps);
    this.amount.value = (0.75 + 0.15 * night) * frostSmoke(weather.tempC ?? -5);
    this.bright.value = 0.75 + 0.25 * (1 - night);
  }

  update(dt: number, viewportH: number): void {
    this.time.value += dt;
    this.scale.value = viewportH * 0.5;
    const k = this.settled ? 1 - Math.exp(-dt / WIND_TAU) : 1;
    const ka = this.settled ? 1 - Math.exp(-dt / ALOFT_TAU) : 1;
    this.settled = true;
    this.wind.x += (weather.windX - this.wind.x) * k;
    this.wind.y += (weather.windZ - this.wind.y) * k;
    this.windAloft.lerp(this.wind, ka);
    const speed = this.wind.length();
    const aloft = this.windAloft.length();
    this.rise.value = smokeRise(aloft);
    this.smokeDrift.value.copy(this.wind).multiplyScalar(smokeReach(speed) / Math.max(speed, 1e-3));
    this.smokeDriftAloft.value.copy(this.windAloft).multiplyScalar(smokeReach(aloft) / Math.max(aloft, 1e-3));
    this.sprayDrift.value.copy(this.wind).multiplyScalar(sprayReach(speed) / Math.max(speed, 1e-3));
  }
}
