import { highWeather } from "../world/stormVisual";
import * as THREE from "three";
import { artMaterial, artValue } from "../art/hooks";
import { lowGradeUniforms } from "../render/lowGrade";
import { audio } from "../audio";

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
      // The sky may already have set a denser whiteout. Never widen that range.
      const far = Math.min(fog.far, highWeather() ? 115 : 150);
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
