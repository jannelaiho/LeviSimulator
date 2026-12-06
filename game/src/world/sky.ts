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

// (wx) a real (low) sun: bluebird day in kaamos, long spring days. Pink-blue polar light, long shadows.
const SUNNY = {
  zenith: new THREE.Color("#2f63b8"),
  horizon: new THREE.Color("#f1c0c8"),
  mid: new THREE.Color("#7fa6e0"),
  hemiSky: new THREE.Color("#c4d6ff"),
  hemiGround: new THREE.Color("#a9b2d2"),
  hemiI: 1.9,
  dir: new THREE.Color("#ffd6b0"),
  dirI: 2.6,
  fogFar: 7000,
};
const _sunDir = new THREE.Vector3();
const _bz = new THREE.Color();

const OVERCAST = {
  night: new THREE.Color("#1a1e2a"),
  nightH: new THREE.Color("#363440"),
  day: new THREE.Color("#4e5a72"),
  dayH: new THREE.Color("#717b90"),
};
const _oc = new THREE.Color();
const _aur = new THREE.Color("#5dffa0");
// (style) painted-sky mid band (night / twilight) and the glow hue: rose-lilac in the morning, apricot in the afternoon
const MID_NIGHT = new THREE.Color("#081232");
const MID_TWI = new THREE.Color("#7078b4");
const GLOW_AM = new THREE.Color("#f09ccc");
const GLOW_PM = new THREE.Color("#ffa88a");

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
        // (style) painted sky: a mid band between horizon and zenith, layered fell silhouettes in the haze
        uMid: { value: new THREE.Color() },
        uRidge: { value: 1 },
        uPaint: { value: quality.spec.styleLight ? 1 : 0 },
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
        uniform vec3 uMid; // (style)
        uniform float uRidge, uPaint; // (style)
        varying vec3 vDir;
        // (style) periodic fell profile along the azimuth (integer frequencies wrap seamlessly)
        float fell(float a, float s) {
          float h = 0.5 * sin(a * 3.0 + s) + 0.3 * sin(a * 7.0 + s * 2.3) + 0.17 * sin(a * 13.0 + s * 4.1) + 0.08 * sin(a * 29.0 + s * 1.7);
          return h * 0.5 + 0.5;
        }
        void main() {
          vec3 d = normalize(vDir);
          float el = max(d.y, 0.0);
          vec3 col = mix(uHorizon, uZenith, pow(el, 0.45));
          if (uPaint > 0.0) {
            // (style) painted gradient: horizon -> soft mid band -> zenith, with faint brush-like steps
            float e2 = pow(el, 0.45);
            float st = (floor(e2 * 9.0) + smoothstep(0.2, 0.8, fract(e2 * 9.0))) / 9.0;
            e2 = mix(e2, st, 0.35);
            vec3 painted = e2 < 0.42 ? mix(uHorizon, uMid, smoothstep(0.0, 0.42, e2)) : mix(uMid, uZenith, smoothstep(0.42, 1.0, e2));
            col = mix(col, painted, uPaint);
          }
          vec3 flat_ = normalize(vec3(d.x, 0.0, d.z) + vec3(0.0, 0.0, 1e-4));
          float south = max(dot(flat_, vec3(0.0, 0.0, 1.0)), 0.0);
          col += uGlow * uGlowAmt * (0.35 + 0.65 * pow(south, 3.0)) * exp(-el * 7.0);
          // the hidden sun: a warm, wide hotspot just under the southern horizon
          col += vec3(1.0, 0.62, 0.38) * uGlowAmt * 0.55 * pow(south, 10.0) * exp(-el * 12.0);
          // faint high-altitude veil so the zenith isn't a flat fill
          col *= 0.96 + 0.08 * smoothstep(0.0, 0.6, el) * (0.5 + 0.5 * sin(d.x * 3.0 + d.z * 2.0));
          // (style) layered fells fading into the blue haze: nearer layers darker and bluer, far ones paler
          if (uRidge > 0.0) {
            float az = atan(d.z, d.x);
            float glowTint = uGlowAmt * (0.35 + 0.65 * pow(south, 3.0));
            vec3 haze = uHorizon + uGlow * glowTint * 0.5;
            for (int i = 0; i < 3; i++) {
              float fi = float(i);
              float top = mix(0.075, 0.03, fi * 0.5) * (0.35 + 0.65 * fell(az, 1.7 + fi * 3.9));
              float cover = 1.0 - smoothstep(top - 0.0025, top + 0.0015, d.y);
              // darker and less hazy for the nearer layers; mist pooled at each layer's foot
              vec3 rc = mix(haze, uZenith * 0.75, 0.16 + 0.17 * fi);
              rc = mix(rc, haze, 0.55 * (1.0 - smoothstep(0.0, top * 0.9 + 0.004, d.y)) * (1.0 - fi * 0.3));
              col = mix(col, rc, cover * uRidge);
            }
          }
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
    // (style) painted mid band + time-of-day glow hue + fell layers (fade into the cloud / snow haze)
    (u.uMid.value as THREE.Color).copy(MID_NIGHT).lerp(MID_TWI, t);
    if (quality.spec.styleLight) (u.uGlow.value as THREE.Color).copy(GLOW_AM).lerp(GLOW_PM, THREE.MathUtils.smoothstep(h, 10.5, 13.5));
    else (u.uGlow.value as THREE.Color).set("#f0a0b4");
    u.uPaint.value = quality.spec.styleLight ? 1 : 0;
    u.uRidge.value = quality.spec.styleLight ? (1 - 0.75 * weather.cloud) * (0.35 + 0.65 * weather.visibility) : 0;
    // weather: overcast flattens the dome (lit faintly by the village at night) and hides moon / stars
    const cl = weather.cloud;
    if (cl > 0) {
      (u.uMid.value as THREE.Color).lerp(_oc.copy(OVERCAST.night).lerp(OVERCAST.day, t), cl * 0.85); // (style)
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
    // (wx) blizzard: a whiteout. Pale grey-blue wall of snow (lit by the village at night), visibility ~120 m.
    const bz = weather.wxKind === "blizzard" ? (weather.wxK ?? 0) : 0;
    if (bz > 0.01) {
      _oc.set(0x3b4150).lerp(_bz.set(0x9aa3b4), t);
      this.fog.color.lerp(_oc, bz);
      (u.uHorizon.value as THREE.Color).lerp(_oc, bz);
      (u.uZenith.value as THREE.Color).lerp(_oc, bz * 0.85);
      (u.uMid.value as THREE.Color).lerp(_oc, bz);
      this.fog.far = THREE.MathUtils.lerp(this.fog.far, 130, bz);
      this.fog.near = THREE.MathUtils.lerp(this.fog.near, 4, bz);
      FOG_A[3] *= 1 + 2 * bz;
      u.uRidge.value *= 1 - bz;
    }
    // (wx) daylight: the low sun of a bluebird day / spring. Its arc widens with the season's daylight.
    const D = weather.daylight ?? 0;
    let S = 0;
    if (D > 0.01) {
      const len = weather.dayLen ?? 0;
      const half = 2.6 + 6 * len; // hours either side of noon
      S = D * THREE.MathUtils.smoothstep(half + 0.8 - Math.abs(h - 12), 0, 1.6);
      if (S > 0.001) {
        const elev = 0.035 + 0.6 * len * Math.max(0, 1 - Math.abs(h - 12) / (half + 1)); // radians: ~2° in kaamos, ~35° at a May noon
        const az = ((h - 12) / 12) * Math.PI * 0.9; // east in the morning, south at noon, west in the afternoon
        _sunDir.set(-Math.sin(az), elev, Math.cos(az)).normalize();
        (u.uZenith.value as THREE.Color).lerp(SUNNY.zenith, S);
        (u.uHorizon.value as THREE.Color).lerp(SUNNY.horizon, S * (1 - 0.4 * Math.max(0, D - 0.6)));
        (u.uMid.value as THREE.Color).lerp(SUNNY.mid, S);
        u.uGlowAmt.value = Math.max(u.uGlowAmt.value, 1.1 * S);
        u.uMoonAmt.value *= 1 - 0.85 * S; // the moon fades in daylight
        this.fog.color.copy(u.uHorizon.value as THREE.Color);
        this.fog.far = THREE.MathUtils.lerp(this.fog.far, SUNNY.fogFar * weather.visibility, S);
        this.fog.near = this.fog.far * 0.08;
        this.hemi.color.lerp(SUNNY.hemiSky, S);
        this.hemi.groundColor.lerp(SUNNY.hemiGround, S);
        this.hemi.intensity = THREE.MathUtils.lerp(this.hemi.intensity, SUNNY.hemiI, S);
        this.dir.color.lerp(SUNNY.dir, S);
        this.dir.intensity = THREE.MathUtils.lerp(this.dir.intensity, SUNNY.dirI * (1 - 0.7 * cl), S);
        this.dir.position.lerp(_sunDir.multiplyScalar(1000), S);
        this.twilight = Math.max(this.twilight, S);
      }
    }
    // (audit) early-December noon at 67.8° N: the sun is only ~0.3° below the horizon (civil twilight ~9-15 h), a bright
    // pastel sky with no stars. Stars fade out fully before the noon peak (was 1 - 0.95 t: ~5 % left, still visible).
    this.starMat.uniforms.uAlpha.value = (1 - THREE.MathUtils.smoothstep(Math.max(t, S), 0.3, 0.85)) * (1 - cl) * (1 - cl); // (wx) S
    this.auroraBase = (1 - Math.max(t, S)) * (1 - Math.max(t, S)); // (wx) S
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
