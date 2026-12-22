import { highWeather } from "../world/stormVisual";
import * as THREE from "three";
import { artMaterial, artValue } from "../art/hooks";
import { lowGradeUniforms } from "../render/lowGrade";
import { audio } from "../audio";
import { Rng } from "../npc/rng";
import { firePlan } from "./firePlan";

const FAR_Z = "gl_Position.z = gl_Position.w * 0.999999;";

export class Sprites {
  readonly points: THREE.Points;
  private pos: Float32Array;
  private col: Float32Array;
  private size: Float32Array;
  private n = 0;
  private mat: THREE.ShaderMaterial;
  constructor(
    private cap: number,
    additive: boolean,
    name: string,
  ) {
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(cap * 3);
    this.col = new Float32Array(cap * 4);
    this.size = new Float32Array(cap);
    g.setAttribute("position", new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("aCol", new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("aSize", new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    this.mat = new THREE.ShaderMaterial({
      uniforms: { ...lowGradeUniforms(), uScale: { value: 400 } },
      vertexShader: `
        attribute vec4 aCol; attribute float aSize; uniform float uScale; varying vec4 vC;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = clamp(uScale * aSize / max(-mv.z, 0.5), 1.0, 256.0);
          vC = aCol;
        }`,
      fragmentShader: `
        varying vec4 vC;
        void main() {
          vec2 c = gl_PointCoord - 0.5;
          float d = length(c);
          float a = ${additive ? "pow(smoothstep(0.5, 0.0, d), 1.6)" : "smoothstep(0.5, 0.2, d)"};
          gl_FragColor = vec4(vC.rgb * ${additive ? "a * vC.a" : "1.0"}, ${additive ? "1.0" : "a * vC.a"});
          ${additive ? "" : "#include <tonemapping_fragment>\n#include <colorspace_fragment>"}
        }`,
      transparent: true,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    artMaterial(additive ? "eventFlames" : "eventPuffs", this.mat);
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 25;
    this.points.name = name;
  }
  begin(): void {
    this.n = 0;
  }
  add(x: number, y: number, z: number, size: number, r: number, g: number, b: number, a = 1): void {
    if (this.n >= this.cap) return;
    const i = this.n++;
    this.pos[i * 3] = x;
    this.pos[i * 3 + 1] = y;
    this.pos[i * 3 + 2] = z;
    this.col[i * 4] = r;
    this.col[i * 4 + 1] = g;
    this.col[i * 4 + 2] = b;
    this.col[i * 4 + 3] = a;
    this.size[i] = size;
  }
  end(viewportH: number): void {
    const g = this.points.geometry;
    g.setDrawRange(0, this.n);
    this.points.visible = this.n > 0;
    if (!this.n) return;
    for (const k of ["position", "aCol", "aSize"]) (g.getAttribute(k) as THREE.BufferAttribute).needsUpdate = true;
    this.mat.uniforms.uScale.value = viewportH * 0.5;
  }
}

const SHELLS = 28,
  PER = 110,
  TRAIL = 10;
const PALETTE = [
  [1, 0.25, 0.2],
  [1, 0.8, 0.2],
  [0.3, 0.6, 1],
  [0.4, 1, 0.5],
  [1, 0.4, 1],
  [1, 1, 1],
  [1, 0.55, 0.1],
];

export class Fireworks {
  readonly points: THREE.Points;
  private mat: THREE.ShaderMaterial;
  private origin: Float32Array;
  private t0: Float32Array;
  private dir: Float32Array;
  private col: Float32Array;
  private lastBucket = -1;
  private fired = -1e6;
  private slot = 0;
  private readonly dice = new Rng(1);
  time = 0;
  constructor() {
    const n = SHELLS * PER;
    const g = new THREE.BufferGeometry();
    this.origin = new Float32Array(n * 3);
    this.t0 = new Float32Array(n).fill(-1e6);
    this.dir = new Float32Array(n * 4);
    this.col = new Float32Array(n * 3);
    g.setAttribute("position", new THREE.BufferAttribute(this.origin, 3));
    g.setAttribute("aT0", new THREE.BufferAttribute(this.t0, 1));
    g.setAttribute("aDir", new THREE.BufferAttribute(this.dir, 4));
    g.setAttribute("aCol", new THREE.BufferAttribute(this.col, 3));
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uScale: { value: 400 } },
      vertexShader: `
        attribute float aT0; attribute vec4 aDir; attribute vec3 aCol;
        uniform float uTime, uScale; varying vec3 vC; varying float vA;
        void main() {
          float age = uTime - aT0;
          vec3 p = position; float a = 0.0; float size = 2.2;
          if (aDir.w < 0.0) {
            // rocket trail: rises for 1.6 s to the burst point, trail particles lag behind
            float k = clamp((age + 1.6 + aDir.w * 0.03) / 1.6, 0.0, 1.0);
            p.y -= 150.0 * (1.0 - k) * (1.0 - k * 0.3);
            p.x += aDir.x * (1.0 - k) * 8.0;
            a = (age < 0.0 && age > -1.6) ? (1.0 + aDir.w * 0.08) : 0.0;
            size = 1.6;
            vC = vec3(1.0, 0.75, 0.4);
          } else {
            float e = (1.0 - exp(-age * 1.8)) / 1.8;
            p += aDir.xyz * aDir.w * e;
            p.y -= 3.5 * age * age;
            a = age > 0.0 ? clamp(1.0 - age / 2.8, 0.0, 1.0) : 0.0;
            a *= 0.65 + 0.35 * sin(age * 31.0 + aDir.w * 7.0);
            vC = mix(vec3(1.0), aCol, clamp(age * 3.0, 0.0, 1.0));
            size = 2.6 * (1.0 - age * 0.15);
          }
          vA = a;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = a > 0.0 ? clamp(uScale * size / max(-mv.z, 1.0), 1.5, 24.0) : 0.0;
        }`,
      fragmentShader: `
        varying vec3 vC; varying float vA;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          float a = smoothstep(0.5, 0.0, d) * vA;
          gl_FragColor = vec4(vC * a * 1.6, 1.0);
        }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    artMaterial("fireworks", this.mat);
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 30;
    this.points.visible = false;
    this.points.name = "ev-fireworks";
  }

  update(dt: number, active: boolean, x: number, ground: number, z: number, cam: THREE.Vector3, viewportH: number, clock: number): void {
    this.time += dt;
    this.mat.uniforms.uTime.value = this.time;
    this.mat.uniforms.uScale.value = viewportH * 0.5;
    const bucket = Math.floor(clock);
    if (dt > 0 && bucket !== this.lastBucket) {
      const jump = this.lastBucket < 0 ? 0 : (bucket - this.lastBucket + 1440) % 1440;
      this.lastBucket = bucket;
      const plan = active && jump >= 1 && jump <= 2 ? firePlan(bucket) : null;
      if (plan) {
        this.dice.reset(plan.seed);
        const r = this.dice;
        this.fired = this.time;
        for (let i = 0; i < plan.k; i++)
          this.launch(x + (r.next() - 0.5) * 80, ground + 110 + r.next() * 70, z + (r.next() - 0.5) * 80, cam, i * 0.15 + plan.lag, r);
      }
    }
    this.points.visible = active || this.time - this.fired < 8;
  }

  private launch(x: number, y: number, z: number, cam: THREE.Vector3, lag: number, r: Rng): void {
    const s = this.slot++ % SHELLS;
    const t0 = this.time + 1.6 + lag;
    const c = PALETTE[r.int(PALETTE.length)];
    const c2 = r.next() < 0.3 ? PALETTE[r.int(PALETTE.length)] : c;
    const speed = 22 + r.next() * 18;
    const ring = r.next() < 0.25;
    for (let j = 0; j < PER; j++) {
      const i = s * PER + j;
      this.origin[i * 3] = x;
      this.origin[i * 3 + 1] = y;
      this.origin[i * 3 + 2] = z;
      this.t0[i] = t0;
      if (j < TRAIL) {
        this.dir[i * 4] = (r.next() - 0.5) * 0.4;
        this.dir[i * 4 + 3] = -1 - j;
        continue;
      }
      const u = r.next() * 2 - 1,
        th = r.next() * Math.PI * 2;
      const rr = Math.sqrt(1 - u * u);
      let dx = rr * Math.cos(th),
        dy = u,
        dz = rr * Math.sin(th);
      if (ring) {
        dy = (r.next() - 0.5) * 0.1;
        const l = Math.hypot(dx, dz) || 1;
        dx /= l;
        dz /= l;
      }
      this.dir[i * 4] = dx;
      this.dir[i * 4 + 1] = dy;
      this.dir[i * 4 + 2] = dz;
      this.dir[i * 4 + 3] = speed * (0.85 + r.next() * 0.3);
      const cc = j % 2 ? c : c2;
      this.col[i * 3] = cc[0];
      this.col[i * 3 + 1] = cc[1];
      this.col[i * 3 + 2] = cc[2];
    }
    const g = this.points.geometry;
    for (const k of ["position", "aT0", "aDir", "aCol"]) (g.getAttribute(k) as THREE.BufferAttribute).needsUpdate = true;
    const d = Math.hypot(x - cam.x, y - cam.y, z - cam.z);
    if (d < 1500) {
      const delay = t0 - this.time + d / 340;
      audio.play("thump", { x, y, z }, { delay, pitch: 0.35 + r.next() * 0.15, gain: 1, ref: 120, reverb: 0.8, bus: "amb" });
      if (r.next() < 0.6) audio.play("treeCrack", { x, y, z }, { delay: delay + 0.5, gain: 0.5, ref: 120, reverb: 0.6, bus: "amb", pitch: 1.4 });
    }
  }
}

export class Aurora {
  readonly mesh: THREE.Mesh;
  private mat: THREE.ShaderMaterial;
  private time = 0;
  amount = 0;
  constructor() {
    this.mat = new THREE.ShaderMaterial({
      uniforms: { ...lowGradeUniforms(), uTime: { value: 0 }, uAmt: { value: 0 } },
      vertexShader: `
        attribute float ribbon; varying vec2 vUv; varying float vR;
        void main() { vUv = uv; vR = ribbon; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); ${FAR_Z} }`,
      fragmentShader: `
        uniform float uTime, uAmt; varying vec2 vUv; varying float vR;
        float h1(float n) { return fract(sin(n) * 43758.5453); }
        float n1(float x) { float i = floor(x); float f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(h1(i), h1(i + 1.0), f); }
        void main() {
          float u = vUv.x, v = vUv.y, t = uTime + vR * 11.0;
          float x = u * 14.0 + sin(u * 5.0 + t * 0.15) * 1.2;
          float rays = 0.5 * n1(x * 8.0 + t * 0.9) + 0.5 * n1(x * 23.0 - t * 1.3);
          rays = 0.25 + 0.75 * rays * rays;
          float band = smoothstep(0.15, 0.7, n1(u * 3.0 + t * 0.12 + vR * 4.0));
          float vert = smoothstep(0.0, 0.08, v) * exp(-v * 2.2);
          float edge = smoothstep(0.0, 0.15, u) * smoothstep(1.0, 0.85, u);
          float a = rays * band * vert * edge * uAmt * 1.8;
          vec3 col = mix(vec3(0.1, 1.0, 0.45), vec3(0.75, 0.2, 0.9), smoothstep(0.25, 0.9, v));
          col += vec3(0.9, 0.1, 0.3) * smoothstep(0.0, 0.05, v) * (1.0 - smoothstep(0.05, 0.12, v)) * 0.5;
          gl_FragColor = vec4(col * a, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
    });
    artMaterial("eventAurora", this.mat);
    this.mesh = new THREE.Mesh(this.geometry(), this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -997;
    this.mesh.visible = false;
    this.mesh.name = "ev-aurora";
  }
  private geometry(): THREE.BufferGeometry {
    const pos: number[] = [],
      uv: number[] = [],
      rib: number[] = [],
      idx: number[] = [];
    const R = 85;
    const rs = [
      { a0: -1.7, a1: 1.6, el: 0.25, h: 0.75, w: 0.12, f: 2.5 },
      { a0: -1.3, a1: 1.9, el: 0.5, h: 0.7, w: 0.15, f: 3.3 },
      { a0: -2.0, a1: 1.2, el: 0.85, h: 0.55, w: 0.1, f: 4.1 },
      { a0: -1.0, a1: 1.0, el: 0.12, h: 0.6, w: 0.08, f: 5.0 },
    ];
    rs.forEach((r, k) => {
      const segs = 200,
        start = pos.length / 3;
      for (let i = 0; i <= segs; i++) {
        const u = i / segs,
          a = r.a0 + (r.a1 - r.a0) * u;
        const bend = Math.sin(u * r.f * Math.PI + k * 1.7) * r.w;
        for (let j = 0; j < 2; j++) {
          const e = Math.min(1.5, r.el + Math.sin(u * 4 + k) * 0.05 + j * r.h);
          const rr = R * (1 + bend),
            ce = Math.cos(e);
          pos.push(Math.sin(a) * ce * rr, Math.sin(e) * R, -Math.cos(a) * ce * rr);
          uv.push(u, j);
          rib.push(k);
        }
      }
      for (let i = 0; i < segs; i++) {
        const a = start + i * 2;
        idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute("ribbon", new THREE.Float32BufferAttribute(rib, 1));
    g.setIndex(idx);
    return g;
  }
  update(dt: number, target: number, cam: THREE.Vector3): void {
    this.time += dt;
    this.amount += (target - this.amount) * Math.min(1, dt * 0.8);
    if (this.amount < 0.003) {
      this.mesh.visible = false;
      return;
    }
    this.mesh.visible = true;
    this.mesh.position.copy(cam);
    this.mat.uniforms.uTime.value = this.time;
    this.mat.uniforms.uAmt.value = this.amount * (0.8 + 0.2 * Math.sin(this.time * 0.3));
  }
}

export class Storm {
  readonly veil: THREE.Mesh;
  private veilMat: THREE.MeshBasicMaterial;
  amount = 0;
  private windT = 0;
  private readonly fogTint = artValue("stormFogTint", 1);
  private snow: THREE.Points | null = null;
  private col = new THREE.Color();
  constructor(private scene: THREE.Scene) {
    this.veilMat = new THREE.MeshBasicMaterial({ color: "#c8d2e0", transparent: true, opacity: 0, side: THREE.BackSide, depthWrite: false, fog: false });
    artMaterial("eventVeil", this.veilMat);
    this.veil = new THREE.Mesh(new THREE.SphereGeometry(170, 16, 10), this.veilMat);
    this.veil.frustumCulled = false;
    this.veil.renderOrder = 40;
    this.veil.visible = false;
    this.veil.name = "ev-whiteout";
  }
  update(dt: number, target: number, cam: THREE.Vector3, night: number): void {
    this.amount += (target - this.amount) * Math.min(1, dt * 0.25);
    const a = this.amount;
    this.veil.visible = a > 0.01;
    if (a <= 0.01) {
      this.veilMat.opacity = 0;
      return;
    }
    const fog = this.scene.fog as THREE.Fog | null;
    this.col.set("#c8d2e0").multiplyScalar(1 - 0.72 * night);
    if (fog && "far" in fog) {
      // On High the sky may already have set a denser whiteout. Never widen that range.
      const far = highWeather() ? Math.min(fog.far, 115) : 150;
      fog.far = THREE.MathUtils.lerp(fog.far, far, a);
      fog.near = THREE.MathUtils.lerp(fog.near, highWeather() ? Math.min(fog.near, 6) : 1, a);
      fog.color.lerp(this.col, a * this.fogTint);
    }
    this.veil.position.copy(cam);
    this.veilMat.color.copy(this.col);
    this.veilMat.opacity = highWeather() ? a * 0.32 : Math.min(0.97, a * 1.1);
    if (!this.snow) this.snow = (this.scene.getObjectByName("snowfall") as THREE.Points) ?? null;
    const m = this.snow?.material as THREE.ShaderMaterial | undefined;
    if (m?.uniforms?.uDensity) {
      m.uniforms.uDensity.value = Math.max(m.uniforms.uDensity.value, a);
      const w = m.uniforms.uWind.value as THREE.Vector3;
      w.set(w.x + a * 14, 0, w.z + a * 6);
    }
    this.windT -= dt;
    if (this.windT <= 0) {
      this.windT = 1.2 + Math.random() * 1.5;
      audio.play("whoosh", null, { bus: "amb", gain: 0.35 + 0.5 * a, pitch: 0.35 + Math.random() * 0.2 });
    }
  }
}
