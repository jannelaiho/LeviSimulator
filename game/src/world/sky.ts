// Polar-night sky: gradient dome with moon, stars, aurora, lights and fog.
import * as THREE from "three";
import { rng } from "./util";
import { FOG_A, FOG_B } from "../render/atmosphere";
// weather + aurora (render/weather.ts, render/aurora.ts)
import { Aurora } from "../render/aurora";
import { weather } from "../render/weather";
import { quality } from "../render/quality";

// All sky objects are drawn at the far plane (z = w) and follow the camera,
// so they work whatever near/far the game camera uses.
const FAR_Z = "gl_Position.z = gl_Position.w * 0.999999;";

const NIGHT = {
  zenith: new THREE.Color("#02050f"),
  horizon: new THREE.Color("#0c1830"),
  hemiSky: new THREE.Color("#3a5aa0"),
  hemiGround: new THREE.Color("#33426e"),
  hemiI: 1.05,
  dir: new THREE.Color("#9fb6ff"),
  dirI: 1.35,
  fogFar: 2600,
};
const TWILIGHT = {
  zenith: new THREE.Color("#163677"),
  horizon: new THREE.Color("#7a92c2"),
  hemiSky: new THREE.Color("#8ea8dc"),
  hemiGround: new THREE.Color("#5a6a94"),
  hemiI: 1.55,
  dir: new THREE.Color("#ffc6b8"),
  dirI: 1.25,
  fogFar: 4200,
};

const OVERCAST = {
  night: new THREE.Color("#1a1e2a"),
  nightH: new THREE.Color("#363440"),
  day: new THREE.Color("#4e5a72"),
  dayH: new THREE.Color("#717b90"),
};
const _oc = new THREE.Color();
const _aur = new THREE.Color("#5dffa0");

export class Sky {
  readonly group = new THREE.Group();
  readonly hemi: THREE.HemisphereLight;
  readonly dir: THREE.DirectionalLight;
  readonly fog: THREE.Fog;
  private dome: THREE.Mesh;
  private domeMat: THREE.ShaderMaterial;
  private starMat: THREE.ShaderMaterial;
  private aurora: Aurora;
  private moonDir = new THREE.Vector3(0.55, 0.38, 0.55).normalize();
  private southDir = new THREE.Vector3(0.3, 0.3, 1).normalize();
  private time = 0;
  private auroraBase = 1;
  /** 0 = deep night, 1 = brightest noon twilight. */
  twilight = 0;

  constructor(scene: THREE.Scene) {
    this.group.name = "sky";
    // ---- dome
    this.domeMat = new THREE.ShaderMaterial({
      uniforms: {
        uZenith: { value: new THREE.Color() },
        uHorizon: { value: new THREE.Color() },
        uGlow: { value: new THREE.Color("#f0a0b4") },
        uGlowAmt: { value: 0 },
        uMoonDir: { value: this.moonDir },
        uMoonAmt: { value: 1 },
      },
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          ${FAR_Z}
        }`,
      fragmentShader: `
        uniform vec3 uZenith, uHorizon, uGlow, uMoonDir;
        uniform float uGlowAmt, uMoonAmt;
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          float el = max(d.y, 0.0);
          vec3 col = mix(uHorizon, uZenith, pow(el, 0.45));
          vec3 flat_ = normalize(vec3(d.x, 0.0, d.z) + vec3(0.0, 0.0, 1e-4));
          float south = max(dot(flat_, vec3(0.0, 0.0, 1.0)), 0.0);
          col += uGlow * uGlowAmt * (0.35 + 0.65 * pow(south, 3.0)) * exp(-el * 7.0);
          // the hidden sun: a warm, wide hotspot just under the southern horizon
          col += vec3(1.0, 0.62, 0.38) * uGlowAmt * 0.55 * pow(south, 10.0) * exp(-el * 12.0);
          // faint high-altitude veil so the zenith isn't a flat fill
          col *= 0.96 + 0.08 * smoothstep(0.0, 0.6, el) * (0.5 + 0.5 * sin(d.x * 3.0 + d.z * 2.0));
          float m = dot(d, uMoonDir);
          col += vec3(0.95, 0.97, 1.0) * uMoonAmt * (smoothstep(0.99975, 0.9999, m) * 2.5 + pow(max(m, 0.0), 900.0) * 0.3);
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(100, 48, 24), this.domeMat);
    this.dome.renderOrder = -1000;
    this.dome.frustumCulled = false;
    this.group.add(this.dome);

    // ---- stars
    const r = rng(7);
    const nStars = 3000;
    const sp = new Float32Array(nStars * 3);
    const ss = new Float32Array(nStars);
    for (let i = 0; i < nStars; i++) {
      const y = Math.pow(r(), 0.8) * 0.98 + 0.02;
      const a = r() * Math.PI * 2;
      const rr = Math.sqrt(1 - y * y);
      sp[i * 3] = Math.cos(a) * rr * 90;
      sp[i * 3 + 1] = y * 90;
      sp[i * 3 + 2] = Math.sin(a) * rr * 90;
      ss[i] = r();
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute("position", new THREE.BufferAttribute(sp, 3));
    sg.setAttribute("seed", new THREE.BufferAttribute(ss, 1));
    this.starMat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uAlpha: { value: 1 } },
      vertexShader: `
        attribute float seed;
        uniform float uTime;
        varying float vB;
        void main() {
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          ${FAR_Z}
          float big = step(0.93, seed);
          gl_PointSize = 1.4 + big * 1.6;
          vB = (0.35 + 0.65 * fract(seed * 13.7)) * (0.75 + 0.25 * sin(uTime * (1.5 + seed * 4.0) + seed * 40.0));
          vB *= smoothstep(0.0, 0.25, position.y / 90.0);
        }`,
      fragmentShader: `
        uniform float uAlpha;
        varying float vB;
        void main() {
          vec2 c = gl_PointCoord - 0.5;
          float a = smoothstep(0.5, 0.1, length(c));
          gl_FragColor = vec4(vec3(0.85, 0.9, 1.0) * vB * a * uAlpha, 1.0);
        }`,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    const stars = new THREE.Points(sg, this.starMat);
    stars.frustumCulled = false;
    stars.renderOrder = -999;
    this.group.add(stars);

    // ---- aurora: folded curtains over the northern sky (render/aurora.ts), strength from the weather
    this.aurora = new Aurora(quality.tier === "low");
    this.group.add(this.aurora.mesh);

    scene.add(this.group);

    // ---- lights + fog
    this.hemi = new THREE.HemisphereLight();
    scene.add(this.hemi);
    this.dir = new THREE.DirectionalLight();
    this.dir.target.position.set(0, 0, 0);
    scene.add(this.dir, this.dir.target);
    this.fog = new THREE.Fog(0x000000, 250, 3000);
    scene.fog = this.fog;
  }

