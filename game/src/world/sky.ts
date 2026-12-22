// Polar-night sky: gradient dome with moon, stars, aurora, lights and fog.
import * as THREE from "three";
import { CARTOON } from "../render/cartoon";
import { rng } from "./util";
import { FOG_A, FOG_B, SUN_DISC } from "../render/atmosphere";
import { Aurora } from "../render/aurora";
import { weather } from "../render/weather";
import { fallingSnowVisual, stormVisual } from "./stormVisual";
import { quality } from "../render/quality";
import { place } from "../place";
import { sunAltAz, type SunPos } from "../season/solar";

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
const TC = (h: string) => new THREE.Color(h);
const TOON_DAY = {
  zenith: TC("#1583e6"),
  mid: TC("#48bdf6"),
  horizon: TC("#c9f3f2"),
  glow: TC("#ffe9a8"),
  hemiSky: TC("#9cc6ff"),
  hemiGround: TC("#a39af5"),
  dir: TC("#fff1d2"),
};
const TOON_NIGHT = {
  zenith: TC("#160f56"),
  mid: TC("#2d2490"),
  horizon: TC("#5b45bd"),
  glow: TC("#8a5ad0"),
  hemiSky: TC("#6f78ff"),
  hemiGround: TC("#4a3fb8"),
  dir: TC("#b9c6ff"),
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
        uniform vec3 uMid;
        uniform float uRidge, uPaint;
        uniform vec3 uSunDir, uCloudLit, uCloudDark;
        uniform float uSunAmt, uCover, uOct, uCirrus;
        uniform vec2 uCloudOff;
        varying vec3 vDir;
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
          // drifting clouds on a flat deck: soft where thin, lit on the edge that faces the light, dark in the thick middle
          float cloudA = 0.0;
          if (${CARTOON}) {
            float az = atan(d.x, -d.z), aa = 0.0025;
            for (int i = 0; i < 9; i++) {
              float fi = float(i);
              float ca = -3.0 + fi * 0.7 + 0.25 * sin(fi * 12.3) + uCloudOff.x * 0.15;
              float ce = 0.2 + 0.13 * fract(fi * 0.618 + 0.2);
              float sz = 0.075 + 0.05 * fract(fi * 0.377);
              float da = mod(az - ca + 3.14159, 6.28318) - 3.14159;
              vec2 q = vec2(da * cos(ce), asin(d.y) - ce) / sz;
              if (abs(q.x) > 2.8 || abs(q.y) > 1.6) continue;
              float b = min(length(q) - 0.95, length(q - vec2(0.95, -0.22)) - 0.68);
              b = min(b, length(q - vec2(-0.98, -0.18)) - 0.72);
              b = min(b, length(q - vec2(1.7, -0.45)) - 0.42);
              b = min(b, length(q - vec2(-1.75, -0.42)) - 0.45);
              b = max(b, -0.72 - q.y);
              float up = min(length(q - vec2(-0.08, 0.16)) - 0.9, length(q - vec2(0.87, -0.06)) - 0.62);
              up = min(up, length(q - vec2(-1.06, -0.02)) - 0.66);
              up = min(up, min(length(q - vec2(1.64, -0.32)) - 0.38, length(q - vec2(-1.82, -0.28)) - 0.4));
              float w = aa / sz;
              float A = 1.0 - smoothstep(-w, w, b);
              vec3 cc = mix(mix(uCloudLit, uMid, 0.45), uCloudLit, 1.0 - smoothstep(-w, w, up));
              col = mix(col, cc, A * uCirrus);
              cloudA = max(cloudA, A * uCirrus);
            }
          } else if (d.y > 0.02) {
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
          if (!${CARTOON} && uCirrus > 0.0 && d.y > 0.05) {
            vec2 hp = d.xz / (d.y + 0.35) * vec2(0.6, 2.4) + uCloudOff * 0.6;
            float ci = vnoise(hp) * 0.6 + vnoise(hp * 2.1 + 3.7) * 0.4;
            float ca = smoothstep(0.5, 0.82, ci) * smoothstep(0.05, 0.3, d.y) * uCirrus * (1.0 - cloudA);
            vec3 cirrusCol = mix(uCloudLit, vec3(1.0, 0.86, 0.74), uSunAmt * pow(max(dot(d, uSunDir), 0.0), 3.0));
            col = mix(col, cirrusCol, ca * 0.55);
          }
          // the sun: a hard bright disc with a tight halo, hidden behind thick cloud
          float sm = dot(d, uSunDir);
          float sunVis = uSunAmt * step(0.0, d.y) * (1.0 - cloudA * 0.9);
          if (${CARTOON}) {
            float ang = acos(clamp(sm, -1.0, 1.0));
            col = mix(col, vec3(1.0, 0.95, 0.72), sunVis * 0.35 * (1.0 - smoothstep(0.155, 0.16, ang)));
            col = mix(col, vec3(1.0, 0.9, 0.5), sunVis * 0.55 * (1.0 - smoothstep(0.105, 0.11, ang)));
            col = mix(col, vec3(1.9, 1.5, 0.55), sunVis * (1.0 - smoothstep(0.066, 0.07, ang)));
          } else col += vec3(1.0, 0.93, 0.8) * sunVis * (smoothstep(0.99994, 0.999958, sm) * 7.0 + pow(max(sm, 0.0), 400.0) * 1.2 + pow(max(sm, 0.0), 40.0) * 0.1 + pow(max(sm, 0.0), 14.0) * 0.03)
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
              col = mix(col, rc, cover * uRidge);
            }
          }
          float m = dot(d, uMoonDir);
          if (${CARTOON}) {
            float bite = dot(d, normalize(uMoonDir + vec3(0.035, 0.03, -0.03)));
            float cres = smoothstep(0.9982, 0.9984, m) * (1.0 - smoothstep(0.9985, 0.9987, bite));
            col = mix(col, vec3(1.7, 1.5, 0.8), cres * min(1.0, uMoonAmt * 1.4 - 0.4));
          } else col += vec3(0.95, 0.97, 1.0) * uMoonAmt * (1.0 - cloudA) * (smoothstep(0.99975, 0.9999, m) * 2.5 + pow(max(m, 0.0), 900.0) * 0.3);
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
          gl_PointSize = ${CARTOON ? "step(0.8, seed) * (5.0 + big * 9.0)" : "1.4 + big * 1.6"};
          vB = (0.35 + 0.65 * fract(seed * 13.7)) * (0.75 + 0.25 * sin(uTime * (1.5 + seed * 4.0) + seed * 40.0));
          vB *= smoothstep(0.0, 0.25, position.y / 90.0);
        }`,
      fragmentShader: `
        uniform float uAlpha;
        varying float vB;
        void main() {
          vec2 c = gl_PointCoord - 0.5;
          float a = ${CARTOON ? "1.0 - smoothstep(0.62, 0.7, sqrt(abs(c.x)) + sqrt(abs(c.y)))" : "smoothstep(0.5, 0.1, length(c))"};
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
    this.starMat.uniforms.uAlpha.value = (1 - THREE.MathUtils.smoothstep(Math.max(t, S), 0.3, 0.85)) * (1 - cl) * (1 - cl);
    this.auroraBase = (1 - Math.max(t, S)) * (1 - Math.max(t, S));
    this.hemi.color.lerp(_aur, 0.18 * this.auroraVis());
    if (CARTOON) this.toonPalette(Math.max(t, S), cl);
  }

  private toonPalette(day: number, cl: number): void {
    const u = this.domeMat.uniforms;
    const N = TOON_NIGHT,
      D = TOON_DAY;
    const k = THREE.MathUtils.smoothstep(day, 0.05, 0.9);
    (u.uZenith.value as THREE.Color).lerp(_oc.copy(N.zenith).lerp(D.zenith, k), 1 - 0.6 * cl);
    (u.uMid.value as THREE.Color).lerp(_oc.copy(N.mid).lerp(D.mid, k), 1 - 0.6 * cl);
    (u.uHorizon.value as THREE.Color).lerp(_oc.copy(N.horizon).lerp(D.horizon, k), 1 - 0.6 * cl);
    (u.uGlow.value as THREE.Color).copy(N.glow).lerp(D.glow, k);
    u.uGlowAmt.value = 0.12;
    (u.uCloudLit.value as THREE.Color).set("#4a3fb0").lerp(_oc.set("#ffffff"), k);
    u.uCirrus.value = Math.max(0, (k - 0.3) / 0.7);
    this.fog.color.copy(u.uHorizon.value as THREE.Color);
    for (let i = 0; i < 3; i++) FOG_A[i] = 0;
    FOG_A[3] *= 0.55;
    this.hemi.color.copy(N.hemiSky).lerp(D.hemiSky, k);
    this.hemi.groundColor.copy(N.hemiGround).lerp(D.hemiGround, k);
    this.hemi.intensity = THREE.MathUtils.lerp(1.5, 1.65, k);
    this.dir.color.copy(N.dir).lerp(D.dir, k);
    this.dir.intensity = THREE.MathUtils.lerp(1.3, 3.1, k) * (1 - 0.6 * cl);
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
