// Polar-night sky: gradient dome with moon, stars, aurora, lights and fog.
import * as THREE from "three";
import { rng } from "./util";
import { FOG_A, FOG_B, SUN_DISC } from "../render/atmosphere";
import { Aurora } from "../render/aurora";
import { weather } from "../render/weather";
import { fallingSnowVisual, stormVisual } from "./stormVisual";
import { quality } from "../render/quality";
import { place } from "../place";
import { sunAltAz, type SunPos } from "../season/solar";
import { REALISTIC_ENABLED } from "../flags";
import { DAY } from "../realistic/film";
import { Atmosphere, SUN_E } from "../realistic/atmosphere";

const FAR_Z = "gl_Position.z = gl_Position.w * 0.999999;";

const NIGHT = {
  zenith: new THREE.Color("#02050f"),
  horizon: new THREE.Color("#0c1830"),
  hemiSky: new THREE.Color("#3a60a0"),
  hemiGround: new THREE.Color("#3a5688"),
  hemiI: 1.25,
  dir: new THREE.Color("#a8bdff"),
  dirI: 1.5,
  fogFar: 2600,
};
const TWILIGHT = {
  zenith: new THREE.Color("#163677"),
  horizon: new THREE.Color("#7a9cbe"),
  hemiSky: new THREE.Color("#8fb0dc"),
  hemiGround: new THREE.Color("#567092"),
  hemiI: 1.55,
  dir: new THREE.Color("#ffc6b8"),
  dirI: 1.25,
  fogFar: 4200,
};

const SUNNY = {
  zenith: new THREE.Color("#2f63b8"),
  horizon: new THREE.Color("#e6e0cc"),
  mid: new THREE.Color("#4f86cf"),
  hemiSky: new THREE.Color("#c2d8f4"),
  hemiGround: new THREE.Color("#a4b8c8"),
  hemiI: 1.9,
  dir: new THREE.Color("#ffd6b0"),
  dirI: 2.6,
  fogFar: 7000,
};
const LOW_SUN = {
  horizon: new THREE.Color("#f7ac74"),
  mid: new THREE.Color("#c48cc0"),
  zenith: new THREE.Color("#4a50b4"),
  hemiSky: new THREE.Color("#6c98ee"),
  hemiGround: new THREE.Color("#7f9ad8"),
  dir: new THREE.Color("#ff9448"),
  glow: new THREE.Color("#ffb47a"),
};
const _sunDir = new THREE.Vector3();
const _pos: SunPos = { alt: 0, az: 0 };
const DEG = Math.PI / 180;
const _bz = new THREE.Color();

const OVERCAST = {
  night: new THREE.Color("#1a1e2a"),
  nightH: new THREE.Color("#363440"),
  day: new THREE.Color("#4e5a72"),
  dayH: new THREE.Color("#717b90"),
};
const _oc = new THREE.Color();
const _aur = new THREE.Color("#5dffa0");
const MID_NIGHT = new THREE.Color("#081232");
const MID_TWI = new THREE.Color("#6a88b6");
const GLOW_AM = new THREE.Color("#f0d2a8");
const GLOW_PM = new THREE.Color("#f6e6b8");
const GLOW_DUSK = new THREE.Color("#f2967c");
// Cloud tops catch the light of whatever lights the sky: moon, low winter sun, high sun.
const CLOUD_LIT_NIGHT = new THREE.Color("#2c4068");
const CLOUD_LIT_TWI = new THREE.Color("#f0c8b0");
const CLOUD_LIT_SUN = new THREE.Color("#fff4e4");
const CLOUD_LIT_GREY = new THREE.Color("#8c94a4");