  setTimeOfDay(hours: number): void {
    const h = ((hours % 24) + 24) % 24;
    // Blue twilight peaks around noon; the sun stays below the horizon.
    const x = 1 - (Math.abs(h - 12) - 1.8) / 2.6;
    const t = THREE.MathUtils.smoothstep(Math.min(Math.max(x, 0), 1), 0, 1);
    this.twilight = t;
    const u = this.domeMat.uniforms;
    (u.uZenith.value as THREE.Color).copy(NIGHT.zenith).lerp(TWILIGHT.zenith, t);
    (u.uHorizon.value as THREE.Color).copy(NIGHT.horizon).lerp(TWILIGHT.horizon, t);
    u.uGlowAmt.value = t * 0.9;
    u.uMoonAmt.value = 1 - 0.6 * t;
    // weather: overcast flattens the dome (lit faintly by the village at night) and hides moon / stars
    const cl = weather.cloud;
    if (cl > 0) {
      (u.uZenith.value as THREE.Color).lerp(_oc.copy(OVERCAST.night).lerp(OVERCAST.day, t), cl * 0.85);
      (u.uHorizon.value as THREE.Color).lerp(_oc.copy(OVERCAST.nightH).lerp(OVERCAST.dayH, t), cl * 0.8);
      u.uGlowAmt.value *= 1 - 0.7 * cl;
      u.uMoonAmt.value *= 1 - cl;
    }
    this.fog.color.copy(u.uHorizon.value as THREE.Color);
    // atmosphere extras (render/atmosphere.ts): the fog picks up the southern glow and a valley haze
    const glow = u.uGlow.value as THREE.Color;
    FOG_A[0] = glow.r * u.uGlowAmt.value;
    FOG_A[1] = glow.g * u.uGlowAmt.value;
    FOG_A[2] = glow.b * u.uGlowAmt.value;
    FOG_A[3] = THREE.MathUtils.lerp(0.0007, 0.00055, t);
    FOG_B[0] = 0;
    FOG_B[1] = 1;
    FOG_B[2] = 195;
    FOG_B[3] = 75;
    this.fog.far = THREE.MathUtils.lerp(NIGHT.fogFar, TWILIGHT.fogFar, t);
    // falling snow shortens the view and thickens the valley haze
    this.fog.far *= weather.visibility;
    FOG_A[3] *= 1 + 3 * weather.snow;
    this.fog.near = this.fog.far * 0.08;
    this.hemi.color.copy(NIGHT.hemiSky).lerp(TWILIGHT.hemiSky, t);
    this.hemi.groundColor.copy(NIGHT.hemiGround).lerp(TWILIGHT.hemiGround, t);
    this.hemi.intensity = THREE.MathUtils.lerp(NIGHT.hemiI, TWILIGHT.hemiI, t);
    this.dir.color.copy(NIGHT.dir).lerp(TWILIGHT.dir, t);
    this.dir.intensity = THREE.MathUtils.lerp(NIGHT.dirI, TWILIGHT.dirI, t);
    this.dir.intensity *= 1 - 0.55 * cl; // moon / glow behind the clouds
    this.dir.position.copy(this.moonDir).lerp(this.southDir, t).normalize().multiplyScalar(1000);
    this.starMat.uniforms.uAlpha.value = (1 - 0.95 * t) * (1 - cl) * (1 - cl);
    this.auroraBase = (1 - t) * (1 - t);
    // a bright aurora tints the snow faintly green
    this.hemi.color.lerp(_aur, 0.18 * this.auroraVis());
  }

  /** Visible aurora amount: darkness x activity x clear sky. */
  private auroraVis(): number {
    const clear = 1 - weather.cloud;
    return this.auroraBase * weather.activity * clear * clear;
  }

  update(dt: number, camera: THREE.Camera): void {
    this.time += dt;
    this.group.position.copy(camera.position);
    this.starMat.uniforms.uTime.value = this.time;
    this.aurora.setLow(quality.tier === "low");
    this.aurora.update(dt, this.auroraVis(), weather.activity);
  }
}
