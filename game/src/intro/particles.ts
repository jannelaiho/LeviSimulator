// Deterministic particle bursts (snow spray, sauna steam, exhaust): the state is a pure function of time,
// so panels can show the same scene at different moments and the debug page can seek.
import * as THREE from "three";

export interface EmitterSample {
  pos: THREE.Vector3;
  vel: THREE.Vector3; // base velocity of new particles
  rate: number; // 0..1 fraction of particles actually spawned (0 = off)
}

export interface ParticleOpts {
  count: number;
  life: number; // seconds
  size: number; // world size (metres)
  color: THREE.ColorRepresentation;
  opacity?: number;
  spread: number; // random velocity magnitude
  gravity?: number;
  drag?: number;
  grow?: number; // size multiplier at end of life
  additive?: boolean;
}

let dotTex: THREE.Texture | null = null;
function softDot(): THREE.Texture {
  if (dotTex) return dotTex;
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, "rgba(255,255,255,1)");
  gr.addColorStop(0.4, "rgba(255,255,255,0.6)");
  gr.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  dotTex = new THREE.CanvasTexture(c);
  return dotTex;
}
export function disposeParticleTextures(): void {
  dotTex?.dispose();
  dotTex = null;
}

function hash(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
}

export class Particles {
  readonly points: THREE.Points;
  private pos: Float32Array;
  private alpha: Float32Array;
  private sizes: Float32Array;
  private seeds: Float32Array;
  private tmpE: EmitterSample = { pos: new THREE.Vector3(), vel: new THREE.Vector3(), rate: 0 };

  constructor(private o: ParticleOpts) {
    const n = o.count;
    this.pos = new Float32Array(n * 3);
    this.alpha = new Float32Array(n);
    this.sizes = new Float32Array(n);
    this.seeds = new Float32Array(n * 4);
    for (let i = 0; i < n * 4; i++) this.seeds[i] = hash(i + 1);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute("aAlpha", new THREE.BufferAttribute(this.alpha, 1));
    g.setAttribute("aSize", new THREE.BufferAttribute(this.sizes, 1));
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uMap: { value: softDot() },
        uColor: { value: new THREE.Color(o.color) },
        uOpacity: { value: o.opacity ?? 0.9 },
        uScale: { value: 600 },
      },
      vertexShader: /* glsl */ `
        attribute float aAlpha; attribute float aSize;
        uniform float uScale; varying float vA;
        void main(){
          vA = aAlpha;
          vec4 mv = modelViewMatrix * vec4(position,1.0);
          gl_PointSize = aSize * uScale / max(0.1, -mv.z);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap; uniform vec3 uColor; uniform float uOpacity; varying float vA;
        void main(){
          float a = texture2D(uMap, gl_PointCoord).a * vA * uOpacity;
          if (a < 0.01) discard;
          gl_FragColor = vec4(uColor, a);
        }`,
      transparent: true,
      depthWrite: false,
      blending: o.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(g, mat);
    this.points.frustumCulled = false;
  }

  /** Point-size scale: viewport height in px / (2 tan(fov/2)). */
  setScale(s: number): void {
    (this.points.material as THREE.ShaderMaterial).uniforms.uScale.value = s;
  }

  /** Recompute all particles for time t. `emitter(time, out)` describes the source at any earlier time. */
  update(t: number, emitter: (time: number, out: EmitterSample) => void): void {
    const { count, life, spread, size } = this.o;
    const grav = this.o.gravity ?? -9.8;
    const drag = this.o.drag ?? 0.5;
    const grow = this.o.grow ?? 1;
    const e = this.tmpE;
    for (let i = 0; i < count; i++) {
      const s0 = this.seeds[i * 4],
        s1 = this.seeds[i * 4 + 1],
        s2 = this.seeds[i * 4 + 2],
        s3 = this.seeds[i * 4 + 3];
      const age = (((t + s0 * life) % life) + life) % life;
      const birth = t - age;
      emitter(birth, e);
      const k = i * 3;
      if (birth < 0 || e.rate <= s3) {
        this.alpha[i] = 0;
        this.pos[k + 1] = -1e5;
        continue;
      }
      // random direction (biased upward a bit)
      const th = s1 * Math.PI * 2,
        ph = Math.acos(1 - 2 * s2);
      const sp = spread * (0.4 + 0.6 * s3);
      const vx = e.vel.x + Math.sin(ph) * Math.cos(th) * sp;
      const vy = e.vel.y + Math.abs(Math.cos(ph)) * sp;
      const vz = e.vel.z + Math.sin(ph) * Math.sin(th) * sp;
      // linear drag: x = v (1 - e^{-k t}) / k
      const f = drag > 0 ? (1 - Math.exp(-drag * age)) / drag : age;
      this.pos[k] = e.pos.x + vx * f;
      this.pos[k + 1] = e.pos.y + vy * f + 0.5 * grav * age * age * (drag > 0 ? 0.6 : 1);
      this.pos[k + 2] = e.pos.z + vz * f;
      const u = age / life;
      this.alpha[i] = Math.min(1, u * 8) * (1 - u);
      this.sizes[i] = size * (1 + (grow - 1) * u) * (0.6 + 0.8 * s0);
    }
    const g = this.points.geometry;
    g.attributes.position.needsUpdate = true;
    g.attributes.aAlpha.needsUpdate = true;
    g.attributes.aSize.needsUpdate = true;
  }
}
