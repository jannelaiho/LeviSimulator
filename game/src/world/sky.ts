// Polar-night sky: gradient dome with moon, stars, aurora, lights and fog.
import * as THREE from "three";
import { type ArtSkyFrame, artMaterial, artOnSky, artValue } from "../art/hooks";
import { rng } from "./util";
import { BRIGHT_STARS, equatorial, Heavens } from "./heavens";
import { makeSkylineTexture, SKYLINE_GLSL, skylineSlope } from "./skyline";
import { FOG_A, FOG_B, SUN_DISC } from "../render/atmosphere";
import { lowGradeUniforms } from "../render/lowGrade";
import { Aurora } from "../render/aurora";
import { weather } from "../render/weather";
import { fallingSnowVisual, stormVisual } from "./stormVisual";
import { quality } from "../render/quality";
import { place } from "../place";
import { lowSunShare, sunEdge } from "../season/firstSunrise";
import { OUTSIDE } from "./outside";
import { power } from "./power";
import { sunAltAz, type SunPos, twilightOf } from "../season/solar";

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

const POLAR_NOON = {
  hemiSky: new THREE.Color("#b4cbea"),
  hemiGround: new THREE.Color("#8ea4c0"),
  hemiI: 2.6,
  dir: new THREE.Color("#fff0e4"),
  dirI: 2.2,
  snow: 0.7,
};

const SUNNY = {
  zenith: new THREE.Color("#2f63b8"),
  horizon: new THREE.Color("#e6e0cc"),
  mid: new THREE.Color("#4f86cf"),
  hemiSky: new THREE.Color("#bfd6f6"),
  hemiGround: new THREE.Color("#a8b8c8"),
  hemiI: 3.0,
  dir: new THREE.Color("#ffeeda"),
  dirI: 4.4,
  fogFar: 7000,
};
const LOW_SUN = {
  horizon: new THREE.Color("#f7ac74"),
  mid: new THREE.Color("#b79cc6"),
  zenith: new THREE.Color("#3f5ab6"),
  hemiSky: new THREE.Color("#8cb0ee"),
  hemiGround: new THREE.Color("#8ea6d6"),
  dir: new THREE.Color("#ffb074"),
  glow: new THREE.Color("#ffb47a"),
};
const DISC_EDGE = [0.99994, 0.999958] as const;
const LOW_DISC_EDGE = [0.99974, 0.9998] as const;
const SUN_DISC_R = 0.0215;
const EDGE_LIGHT_SLOPE = 0.05;
const EDGE_GLARE = 1.6;
const FELL_SHADE_M = 400;
const FELL_LIT_M = 530;
const SHADE_DROPS_M = 700;
const LIT_DROPS_M = 330;
const SEEN = 0.003; // a step of a screen colour is about 0.008 of it
const _light = new Array<number>(20).fill(0);
const SUN_TOP_DEG = 0.833;
const SUN_LIFT = artValue("sunLift", 0.5);
const _sunDir = new THREE.Vector3();
const _pos: SunPos = { alt: 0, az: 0 };
const DEG = Math.PI / 180;
const _bz = new THREE.Color();
const FIRST_NIGHT = "2026-12-23";
const NIGHT_LIGHT_SLOPE = 0.49;
const FAINT_STARS = 2000;

const OVERCAST = {
  night: new THREE.Color("#1a1e2a"),
  nightH: new THREE.Color("#363440"),
  day: new THREE.Color("#4e5a72"),
  dayH: new THREE.Color("#717b90"),
};
const DAY_CLOUD = {
  zenith: new THREE.Color("#7d8591"),
  mid: new THREE.Color("#8f97a2"),
  horizon: new THREE.Color("#a8aeb7"),
  lit: new THREE.Color("#a9afb8"),
  hemiSky: new THREE.Color("#d3d8df"),
  hemiGround: new THREE.Color("#aeb4bc"),
  hemiI: 2.7,
  dir: new THREE.Color("#e2e5ea"),
};
const _oc = new THREE.Color();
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

