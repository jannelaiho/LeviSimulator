import * as THREE from "three";
import { wx } from "../weather/state";
import { lowGradeUniforms } from "../render/lowGrade";
import { LOW_END } from "../ui/device";
import { MANGA } from "../render/manga/mode";
import { INK_WATER } from "../render/manga/rooms";

const WISPS = LOW_END ? 14 : 36;
const DROPS = LOW_END ? 12 : 28;
const SPLASH_S = 2.4;
const GRAVITY = 9.81;
const WATER_Y = 0.04;
const WISP_LIFE_S = 5;
const COLD_FROM_C = -2;
const COLD_FULL_C = -20;

const WATER_V = `
  varying vec2 vUv;
  varying vec3 vW;
  #include <fog_pars_vertex>
  void main() {
    vUv = position.xz;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vW = wp.xyz;
    vec4 mvPosition = viewMatrix * wp;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }`;

const WATER_F = `
  uniform float uTime, uSplash;
  uniform vec3 uLamp;
  varying vec2 vUv;
  varying vec3 vW;
  #include <fog_pars_fragment>
  float ring(vec2 p, vec2 c, float t) {
    float d = length(p - c);
    return sin(d * 22.0 - t * 2.4) * exp(-d * 1.8);
  }
  void main() {
    vec2 p = vUv;
    float h = sin(p.x * 7.0 + uTime * 0.9) * 0.5 + sin(p.y * 9.0 - uTime * 1.1) * 0.5 + sin((p.x + p.y) * 13.0 + uTime * 1.7) * 0.35;
    h += ring(p, vec2(0.3 * sin(uTime * 0.31), 0.25 * cos(uTime * 0.23)), uTime) * 1.2;
    h += ring(p, vec2(-0.35, 0.2 * sin(uTime * 0.17 + 1.0)), uTime * 0.8 + 2.0);
    h += ring(p, vec2(0.0), uSplash * 3.0) * exp(-uSplash * 1.1) * 3.0 * step(0.0, uSplash);
    vec3 n = normalize(vec3(dFdx(h) * 6.0, 1.0, dFdy(h) * 6.0));
    vec3 v = normalize(cameraPosition - vW);
    float fres = 0.04 + 0.7 * pow(1.0 - clamp(dot(v, n), 0.0, 1.0), 4.0);
    vec3 deep = mix(vec3(0.015, 0.075, 0.1), vec3(0.04, 0.17, 0.2), 0.5 + 0.5 * h * 0.25);
    vec3 sky = vec3(0.45, 0.6, 0.72);
    vec3 col = mix(deep, sky, fres);
    vec3 toLamp = normalize(uLamp - vW);
    float glint = pow(max(dot(reflect(-v, n), toLamp), 0.0), 60.0);
    col += vec3(1.0, 0.72, 0.4) * glint * 0.9;
    float edge = smoothstep(0.85, 1.0, length(p));
    col = mix(col, vec3(0.5, 0.65, 0.75), edge * 0.5);
    gl_FragColor = vec4(col, 1.0);
    ${
      MANGA
        ? INK_WATER
        : `#include <fog_linear_fragment>
    #include <tonemapping_fragment>
    #include <colorspace_fragment>`
    }
  }`;

export class AvantoWater {
  private water: THREE.Mesh;
  private mist: THREE.Points;
  private wisps: number[][];
  private t = 0;
  private splashT = SPLASH_S;
  private drops: THREE.Points;
  private dropVel = new Float32Array(DROPS * 3);

  constructor(
    scene: THREE.Scene,
    private x: number,
    private z: number,
    private rx: number,
    private rz: number,
    lamp: THREE.Vector3,
  ) {
    const g = new THREE.CircleGeometry(1, 28);
    g.rotateX(-Math.PI / 2);
    const m = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, lowGradeUniforms(), { uTime: { value: 0 }, uSplash: { value: -1 }, uLamp: { value: lamp } }]),
      vertexShader: WATER_V,
      fragmentShader: WATER_F,
      fog: true,
    });
    this.water = new THREE.Mesh(g, m);
    this.water.position.set(x, WATER_Y, z);
    this.water.scale.set(rx * 0.96, 1, rz * 0.96);
    this.water.name = "avanto-water";
    scene.add(this.water);

    const n = WISPS;
    const mg = new THREE.BufferGeometry();
    mg.setAttribute("position", new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
    const cv = document.createElement("canvas");
    cv.width = cv.height = 64;
    const cg = cv.getContext("2d")!;
    const gr = cg.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, "rgba(255,255,255,0.7)");
    gr.addColorStop(1, "rgba(255,255,255,0)");
    cg.fillStyle = gr;
    cg.fillRect(0, 0, 64, 64);
    const mm = new THREE.PointsMaterial({ map: new THREE.CanvasTexture(cv), size: 0.9, transparent: true, opacity: 0, depthWrite: false, color: "#dfe9f0" });
    this.mist = new THREE.Points(mg, mm);
    this.mist.frustumCulled = false;
    this.mist.name = "avanto-mist";
    this.wisps = Array.from({ length: n }, (_, i) => [i / n, Math.random(), Math.random(), 0.7 + Math.random() * 0.6]);
    scene.add(this.mist);

    const dg = new THREE.BufferGeometry();
    dg.setAttribute("position", new THREE.BufferAttribute(new Float32Array(DROPS * 3), 3).setUsage(THREE.DynamicDrawUsage));
    this.drops = new THREE.Points(
      dg,
      new THREE.PointsMaterial({ map: mm.map, size: 0.12, transparent: true, opacity: 0.85, depthWrite: false, color: "#e4f2fb" }),
    );
    this.drops.frustumCulled = false;
    this.drops.visible = false;
    this.drops.name = "avanto-splash";
    scene.add(this.drops);
  }

  splash(): void {
    this.splashT = 0;
    const pos = this.drops.geometry.getAttribute("position") as THREE.BufferAttribute;
    for (let i = 0; i < DROPS; i++) {
      const a = Math.random() * 6.283;
      const r = Math.random() * 0.5;
      const out = 0.3 + Math.random() * 0.9;
      pos.setXYZ(i, this.x + Math.cos(a) * this.rx * r, WATER_Y, this.z + Math.sin(a) * this.rz * r);
      this.dropVel[i * 3] = Math.cos(a) * out;
      this.dropVel[i * 3 + 1] = 2 + Math.random() * 2.2;
      this.dropVel[i * 3 + 2] = Math.sin(a) * out;
    }
    pos.needsUpdate = true;
    this.drops.visible = true;
  }

  private stepSplash(dt: number): void {
    if (this.splashT >= SPLASH_S) return;
    this.splashT += dt;
    (this.water.material as THREE.ShaderMaterial).uniforms.uSplash.value = this.splashT;
    if (this.splashT >= SPLASH_S) {
      this.drops.visible = false;
      (this.water.material as THREE.ShaderMaterial).uniforms.uSplash.value = -1;
      return;
    }
    const pos = this.drops.geometry.getAttribute("position") as THREE.BufferAttribute;
    for (let i = 0; i < DROPS; i++) {
      this.dropVel[i * 3 + 1] -= GRAVITY * dt;
      const y = pos.getY(i);
      if (y <= WATER_Y && this.dropVel[i * 3 + 1] < 0) {
        pos.setY(i, -10);
        continue;
      }
      pos.setXYZ(i, pos.getX(i) + this.dropVel[i * 3] * dt, y + this.dropVel[i * 3 + 1] * dt, pos.getZ(i) + this.dropVel[i * 3 + 2] * dt);
    }
    pos.needsUpdate = true;
  }

  update(dt: number): void {
    this.t += dt;
    this.stepSplash(dt);
    (this.water.material as THREE.ShaderMaterial).uniforms.uTime.value = this.t;
    const cold = THREE.MathUtils.clamp((COLD_FROM_C - wx.tempC) / (COLD_FROM_C - COLD_FULL_C), 0, 1);
    (this.mist.material as THREE.PointsMaterial).opacity = 0.16 + 0.24 * cold;
    const pos = this.mist.geometry.getAttribute("position") as THREE.BufferAttribute;
    for (let i = 0; i < this.wisps.length; i++) {
      const [phase, a, b, speed] = this.wisps[i];
      const life = ((this.t / WISP_LIFE_S) * speed + phase) % 1;
      const ang = a * 6.283 + this.t * 0.15;
      const spread = Math.sqrt(b) * 0.85;
      pos.setXYZ(
        i,
        this.x + Math.cos(ang) * this.rx * spread + Math.sin(this.t * 0.4 + a * 9) * 0.25 * life,
        WATER_Y + 0.05 + life * 1.5,
        this.z + Math.sin(ang) * this.rz * spread + Math.cos(this.t * 0.35 + b * 9) * 0.25 * life,
      );
    }
    pos.needsUpdate = true;
  }

  dispose(): void {
    for (const o of [this.water, this.mist, this.drops]) {
      o.removeFromParent();
      o.geometry.dispose();
      const m = o.material as THREE.Material & { map?: THREE.Texture | null };
      m.map?.dispose();
      m.dispose();
    }
  }
}