export class Sky {
  readonly group = new THREE.Group();
  readonly hemi: THREE.HemisphereLight;
  readonly dir: THREE.DirectionalLight;
  readonly fog: THREE.Fog;
  private dome: THREE.Mesh;
  private domeMat: THREE.ShaderMaterial;
  private starMat: THREE.ShaderMaterial;
  private aurora: Aurora;
  private air = REALISTIC_ENABLED ? new Atmosphere() : null;
  private sunDir = new THREE.Vector3(0, 0.04, 1).normalize();
  private moonDir = new THREE.Vector3(0.55, 0.38, 0.55).normalize();
  private southDir = new THREE.Vector3(0.3, 0.3, 1).normalize();
  private time = 0;
  private cloudX = 0;
  private cloudZ = 0;
  private auroraBase = 1;
  twilight = 0;

  constructor(scene: THREE.Scene) {
    this.group.name = "sky";
    this.domeMat = new THREE.ShaderMaterial({
      uniforms: {
        uZenith: { value: new THREE.Color() },
        uHorizon: { value: new THREE.Color() },
        uGlow: { value: new THREE.Color("#f0aa98") },
        uGlowAmt: { value: 0 },
        uMoonDir: { value: this.moonDir },
        uMoonAmt: { value: 1 },
        uMid: { value: new THREE.Color() },
        uRidge: { value: 1 },
        uPaint: { value: quality.spec.styleLight ? 1 : 0 },
        uSunDir: { value: this.sunDir },
        uSunAmt: { value: 0 },
        uCover: { value: 0.3 },
        uOct: { value: quality.tier === "low" ? 3 : 5 },
        uCloudOff: { value: new THREE.Vector2() },
        uCloudLit: { value: new THREE.Color() },
        uCloudDark: { value: new THREE.Color() },
        uCirrus: { value: 0 },
        uAir: { value: this.air?.texture ?? null },
        uReal: { value: 0 },
        uSnowLit: { value: new THREE.Color() },
      },
      defines: REALISTIC_ENABLED ? { REAL_SKY: 1 } : {},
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
        uniform vec3 uMid;
        uniform float uRidge, uPaint;
        uniform vec3 uSunDir, uCloudLit, uCloudDark;
        uniform float uSunAmt, uCover, uOct, uCirrus;
        uniform vec2 uCloudOff;
        varying vec3 vDir;
        uniform sampler2D uAir;
        uniform float uReal;
        uniform vec3 uSnowLit;
        float hash(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }
        float vnoise(vec2 p) {
          vec2 i = floor(p), f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
        }
        float cloudDens(vec2 p) {
          float a = 0.5, s = 0.0;
          for (int i = 0; i < 5; i++) {
            if (float(i) >= uOct) break;
            s += a * vnoise(p);
            p = p * 2.03 + vec2(17.1, 9.2);
            a *= 0.5;
          }
          return s;
        }
        // periodic fell profile along the azimuth (integer frequencies wrap seamlessly)
        float fell(float a, float s) {
          float h = 0.5 * sin(a * 3.0 + s) + 0.3 * sin(a * 7.0 + s * 2.3) + 0.17 * sin(a * 13.0 + s * 4.1) + 0.08 * sin(a * 29.0 + s * 1.7);
          return h * 0.5 + 0.5;
        }
        void main() {
          vec3 d = normalize(vDir);
          float el = max(d.y, 0.0);
          vec3 col = mix(uHorizon, uZenith, pow(el, 0.45));
          if (uPaint > 0.0) {
            // painted gradient: horizon -> soft mid band -> zenith, with faint brush-like steps
            float e2 = pow(el, 0.45);
            float st = (floor(e2 * 9.0) + smoothstep(0.2, 0.8, fract(e2 * 9.0))) / 9.0;
            e2 = mix(e2, st, 0.35);
            vec3 painted = e2 < 0.3 ? mix(uHorizon, uMid, smoothstep(0.0, 0.3, e2)) : mix(uMid, uZenith, smoothstep(0.3, 1.0, e2));
            col = mix(col, painted, uPaint);
          }
          vec3 flat_ = normalize(vec3(d.x, 0.0, d.z) + vec3(0.0, 0.0, 1e-4));
          float south = max(dot(flat_, vec3(0.0, 0.0, 1.0)), 0.0);
          col += uGlow * uGlowAmt * (0.15 + 0.65 * pow(south, 3.0)) * exp(-el * 7.0);
          // the hidden sun: a warm, wide hotspot just under the southern horizon
          col += vec3(1.0, 0.62, 0.38) * uGlowAmt * 0.55 * pow(south, 10.0) * exp(-el * 12.0);
          // faint high-altitude veil so the zenith isn't a flat fill
          col *= 0.96 + 0.08 * smoothstep(0.0, 0.6, el) * (0.5 + 0.5 * sin(d.x * 3.0 + d.z * 2.0));
          #ifdef REAL_SKY
          vec3 air = vec3(0.0);
          {
            float ph = acos(clamp(dot(flat_.xz, normalize(uSunDir.xz + vec2(1e-5))), -1.0, 1.0)) / 3.14159265;
            air = texture2D(uAir, vec2(ph, sqrt(asin(clamp(d.y, 0.0, 1.0)) / 1.5707963))).rgb;
            col = mix(col, air, uReal);
          }
          #endif
          // drifting clouds on a flat deck: soft where thin, lit on the edge that faces the light, dark in the thick middle
          float cloudA = 0.0;
          if (d.y > 0.02) {
            vec2 cp = d.xz / (d.y + 0.14) * 0.85 + uCloudOff;
            float cd = cloudDens(cp);
            // no cover at all means a cloudless sky: stars and aurora are drawn over the dome and must not show through patches
            float th = mix(1.0, mix(0.66, 0.34, uCover), smoothstep(0.0, 0.1, uCover));
            float thick = smoothstep(th, th + 0.3, cd);
            cloudA = smoothstep(th, th + 0.14, cd) * smoothstep(0.02, 0.16, d.y);
            vec2 toLight = normalize(uSunAmt > 0.01 ? uSunDir.xz + vec2(1e-4) : uMoonDir.xz);
            if (cloudA > 0.0) {
              float lit = uOct > 4.0 ? clamp((cd - cloudDens(cp + toLight * 0.1)) * 6.0 + 0.5, 0.0, 1.0) : 0.5;
              vec3 cc = mix(uCloudLit, uCloudDark, clamp(0.55 * thick + 0.45 * (1.0 - lit), 0.0, 1.0));
              // silver edges around the sun
              cc += vec3(1.0, 0.9, 0.72) * uSunAmt * pow(max(dot(d, uSunDir), 0.0), 8.0) * (1.0 - thick) * 0.7;
              col = mix(col, cc, cloudA * 0.94);
            }
          }
          // high thin cirrus: long streaks stretched along the wind, only where the sky is not already overcast
          if (uCirrus > 0.0 && d.y > 0.05) {
            vec2 hp = d.xz / (d.y + 0.35) * vec2(0.6, 2.4) + uCloudOff * 0.6;
            float ci = vnoise(hp) * 0.6 + vnoise(hp * 2.1 + 3.7) * 0.4;
            float ca = smoothstep(0.5, 0.82, ci) * smoothstep(0.05, 0.3, d.y) * uCirrus * (1.0 - cloudA);
            vec3 cirrusCol = mix(uCloudLit, vec3(1.0, 0.86, 0.74), uSunAmt * pow(max(dot(d, uSunDir), 0.0), 3.0));
            col = mix(col, cirrusCol, ca * 0.55);
          }
          // the sun: a hard bright disc with a tight halo, hidden behind thick cloud
          float sm = dot(d, uSunDir);
          float sunVis = uSunAmt * step(0.0, d.y) * (1.0 - cloudA * 0.9);
          col += vec3(1.0, 0.93, 0.8) * sunVis * (smoothstep(0.99994, 0.999958, sm) * 7.0 + pow(max(sm, 0.0), 400.0) * 1.2 + pow(max(sm, 0.0), 40.0) * 0.1 + pow(max(sm, 0.0), 14.0) * 0.03)
            + vec3(1.0, 0.72, 0.45) * uSunAmt * (1.0 - cloudA * 0.6) * pow(max(sm, 0.0), 5.0) * 0.05;
          // layered fells fading into the blue haze: nearer layers darker and bluer, far ones paler
          if (uRidge > 0.0 && d.y < 0.107) {
            float az = atan(d.z, d.x);
            float glowTint = uGlowAmt * (0.35 + 0.65 * pow(south, 3.0));
            vec3 haze = uHorizon + uGlow * glowTint * 0.5;
            float lit0 = max(-dot(flat_.xz, normalize(uSunDir.xz + vec2(1e-4))), 0.0);
            for (int i = 0; i < 4; i++) {
              float fi = float(i);
              float fh = fell(az, 1.7 + fi * 3.9);
              float plateau = smoothstep(0.3, 0.68, fh);
              float top = mix(0.105, 0.04, fi / 3.0) * (0.35 + 0.65 * mix(fh, plateau, 0.7));
              float cover = 1.0 - smoothstep(top - 0.0016, top + 0.0012, d.y);
              vec3 rc = mix(haze, uZenith * 0.7, 0.2 + 0.17 * fi);
              float foot = 1.0 - smoothstep(0.0, top * 0.9 + 0.004, d.y);
              float rel = clamp(d.y / top, 0.0, 1.0);
              float gully = sin(az * (90.0 + fi * 40.0) + fh * 9.0) * sin(az * 61.0 + fi * 5.0);
              rc *= 1.0 - 0.025 * gully * smoothstep(0.35, 0.95, rel) * (1.0 - fi * 0.2);
              rc = mix(rc, rc * vec3(0.8, 0.86, 0.92), smoothstep(0.55, 0.15, rel) * 0.55);
              rc = mix(rc, haze, 0.55 * foot * (1.0 - fi * 0.25));
              rc = mix(rc, vec3(0.96, 0.9, 0.84), uSunAmt * lit0 * smoothstep(top * 0.45, top, d.y) * 0.45 * (1.0 - fi * 0.25));
              #ifdef REAL_SKY
              float n = vnoise(vec2(az * 70.0 + fi * 13.0, d.y * 900.0)) * 0.5 + vnoise(vec2(az * 260.0, d.y * 2600.0)) * 0.5;
              float rt = mix(0.07, 0.026, fi / 3.0) * (0.3 + 0.7 * fh) + (vnoise(vec2(az * 40.0, fi)) - 0.5) * 0.0018;
              cover = 1.0 - smoothstep(rt - 0.0006, rt + 0.0006, d.y);
              float bare = smoothstep(0.5, 0.72, clamp(d.y / 0.05, 0.0, 1.4) + (n - 0.5) * 0.5);
              vec3 land = uSnowLit * mix(vec3(0.13, 0.15, 0.17) * (0.7 + 0.7 * n), vec3(0.8) * (0.75 + 0.35 * lit0 + 0.2 * (n - 0.5)), bare);
              vec3 far = mix(land, mix(col, air, 0.5), 0.86 - 0.14 * fi);
              rc = mix(rc, far, uReal);
              #endif
              col = mix(col, rc, cover * uRidge);
            }
          }
          float m = dot(d, uMoonDir);
          col += vec3(0.95, 0.97, 1.0) * uMoonAmt * (1.0 - cloudA) * (smoothstep(0.99975, 0.9999, m) * 2.5 + pow(max(m, 0.0), 900.0) * 0.3);
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(100, 48, 24), this.domeMat);
    this.dome.renderOrder = 1000;
    this.dome.frustumCulled = false;
    this.group.add(this.dome);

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

    this.aurora = new Aurora(quality.tier === "low");
    this.group.add(this.aurora.mesh);

    scene.add(this.group);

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
    // Twilight is the sun between 13 and 3 degrees below the horizon, whatever the season's day length.
    const dh0 = ((((h - (weather.sunNoon ?? 12) + 12) % 24) + 24) % 24) - 12;
    const sunDeg = sunAltAz(place.latitude, weather.sunElev ?? -0.03, dh0, _pos).alt / DEG;
    const x = (sunDeg + 13) / 10;
    const t = THREE.MathUtils.smoothstep(Math.min(Math.max(x, 0), 1), 0, 1);
    this.twilight = t;
    const u = this.domeMat.uniforms;
    (u.uZenith.value as THREE.Color).copy(NIGHT.zenith).lerp(TWILIGHT.zenith, t);
    (u.uHorizon.value as THREE.Color).copy(NIGHT.horizon).lerp(TWILIGHT.horizon, t);
    u.uGlowAmt.value = t * 0.9 + 0.4 * (1 - THREE.MathUtils.smoothstep(Math.abs(sunDeg + 2), 0, 8));
    u.uMoonAmt.value = 1 - 0.6 * t;
    (u.uMid.value as THREE.Color).copy(MID_NIGHT).lerp(MID_TWI, t);
    if (quality.spec.styleLight) {
      (u.uGlow.value as THREE.Color).copy(GLOW_AM).lerp(GLOW_PM, THREE.MathUtils.smoothstep(h, 10.5, 13.5));
      (u.uGlow.value as THREE.Color).lerp(GLOW_DUSK, 1 - THREE.MathUtils.smoothstep(sunDeg, 0, 12));
    } else (u.uGlow.value as THREE.Color).set("#f0aa98");
    u.uPaint.value = quality.spec.styleLight ? 1 : 0;
    u.uRidge.value = (1 - 0.75 * weather.cloud) * (0.35 + 0.65 * weather.visibility);
    const cl = weather.cloud;
    if (cl > 0) {
      (u.uMid.value as THREE.Color).lerp(_oc.copy(OVERCAST.night).lerp(OVERCAST.day, t), cl * 0.85);
      (u.uZenith.value as THREE.Color).lerp(_oc.copy(OVERCAST.night).lerp(OVERCAST.day, t), cl * 0.85);
      (u.uHorizon.value as THREE.Color).lerp(_oc.copy(OVERCAST.nightH).lerp(OVERCAST.dayH, t), cl * 0.8);
      u.uGlowAmt.value *= 1 - 0.7 * cl;
      u.uMoonAmt.value *= 1 - cl;
    }
    this.fog.color.copy(u.uHorizon.value as THREE.Color);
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
    this.fog.far *= weather.visibility;
    FOG_A[3] *= 1 + 3 * weather.snow;
    this.fog.near = this.fog.far * 0.08;
    this.hemi.color.copy(NIGHT.hemiSky).lerp(TWILIGHT.hemiSky, t);
    this.hemi.groundColor.copy(NIGHT.hemiGround).lerp(TWILIGHT.hemiGround, t);
    this.hemi.intensity = THREE.MathUtils.lerp(NIGHT.hemiI, TWILIGHT.hemiI, t);
    this.dir.color.copy(NIGHT.dir).lerp(TWILIGHT.dir, t);
    this.dir.intensity = THREE.MathUtils.lerp(NIGHT.dirI, TWILIGHT.dirI, t);
    this.dir.intensity *= 1 - 0.55 * cl;
    this.dir.position.copy(this.moonDir).lerp(this.southDir, t).normalize().multiplyScalar(1000);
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
    const D = weather.daylight ?? 0;
    let S = 0;
    if (D > 0.01) {
      // Real sunrise and sunset for the date; the sun's path is centred on solar noon, not on 12:00.
      const half = Math.max(weather.sunHalf ?? 0, 2.6); // never shorter than the midwinter bluebird window
      const noon = weather.sunNoon ?? 12;
      const dh = ((((h - noon + 12) % 24) + 24) % 24) - 12; // hours from solar noon, wrapped so the midnight sun holds across 00:00
      const dn = Math.abs(dh);
      // The bluebird window still holds at least 2.6 h either side of noon.
      sunAltAz(place.latitude, Math.max(weather.sunElev ?? 0.035, 0.035), dh, _pos);
      S = D * Math.max(THREE.MathUtils.smoothstep(_pos.alt / DEG, -1, 5), THREE.MathUtils.smoothstep(half + 0.8 - dn, 0, 1.6));
      if (S > 0.001) {
        const elev = Math.max(_pos.alt, 0.035);
        const az = _pos.az;
        // The horizontal part has length 1, so the height component is tan(elevation), not the angle itself.
        _sunDir.set(-Math.sin(az), Math.tan(elev), Math.cos(az)).normalize();
        (u.uZenith.value as THREE.Color).lerp(SUNNY.zenith, S);
        (u.uHorizon.value as THREE.Color).lerp(SUNNY.horizon, S * (1 - 0.4 * Math.max(0, D - 0.6)));
        (u.uMid.value as THREE.Color).lerp(SUNNY.mid, S);
        const low = S * (1 - cl) * (1 - bz) * (1 - THREE.MathUtils.smoothstep(_pos.alt / DEG, 5, 16));
        (u.uHorizon.value as THREE.Color).lerp(LOW_SUN.horizon, low * 0.95);
        (u.uMid.value as THREE.Color).lerp(LOW_SUN.mid, low * 0.7);
        (u.uZenith.value as THREE.Color).lerp(LOW_SUN.zenith, low * 0.6);
        (u.uGlow.value as THREE.Color).lerp(LOW_SUN.glow, low);
        u.uGlowAmt.value = Math.max(u.uGlowAmt.value, 0.75 * S);
        u.uMoonAmt.value *= 1 - 0.85 * S;
        this.fog.color.copy(u.uHorizon.value as THREE.Color);
        this.fog.far = THREE.MathUtils.lerp(this.fog.far, SUNNY.fogFar * weather.visibility, S);
        this.fog.near = this.fog.far * 0.08;
        this.hemi.color.lerp(SUNNY.hemiSky, S);
        this.hemi.groundColor.lerp(SUNNY.hemiGround, S);
        this.hemi.color.lerp(LOW_SUN.hemiSky, low * 0.9);
        this.hemi.groundColor.lerp(LOW_SUN.hemiGround, low * 0.9);
        this.hemi.intensity = THREE.MathUtils.lerp(this.hemi.intensity, SUNNY.hemiI, S);
        this.dir.color.lerp(SUNNY.dir, S).lerp(LOW_SUN.dir, low);
        this.dir.intensity = THREE.MathUtils.lerp(this.dir.intensity, SUNNY.dirI * (1 - 0.7 * cl), S);
        this.dir.position.lerp(_sunDir.multiplyScalar(1000), S);
        this.twilight = Math.max(this.twilight, S);
      }
    }
    // Apply snow visibility after the sun has chosen the sky palette and clear-air range.
    const snow = THREE.MathUtils.smoothstep(fallingSnowVisual(), 0.26, 0.83);
    const storm = stormVisual(bz);
    if (snow > 0 || storm > 0) {
      this.fog.far *= 1 - snow * 0.38;
      this.fog.far = THREE.MathUtils.lerp(this.fog.far, Math.min(this.fog.far, 70), storm);
      this.fog.near = THREE.MathUtils.lerp(this.fog.far * 0.08, 4, storm);
      const veil = Math.max(snow * 0.25, storm * 0.9);
      _oc.set(0x2d394e).lerp(_bz.set(0xb7c4d2), t);
      this.fog.color.lerp(_oc, veil);
      (u.uHorizon.value as THREE.Color).copy(this.fog.color);
      (u.uMid.value as THREE.Color).lerp(this.fog.color, veil * 0.74);
      (u.uZenith.value as THREE.Color).lerp(this.fog.color, veil * 0.78);
      u.uRidge.value *= 1 - storm;
      u.uGlowAmt.value *= 1 - veil;
      for (let i = 0; i < 3; i++) FOG_A[i] *= 1 - veil;
    }
    SUN_DISC.amount = S;
    // The disc is hidden by overcast and blizzard, and stays down while the real sun is below the horizon (the light's height is clamped).
    u.uSunAmt.value = S * (1 - cl) * (1 - cl) * (1 - bz) * THREE.MathUtils.smoothstep(_pos.alt / DEG, 0, 1.5);
    if (S > 0.001) this.sunDir.copy(_sunDir).normalize();
    this.setClouds(t, S, cl, bz);
    if (this.air) this.setRealLight(this.air, S * (1 - cl) * (1 - bz) * (1 - storm), Math.max(_pos.alt, 0.035), t, cl * (1 - storm));
    this.starMat.uniforms.uAlpha.value = (1 - THREE.MathUtils.smoothstep(Math.max(t, S), 0.3, 0.85)) * (1 - cl) * (1 - cl);
    this.auroraBase = (1 - Math.max(t, S)) * (1 - Math.max(t, S));
    this.hemi.color.lerp(_aur, 0.18 * this.auroraVis());
  }

  private setRealLight(air: Atmosphere, k: number, alt: number, t: number, cover: number): void {
    const u = this.domeMat.uniforms;
    u.uReal.value = k;
    DAY.level = Math.max(t, k);
    const night = 1 - Math.max(t, k);
    this.hemi.intensity *= 1 - 0.62 * night;
    this.hemi.color.lerp(_oc.setRGB(0.1, 0.14, 0.24), 0.75 * night);
    this.hemi.groundColor.lerp(_oc.setRGB(0.09, 0.11, 0.17), 0.75 * night);
    this.dir.intensity *= 1 - 0.55 * night;
    this.dir.color.lerp(_oc.setRGB(0.72, 0.82, 1), 0.8 * night);
    for (const c of [u.uHorizon.value, u.uMid.value, u.uZenith.value] as THREE.Color[]) c.lerp(_oc.setRGB(0.004, 0.007, 0.016), 0.6 * night);
    this.fog.color.lerp(_oc.setRGB(0.008, 0.012, 0.022), 0.6 * night);
    u.uPaint.value *= 1 - cover;
    DAY.cover = cover;
    if (cover > 0.001) {
      // a closed deck: flat grey-green daylight, and after dark the village's own lamps thrown back by the cloud
      const e = 0.05 + 1.25 * t * t;
      const day = (a: number, b: number, d: number, na: number, nb: number, nd: number, m: number) =>
        _oc.setRGB(a * e * m + na * (1 - t), b * e * m + nb * (1 - t), d * e * m + nd * (1 - t));
      this.hemi.color.lerp(day(0.9, 1, 1.03, 0.085, 0.064, 0.046, 1), cover);
      this.hemi.groundColor.lerp(day(0.86, 0.95, 0.96, 0.07, 0.05, 0.034, 0.62), cover);
      this.hemi.intensity = THREE.MathUtils.lerp(this.hemi.intensity, 1, cover);
      this.dir.intensity *= 1 - 0.93 * cover;
      (u.uHorizon.value as THREE.Color).lerp(day(0.9, 1, 1.03, 0.034, 0.022, 0.0125, 0.27), cover);
      (u.uZenith.value as THREE.Color).lerp(day(0.86, 0.99, 1.05, 0.012, 0.01, 0.009, 0.33), cover);
      (u.uMid.value as THREE.Color).copy(u.uHorizon.value as THREE.Color).lerp(u.uZenith.value as THREE.Color, 0.5);
      (u.uCloudLit.value as THREE.Color).lerp(day(0.9, 1, 1.02, 0.027, 0.018, 0.011, 0.31), cover);
      (u.uCloudDark.value as THREE.Color).lerp(day(0.86, 0.98, 1.05, 0.016, 0.012, 0.009, 0.24), cover);
      this.fog.color.lerp(u.uHorizon.value as THREE.Color, cover);
      for (let i = 0; i < 3; i++) FOG_A[i] *= 1 - cover;
      FOG_A[3] = THREE.MathUtils.lerp(FOG_A[3], 0.0011, cover);
      this.fog.far = THREE.MathUtils.lerp(this.fog.far, 3200, cover);
      this.fog.near = this.fog.far * 0.03;
      u.uGlowAmt.value *= 1 - cover;
      u.uRidge.value *= 1 - 0.8 * cover;
    }
    if (k < 0.001) return;
    air.update(alt);
    this.dir.color.lerp(_oc.copy(air.sun).multiplyScalar(1 / SUN_E), k);
    this.dir.intensity = THREE.MathUtils.lerp(this.dir.intensity, SUN_E, k);
    this.hemi.color.lerp(air.skyLight, k);
    this.hemi.groundColor.lerp(air.bounce, k);
    this.hemi.intensity = THREE.MathUtils.lerp(this.hemi.intensity, 1, k);
    this.fog.color.lerp(air.horizon, k);
    FOG_A[0] = THREE.MathUtils.lerp(FOG_A[0], air.sunward.r, k);
    FOG_A[1] = THREE.MathUtils.lerp(FOG_A[1], air.sunward.g, k);
    FOG_A[2] = THREE.MathUtils.lerp(FOG_A[2], air.sunward.b, k);
    FOG_A[3] *= 1 - 0.55 * k;
    this.fog.far = THREE.MathUtils.lerp(this.fog.far, 14000, k);
    this.fog.near = this.fog.far * 0.08;
    const snow = u.uSnowLit.value as THREE.Color;
    snow.copy(air.bounce).multiplyScalar(1 / (0.62 * Math.PI));
    (u.uCloudLit.value as THREE.Color).lerp(_oc.copy(air.sun).multiplyScalar(0.16).add(air.horizon), k * 0.8);
    (u.uCloudDark.value as THREE.Color).lerp(_oc.copy(air.horizon).multiplyScalar(0.7), k);
    u.uGlowAmt.value *= 1 - k;
  }

  get zenithColor(): THREE.Color {
    return this.domeMat.uniforms.uZenith.value;
  }

  private setClouds(t: number, s: number, cl: number, bz: number): void {
    const u = this.domeMat.uniforms;
    const lit = u.uCloudLit.value as THREE.Color;
    lit
      .copy(CLOUD_LIT_NIGHT)
      .lerp(CLOUD_LIT_TWI, t)
      .lerp(CLOUD_LIT_SUN, s)
      .lerp(CLOUD_LIT_GREY, cl * 0.6)
      .lerp(_oc.set(0x9aa3b4), bz);
    (u.uCloudDark.value as THREE.Color)
      .copy(u.uMid.value as THREE.Color)
      .multiplyScalar(0.8)
      .lerp(lit, 0.12);
    // wisps only by day: at night a clear sky stays cloudless, so the stars and aurora drawn over the dome are not covered
    u.uCover.value = 0.92 * cl + 0.18 * (1 - cl) * Math.max(t, s);
    u.uOct.value = quality.tier === "low" ? 3 : 5;
    // thin streaks by day and at dusk; a thick deck or a storm replaces them, and a night sky stays clear for the stars
    u.uCirrus.value = Math.max(t, s) * (1 - cl) * (1 - bz) * 0.8;
  }

  private auroraVis(): number {
    const clear = 1 - weather.cloud;
    return this.auroraBase * weather.activity * clear * clear;
  }

  update(dt: number, camera: THREE.Camera): void {
    this.time += dt;
    this.group.position.copy(camera.position);
    this.starMat.uniforms.uTime.value = this.time;
    this.cloudX += dt * (0.004 + 0.003 * weather.windX);
    this.cloudZ += dt * (0.0015 + 0.003 * weather.windZ);
    (this.domeMat.uniforms.uCloudOff.value as THREE.Vector2).set(this.cloudX, this.cloudZ);
    this.aurora.setLow(quality.tier === "low");
    this.aurora.update(dt, this.auroraVis(), weather.activity);
  }
}