/** How much of the light of the sky, and of the sun or moon, comes back from the snow a window shows. */
const SNOW_SKY = 0.8 / Math.PI;
const SNOW_SUN = 0.35 / Math.PI;
const SPRUCE = new THREE.Color("#4f5a55");
const AURORA_LIGHT = { color: new THREE.Color("#5dffa0"), amount: 0.18 };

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
  private readonly heavens = new Heavens();
  private skyDate = "";
  private readonly nightLight = new THREE.Vector3(0, NIGHT_LIGHT_SLOPE, 1);
  private readonly stars: THREE.Points;
  private southDir = new THREE.Vector3(0.3, 0.3, 1).normalize();
  private time = 0;
  private cloudX = 0;
  private cloudZ = 0;
  private auroraBase = 1;
  private readonly artOnSky = artOnSky();
  private readonly artSky: ArtSkyFrame;
  twilight = 0;
  sunUp = 0;
  sunDeg = 0;
  private wisps = 1;
  private inSun = 1;

  constructor(scene: THREE.Scene) {
    this.group.name = "sky";
    this.domeMat = new THREE.ShaderMaterial({
      uniforms: {
        ...lowGradeUniforms(),
        uZenith: { value: new THREE.Color() },
        uHorizon: { value: new THREE.Color() },
        uGlow: { value: new THREE.Color("#f0aa98") },
        uGlowAmt: { value: 0 },
        uMoonDir: { value: this.heavens.toMoon },
        uMoonSun: { value: this.heavens.toSun },
        uMoonAmt: { value: 1 },
        uMid: { value: new THREE.Color() },
        uRidge: { value: 1 },
        uSunDir: { value: this.sunDir },
        uSunAmt: { value: 0 },
        uDisc: { value: new THREE.Vector2(...DISC_EDGE) },
        uCover: { value: 0.3 },
        uOct: { value: quality.tier === "low" ? 3 : 5 },
        uCloudOff: { value: new THREE.Vector2() },
        uCloudLit: { value: new THREE.Color() },
        uCloudDark: { value: new THREE.Color() },
        uCirrus: { value: 0 },
        uSkyline: { value: makeSkylineTexture() },
        uEye: { value: new THREE.Vector3() },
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
        uniform float uRidge;
        uniform vec3 uSunDir, uCloudLit, uCloudDark;
        uniform float uSunAmt, uCover, uOct, uCirrus;
        uniform vec2 uCloudOff, uDisc;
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
        ${SKYLINE_GLSL}
        void main() {
          vec3 d = normalize(vDir);
          float el = max(d.y, 0.0);
          // painted gradient: horizon -> soft mid band -> zenith, with faint brush-like steps
          float e2 = pow(el, 0.45);
          float st = (floor(e2 * 9.0) + smoothstep(0.2, 0.8, fract(e2 * 9.0))) / 9.0;
          e2 = mix(e2, st, 0.35);
          vec3 col = e2 < 0.3 ? mix(uHorizon, uMid, smoothstep(0.0, 0.3, e2)) : mix(uMid, uZenith, smoothstep(0.3, 1.0, e2));
          vec3 flat_ = normalize(vec3(d.x, 0.0, d.z) + vec3(0.0, 0.0, 1e-4));
          float south = max(dot(flat_, vec3(0.0, 0.0, 1.0)), 0.0);
          col += uGlow * uGlowAmt * (0.15 + 0.65 * pow(south, 3.0)) * exp(-el * 7.0);
          // the hidden sun: a warm, wide hotspot just under the southern horizon
          col += vec3(1.0, 0.62, 0.38) * uGlowAmt * 0.55 * pow(south, 10.0) * exp(-el * 12.0);
          // faint high-altitude veil so the zenith isn't a flat fill
          col *= 0.96 + 0.08 * smoothstep(0.0, 0.6, el) * (0.5 + 0.5 * sin(d.x * 3.0 + d.z * 2.0));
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
          float sunVis = uSunAmt * step(-0.03, d.y) * (1.0 - cloudA * 0.9);
          col += vec3(1.0, 0.93, 0.8) * sunVis * (smoothstep(uDisc.x, uDisc.y, sm) * 7.0 + pow(max(sm, 0.0), 400.0) * 1.2 + pow(max(sm, 0.0), 40.0) * 0.1 + pow(max(sm, 0.0), 14.0) * 0.03)
            + vec3(1.0, 0.72, 0.45) * uSunAmt * (1.0 - cloudA * 0.6) * pow(max(sm, 0.0), 5.0) * 0.05;
          float m = dot(d, uMoonDir);
          col += vec3(0.95, 0.97, 1.0) * uMoonAmt * (1.0 - cloudA) * (smoothstep(0.99975, 0.9999, m) * 2.5 + pow(max(m, 0.0), 900.0) * 0.3);
          if (uRidge > 0.0 && d.y < SKYLINE_TOP) {
            float glowTint = uGlowAmt * (0.35 + 0.65 * pow(south, 3.0));
            col = skyline(col, d, flat_.xz, uHorizon + uGlow * glowTint * 0.5);
          }
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    artMaterial("sky", this.domeMat);
    this.dome = new THREE.Mesh(new THREE.SphereGeometry(100, 48, 24), this.domeMat);
    this.dome.renderOrder = 1000;
    this.dome.frustumCulled = false;
    this.group.add(this.dome);

    const r = rng(7);
    const nStars = BRIGHT_STARS.length + FAINT_STARS;
    const sp = new Float32Array(nStars * 3);
    const ss = new Float32Array(nStars);
    const shine = new Float32Array(nStars);
    for (let i = 0; i < nStars; i++) {
      const known = BRIGHT_STARS[i];
      if (known) equatorial(known[0], known[1], _sunDir);
      else {
        const z = r() * 2 - 1;
        const a = r() * Math.PI * 2;
        const rr = Math.sqrt(1 - z * z);
        _sunDir.set(Math.cos(a) * rr, Math.sin(a) * rr, z);
      }
      _sunDir.multiplyScalar(90).toArray(sp, i * 3);
      ss[i] = r();
      shine[i] = known ? THREE.MathUtils.clamp(1 - known[2] / 6, 0.45, 1.1) : 0.4 * r() ** 3;
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute("position", new THREE.BufferAttribute(sp, 3));
    sg.setAttribute("seed", new THREE.BufferAttribute(ss, 1));
    sg.setAttribute("shine", new THREE.BufferAttribute(shine, 1));
    this.starMat = new THREE.ShaderMaterial({
      uniforms: { ...lowGradeUniforms(), uTime: { value: 0 }, uAlpha: { value: 1 } },
      vertexShader: `
        attribute float seed, shine;
        uniform float uTime;
        varying float vB;
        void main() {
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          ${FAR_Z}
          float up = (mat3(modelMatrix) * position).y / 90.0;
          gl_PointSize = 1.5 + 2.6 * shine;
          vB = (0.25 + 1.1 * shine) * (1.0 + (0.12 + 0.3 * smoothstep(0.5, 0.0, up)) * sin(uTime * (1.5 + seed * 4.0) + seed * 40.0));
          vB *= smoothstep(0.075, mix(0.4, 0.13, smoothstep(0.35, 0.6, shine)), up);
        }`,
      fragmentShader: `
        uniform float uAlpha;
        varying float vB;
        void main() {
          vec2 c = gl_PointCoord - 0.5;
          float a = smoothstep(0.5, 0.1, length(c));
          gl_FragColor = vec4(vec3(0.85, 0.9, 1.0) * vB * a * uAlpha, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      fog: false,
    });
    this.stars = new THREE.Points(sg, this.starMat);
    this.stars.frustumCulled = false;
    this.stars.renderOrder = -999;
    this.stars.matrixAutoUpdate = false;
    this.group.add(this.stars);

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
    this.artSky = {
      hours: 0,
      twilight: 0,
      sunDeg: 0,
      sun: 0,
      sunClear: 0,
      cloud: 0,
      snow: 0,
      aurora: 0,
      wind: 0,
      blizzard: 0,
      uniforms: this.domeMat.uniforms,
      stars: this.starMat.uniforms,
      heavens: this.heavens,
      hemi: this.hemi,
      light: this.dir,
      fog: this.fog,
      haze: FOG_A,
      group: this.group,
    };
  }

  private readonly held = new Float64Array(20);

  setTimeOfDay(hours: number): void {
    const h = ((hours % 24) + 24) % 24;
    // Twilight is the sun between 13 and 3 degrees below the horizon, whatever the season's day length.
    const dh0 = ((((h - (weather.sunNoon ?? 12) + 12) % 24) + 24) % 24) - 12;
    const sunDeg = sunAltAz(place.latitude, weather.sunElev ?? -0.03, dh0, _pos).alt / DEG;
    this.sunDeg = sunDeg;
    const t = twilightOf(sunDeg);
    this.twilight = t;
    const noon0 = t * (1 - THREE.MathUtils.smoothstep(Math.abs(dh0), 1, 3)) * (1 - 0.4 * weather.cloud);
    const u = this.domeMat.uniforms;
    (u.uZenith.value as THREE.Color).copy(NIGHT.zenith).lerp(TWILIGHT.zenith, t);
    (u.uHorizon.value as THREE.Color).copy(NIGHT.horizon).lerp(TWILIGHT.horizon, t);
    u.uGlowAmt.value = t * 0.9 + 0.4 * (1 - THREE.MathUtils.smoothstep(Math.abs(sunDeg + 2), 0, 8));
    this.turnHeavens(dh0);
    u.uMoonAmt.value = (1 - 0.6 * t) * this.heavens.moonUp;
    (u.uMid.value as THREE.Color).copy(MID_NIGHT).lerp(MID_TWI, t);
    (u.uGlow.value as THREE.Color)
      .copy(GLOW_AM)
      .lerp(GLOW_PM, THREE.MathUtils.smoothstep(h, 10.5, 13.5))
      .lerp(GLOW_DUSK, (1 - THREE.MathUtils.smoothstep(sunDeg, 0, 12)) * (1 - 0.8 * noon0));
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
    this.hemi.color.lerp(POLAR_NOON.hemiSky, noon0);
    this.hemi.groundColor.lerp(POLAR_NOON.hemiGround, noon0);
    this.hemi.intensity = THREE.MathUtils.lerp(this.hemi.intensity, POLAR_NOON.hemiI, noon0);
    this.dir.color.lerp(POLAR_NOON.dir, noon0);
    this.dir.intensity = THREE.MathUtils.lerp(this.dir.intensity, POLAR_NOON.dirI, noon0);
    this.dir.intensity *= 1 - 0.55 * cl;
    this.dir.position.copy(this.nightLight).lerp(this.southDir, t).normalize().multiplyScalar(1000);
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
    let lift = 0;
    this.sunUp = POLAR_NOON.snow * noon0;
    let grey = 0;
    let greyLight = 1;
    if (D > 0.01) {
      // Real sunrise and sunset for the date; the sun's path is centred on solar noon, not on 12:00.
      const half = Math.max(weather.sunHalf ?? 0, 2.6); // never shorter than the midwinter bluebird window
      const noon = weather.sunNoon ?? 12;
      const dh = ((((h - noon + 12) % 24) + 24) % 24) - 12; // hours from solar noon, wrapped so the midnight sun holds across 00:00
      const dn = Math.abs(dh);
      // The bluebird window still holds at least 2.6 h either side of noon.
      sunAltAz(place.latitude, Math.max(weather.sunElev ?? 0.035, 0.035), dh, _pos);
      const sunUp = Math.max(THREE.MathUtils.smoothstep(_pos.alt / DEG, -1, 5), THREE.MathUtils.smoothstep(half + 0.8 - dn, 0, 1.6));
      S = D * sunUp;
      const strength = Math.min(1, D / (1 - 0.55 * cl));
      grey = sunUp * THREE.MathUtils.smoothstep(strength, 0, 0.35) * THREE.MathUtils.smoothstep(cl, 0.25, 0.85);
      greyLight = 0.75 + 0.25 * strength;
      this.sunUp = Math.max(this.sunUp, sunUp * strength);
      if (S > 0.001) {
        const elev = Math.max(_pos.alt, 0.035);
        const az = _pos.az;
        // The horizontal part has length 1, so the height component is tan(elevation), not the angle itself.
        _sunDir.set(-Math.sin(az), Math.tan(elev), Math.cos(az)).normalize();
        (u.uZenith.value as THREE.Color).lerp(SUNNY.zenith, S);
        (u.uHorizon.value as THREE.Color).lerp(SUNNY.horizon, S * (1 - 0.4 * Math.max(0, D - 0.6)));
        (u.uMid.value as THREE.Color).lerp(SUNNY.mid, S);
        const low = S * (1 - cl) * (1 - bz) * (1 - THREE.MathUtils.smoothstep(_pos.alt / DEG, 4, 13)) * (0.35 + 0.65 * THREE.MathUtils.smoothstep(dn, 1, 2.4));
        (u.uHorizon.value as THREE.Color).lerp(LOW_SUN.horizon, low * 0.95);
        (u.uMid.value as THREE.Color).lerp(LOW_SUN.mid, low * 0.7);
        (u.uZenith.value as THREE.Color).lerp(LOW_SUN.zenith, low * 0.6);
        (u.uGlow.value as THREE.Color).lerp(LOW_SUN.glow, low);
        u.uGlowAmt.value = Math.max(u.uGlowAmt.value, 0.75 * S);
        u.uMoonAmt.value *= 1 - 0.85 * S;
        (u.uZenith.value as THREE.Color).lerp(_oc.copy(DAY_CLOUD.zenith).multiplyScalar(greyLight), grey);
        (u.uMid.value as THREE.Color).lerp(_oc.copy(DAY_CLOUD.mid).multiplyScalar(greyLight), grey);
        (u.uHorizon.value as THREE.Color).lerp(_oc.copy(DAY_CLOUD.horizon).multiplyScalar(greyLight), grey);
        u.uGlowAmt.value *= 1 - 0.85 * grey;
        for (let i = 0; i < 3; i++) FOG_A[i] *= 1 - 0.85 * grey;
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
        this.hemi.color.lerp(DAY_CLOUD.hemiSky, grey);
        this.hemi.groundColor.lerp(DAY_CLOUD.hemiGround, grey);
        this.hemi.intensity = THREE.MathUtils.lerp(this.hemi.intensity, DAY_CLOUD.hemiI * greyLight, grey);
        this.dir.color.lerp(DAY_CLOUD.dir, grey);
        this.dir.intensity *= 1 - 0.4 * grey;
        this.dir.position.lerp(_sunDir.multiplyScalar(1000), S);
        if (quality.tier !== "low") {
          const lowSun = S * (1 - THREE.MathUtils.smoothstep(cl, 0, 0.4)) * (1 - THREE.MathUtils.smoothstep(_pos.alt / DEG, 14, 30));
          lift = SUN_LIFT * lowSun;
          this.hemi.intensity *= 1 - 0.9 * lift;
          this.dir.intensity *= 1 + 0.4 * lift;
        }
        this.twilight = Math.max(this.twilight, S);
      }
    }
    const shortDay = lowSunShare(weather.sunHalf ?? 0) * (1 - THREE.MathUtils.smoothstep(D, 0.5, 0.9));
    if (S > 0.001) this.sunDir.copy(_sunDir).normalize();
    const overHorizon = THREE.MathUtils.lerp(1, THREE.MathUtils.smoothstep(sunEdge(h, weather.sunNoon ?? 12, weather.sunHalf ?? 0), 0, 0.3), shortDay);
    const dayDisc = overHorizon * S * (1 - cl) * (1 - cl) * (1 - bz) * THREE.MathUtils.smoothstep(_pos.alt / DEG, 0, 1.5);
    const edge = this.showSunEdge(h, cl, bz, shortDay, S);
    if (edge > 0) lift = Math.max(lift, edge * SUN_LIFT);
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
    SUN_DISC.amount = Math.max(S, edge);
    SUN_DISC.lift = lift;
    // The disc is hidden by overcast and blizzard, and stays down while the real sun is below the horizon (the light's height is clamped).
    u.uSunAmt.value = Math.max(dayDisc, edge * (this.artOnSky ? 1 : EDGE_GLARE));
    (u.uDisc.value as THREE.Vector2).set(
      THREE.MathUtils.lerp(DISC_EDGE[0], LOW_DISC_EDGE[0], shortDay),
      THREE.MathUtils.lerp(DISC_EDGE[1], LOW_DISC_EDGE[1], shortDay),
    );
    this.setClouds(t, Math.max(S, edge * 0.5), cl, bz, grey, greyLight);
    u.uCover.value *= THREE.MathUtils.lerp(this.wisps, 1, THREE.MathUtils.smoothstep(cl, 0, 0.3));
    this.starMat.uniforms.uAlpha.value = (1 - THREE.MathUtils.smoothstep(Math.max(t, S), 0.3, 0.85)) * (1 - cl) * (1 - cl);
    this.auroraBase = (1 - Math.max(t, S)) * (1 - Math.max(t, S));
    this.hemi.color.lerp(AURORA_LIGHT.color, AURORA_LIGHT.amount * this.auroraVis());
    if (this.artOnSky) {
      const a = this.artSky;
      a.hours = h;
      a.twilight = t;
      a.sunDeg = sunDeg;
      a.sun = S;
      a.sunClear = Math.min(1, Math.max(S > 0 ? (dayDisc / S) * THREE.MathUtils.lerp(1, this.inSun, shortDay) : 0, shortDay > 0 ? edge / shortDay : 0));
      a.cloud = cl;
      a.snow = weather.snow;
      a.aurora = this.auroraVis();
      a.wind = Math.hypot(weather.windX, weather.windZ);
      a.blizzard = bz;
      this.artOnSky(a);
    }
    this.steady();
    this.showIndoors();
  }

  /** After the art style has had its say, so a window has the colours of the sky it looks at. */
  private showIndoors(): void {
    const { zenith, horizon, snow, fell, spruce, air, day } = OUTSIDE;
    const u = this.domeMat.uniforms;
    const { hemi, dir } = this;
    zenith.copy(u.uMid.value).lerp(u.uZenith.value, 0.5);
    horizon.copy(u.uHorizon.value);
    snow.copy(hemi.color).multiplyScalar(hemi.intensity * SNOW_SKY);
    snow.add(_oc.copy(dir.color).multiplyScalar(dir.intensity * SNOW_SUN));
    fell.copy(snow).multiplyScalar(0.5).lerp(horizon, 0.45);
    spruce.copy(snow).multiply(SPRUCE);
    day.value = this.twilight;
    const haze = Math.max(1 - weather.visibility, weather.wxKind === "blizzard" ? (weather.wxK ?? 0) : 0);
    air.set(this.starMat.uniforms.uAlpha.value, THREE.MathUtils.smoothstep(this.auroraVis(), 0, 0.5), (1 - this.twilight) * (1 - power.cut), haze);
  }

  private turnHeavens(hoursFromNoon: number): void {
    const { heavens, nightLight } = this;
    const date = weather.dateKey ?? FIRST_NIGHT;
    if (date !== this.skyDate) {
      this.skyDate = date;
      const [year, month, day] = date.split("-").map(Number);
      heavens.setDate(year, month, day);
    }
    heavens.turnTo(hoursFromNoon, place.latitude);
    this.stars.matrix.copy(heavens.turn);
    this.stars.matrixWorldNeedsUpdate = true;
    // the snow is lit from one height all night, so a high moon does not bleach it and a low one does not leave it black
    nightLight.set(heavens.toMoon.x, 0, heavens.toMoon.z).normalize().setY(NIGHT_LIGHT_SLOPE).normalize();
  }

  /** Light that drifts by a hair every frame would have to be sent to every shader again, so it stays put until the change could be seen. */
  private steady(): void {
    const { held, hemi, dir, fog } = this;
    fog.color.toArray(_light, 0);
    hemi.color.toArray(_light, 3);
    hemi.groundColor.toArray(_light, 6);
    dir.color.toArray(_light, 9);
    _light[12] = hemi.intensity;
    _light[13] = dir.intensity;
    for (let i = 0; i < 4; i++) _light[14 + i] = FOG_A[i];
    _light[18] = fog.near;
    _light[19] = fog.far;
    for (let i = 0; i < _light.length; i++) {
      if (Math.abs(_light[i] - held[i]) <= SEEN * Math.abs(held[i])) continue;
      for (let k = 0; k < _light.length; k++) held[k] = _light[k];
      return;
    }
    fog.color.fromArray(held, 0);
    hemi.color.fromArray(held, 3);
    hemi.groundColor.fromArray(held, 6);
    dir.color.fromArray(held, 9);
    hemi.intensity = held[12];
    dir.intensity = held[13];
    for (let i = 0; i < 4; i++) FOG_A[i] = held[14 + i];
    fog.near = held[18];
    fog.far = held[19];
  }

  /** The shortest days: the sun rolls along the southern fells, a little higher each day, and the village stays in the shade of its own until the sun clears it. `low` is how much of the light is this sun's. */
  private showSunEdge(h: number, cl: number, bz: number, low: number, daySun: number): number {
    const noon = weather.sunNoon ?? 12;
    const half = weather.sunHalf ?? 0;
    const eye = this.group.position;
    const share = sunEdge(h, noon, half);
    this.wisps = THREE.MathUtils.lerp(1, THREE.MathUtils.smoothstep(Math.abs(h - noon) - half, 0.1, 1.2), low);
    const drop = THREE.MathUtils.smoothstep((weather.sunElev ?? 0) / DEG, -0.2, 4);
    this.inSun = THREE.MathUtils.smoothstep(eye.y, FELL_SHADE_M - SHADE_DROPS_M * drop, FELL_LIT_M - LIT_DROPS_M * drop);
    if (share <= 0 || low <= 0) return 0;
    sunAltAz(place.latitude, weather.sunElev ?? 0, h - noon, _pos);
    const x = -Math.sin(_pos.az),
      z = Math.cos(_pos.az);
    const above = Math.tan(Math.max(0, _pos.alt + SUN_TOP_DEG * DEG));
    const rolling = skylineSlope(eye.x, eye.y, eye.z, x, z) + SUN_DISC_R * (1.9 * share - 1) + above;
    const daySlope = this.sunDir.y / Math.hypot(this.sunDir.x, this.sunDir.z);
    this.sunDir.set(x, daySun > 0.001 ? THREE.MathUtils.lerp(daySlope, rolling, low) : rolling, z).normalize();
    const lit = low * share ** 0.6 * (1 - cl) * (1 - cl) * (1 - bz) * this.inSun;
    if (lit < 0.002) return 0;
    const u = this.domeMat.uniforms;
    (u.uHorizon.value as THREE.Color).lerp(LOW_SUN.horizon, lit * 0.9);
    (u.uMid.value as THREE.Color).lerp(LOW_SUN.mid, lit * 0.5);
    (u.uZenith.value as THREE.Color).lerp(LOW_SUN.zenith, lit * 0.35);
    (u.uGlow.value as THREE.Color).lerp(LOW_SUN.glow, lit);
    u.uGlowAmt.value = Math.max(u.uGlowAmt.value, 1.15 * lit);
    this.fog.color.copy(u.uHorizon.value as THREE.Color);
    this.hemi.color.lerp(LOW_SUN.hemiSky, lit * 0.7);
    this.hemi.groundColor.lerp(LOW_SUN.hemiGround, lit * 0.7);
    this.hemi.intensity *= 1 - 0.35 * lit;
    this.dir.color.lerp(LOW_SUN.dir, lit);
    this.dir.intensity = THREE.MathUtils.lerp(this.dir.intensity, SUNNY.dirI, lit);
    this.dir.position
      .normalize()
      .lerp(_sunDir.set(x, EDGE_LIGHT_SLOPE, z), lit)
      .multiplyScalar(1000);
    this.sunUp = Math.max(this.sunUp, lit);
    return lit;
  }

  get zenithColor(): THREE.Color {
    return this.domeMat.uniforms.uZenith.value;
  }

  private setClouds(t: number, s: number, cl: number, bz: number, grey: number, greyLight: number): void {
    const u = this.domeMat.uniforms;
    const lit = u.uCloudLit.value as THREE.Color;
    lit
      .copy(CLOUD_LIT_NIGHT)
      .lerp(CLOUD_LIT_TWI, t)
      .lerp(CLOUD_LIT_SUN, s)
      .lerp(CLOUD_LIT_GREY, cl * 0.6)
      .lerp(_oc.copy(DAY_CLOUD.lit).multiplyScalar(greyLight), grey)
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
    (this.domeMat.uniforms.uEye.value as THREE.Vector3).copy(camera.position);
    this.starMat.uniforms.uTime.value = this.time;
    this.cloudX += dt * (0.004 + 0.003 * weather.windX);
    this.cloudZ += dt * (0.0015 + 0.003 * weather.windZ);
    (this.domeMat.uniforms.uCloudOff.value as THREE.Vector2).set(this.cloudX, this.cloudZ);
    this.aurora.setLow(quality.tier === "low");
    this.aurora.update(dt, this.auroraVis(), weather.activity);
  }
}
