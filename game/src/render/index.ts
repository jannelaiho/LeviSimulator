import * as THREE from "three";
import { type ArtFrame, type ArtScreen, artLowScreen, artMaterial, artOnFrame, artScreen, artValue } from "../art/hooks";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { SlimBloomPass } from "./bloom";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { FOG_A, SUN_DISC } from "./atmosphere";
import { capFog, distanceCull, restoreCull } from "./budget";
import { beginLowGrade, endLowGrade, GRADE_GLSL } from "./lowGrade";
import { quality, type TierSpec } from "./quality";
import { nightNow, weather } from "./weather";
import { yardRange } from "../world/yards";
import { StylePass, STYLE_L, STYLE_RIM, STYLE_SUN, stylePrefs } from "./style";
import { setShadowReach } from "./outOfSight";
import { dropsFromShadowPass, SHADOW_FLAG_INTERVAL_S } from "./shadowCull";
import { shareDepth } from "./instancedDepth";
import { SceneSweep } from "./sceneSweep";
import { endSight, limitSight, shadeWhole } from "./sight";
import { SHADOW_IDLE_INTERVAL_S, SHADOW_IDLE_SPEED, SHADOW_INTERVAL_S, ShadowCadence } from "./shadowCadence";
import { shadowTarget } from "./shadowTarget";
import { SUN_HAZE_DIR } from "./next/sunHaze";
import { TERRAIN_SHADE_P } from "./next/terrainShade";

export { quality, mountQualitySetting } from "./quality";

const FinalShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uExposure: { value: 1 },
    uNight: { value: 0 },
    uAspect: { value: 1.6 },
    uTime: { value: 0 },
    uLo: { value: new THREE.Vector3(0.88, 0.95, 1.16) },
    uHi: { value: new THREE.Vector3(1.08, 1.0, 0.9) },
    uSat: { value: 1.1 },
    uLift: { value: new THREE.Vector3(0, 0, 0) },
    tBloom1: { value: null as THREE.Texture | null },
    tBloom2: { value: null as THREE.Texture | null },
    tBloom3: { value: null as THREE.Texture | null },
    uBloomW: { value: new THREE.Vector3(0, 0, 0) },
    uBloomOn: { value: 0 },
  },
  vertexShader: `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float uExposure, uNight, uAspect, uTime;
    uniform vec3 uLo, uHi, uLift;
    uniform float uSat, uBloomOn;
    uniform sampler2D tBloom1, tBloom2, tBloom3;
    uniform vec3 uBloomW;
    varying vec2 vUv;
    ${GRADE_GLSL}
    vec3 lsRRTFit(vec3 v) {
      vec3 a = v * (v + 0.0245786) - 0.000090537;
      vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081;
      return a / b;
    }
    vec3 lsAces(vec3 color) {
      const mat3 inM = mat3(vec3(0.59719, 0.07600, 0.02840), vec3(0.35458, 0.90834, 0.13383), vec3(0.04823, 0.01566, 0.83777));
      const mat3 outM = mat3(vec3(1.60475, -0.10208, -0.00327), vec3(-0.53108, 1.10813, -0.07276), vec3(-0.07367, -0.00605, 1.07602));
      return clamp(outM * lsRRTFit(inM * (color / 0.6)), 0.0, 1.0);
    }
    void main() {
      vec3 c = texture2D(tDiffuse, vUv).rgb;
      if (any(isnan(c))) c = vec3(0.0);
      if (uBloomOn > 0.5) c += uBloomW.x * texture2D(tBloom1, vUv).rgb + uBloomW.y * texture2D(tBloom2, vUv).rgb + uBloomW.z * texture2D(tBloom3, vUv).rgb;
      c = clamp(c, 0.0, 64.0);
      c = paletteGrade(c, uLo, uHi, uLift, uSat);
      // soft vignette
      vec2 d = (vUv - 0.5) * vec2(uAspect, 1.0);
      c *= 1.0 - (0.22 + 0.1 * uNight) * smoothstep(0.25, 1.05, length(d));
      gl_FragColor = vec4(lsAces(c * uExposure), 1.0);
      gl_FragColor = sRGBTransferOETF(gl_FragColor);
      // ordered-ish dither against banding in the sky gradient
      float n = fract(sin(dot(gl_FragCoord.xy + uTime, vec2(12.9898, 78.233))) * 43758.5453);
      gl_FragColor.rgb += (n - 0.5) / 255.0;
    }`,
};

type GradeKey = [number, [number, number, number], [number, number, number], number, [number, number, number]];
const NIGHT_KEY: GradeKey = [0, [0.88, 0.97, 1.14], [1.07, 1.0, 0.91], 1.1, [0.002, 0.005, 0.009]];
const GRADE: GradeKey[] = [
  [7.2, NIGHT_KEY[1], NIGHT_KEY[2], NIGHT_KEY[3], NIGHT_KEY[4]],
  [9.5, [0.97, 0.99, 1.06], [1.12, 1.06, 0.97], 1.06, [0.004, 0.007, 0.011]],
  [12, [0.97, 1.0, 1.04], [1.1, 1.07, 1.01], 1.05, [0.003, 0.006, 0.009]],
  [14.5, [0.96, 0.99, 1.07], [1.12, 1.05, 0.95], 1.06, [0.004, 0.006, 0.011]],
  [16.8, NIGHT_KEY[1], NIGHT_KEY[2], NIGHT_KEY[3], NIGHT_KEY[4]],
];
/** Hours from noon in `GRADE`: where the day's own colours end, and where the night's begin. */
const DAY_GRADE_H = 2.5;
const NIGHT_GRADE_H = 4.8;
const INDOOR_KEY: GradeKey = [0, [0.95, 0.96, 1.06], [1.06, 1.0, 0.92], 1.08, [0.004, 0.002, 0.004]];

const _q = new THREE.Quaternion(),
  _qi = new THREE.Quaternion(),
  _f = new THREE.Vector3(),
  _c = new THREE.Vector3(),
  _Z = new THREE.Vector3(0, 0, 1);

const DAY_INK = 0.7;
const BLOOM_DAY_OFF = 0.04;
const BLOOM_DAY_RAMP = 0.12;

export class Graphics {
  composer: EffectComposer | null = null;
  private renderPass: RenderPass | null = null;
  bloom: SlimBloomPass | null = null;
  style: StylePass | null = null;
  private grade: GradeKey = [0, [...NIGHT_KEY[1]], [...NIGHT_KEY[2]], 1.1, [...NIGHT_KEY[4]]];
  final: ShaderPass | null = null;
  private light: THREE.DirectionalLight | null = null;
  private lastSet = new THREE.Vector3(NaN, 0, 0);
  private sunDir = new THREE.Vector3(0, 1, 0);
  private readonly shadowSweep: SceneSweep;
  private time = 0;
  private mediumShadowFrame = 0;
  private shadowCadence = new ShadowCadence();
  private lastFocus = new THREE.Vector3(NaN, 0, 0);
  private readonly art = { screen: artScreen(), onFrame: artOnFrame() };
  private lowScreen: ArtScreen | null = null;
  private readonly warmTarget = new THREE.WebGLRenderTarget(1, 1);
  private readonly artFrame: ArtFrame;
  night = 0;
  spec: TierSpec;

  constructor(
    private renderer: THREE.WebGLRenderer,
    private scene: THREE.Scene,
  ) {
    this.artFrame = {
      dt: 0,
      time: 0,
      focus: new THREE.Vector3(),
      night: 0,
      outdoor: true,
      scene,
      camera: new THREE.PerspectiveCamera(),
      lightSteps: STYLE_L,
      rim: STYLE_RIM,
      bloom: null,
      picture: null,
    };
    this.spec = quality.spec;
    this.shadowSweep = new SceneSweep(scene, SHADOW_FLAG_INTERVAL_S, (o) => this.flagShadow(o, this.artFrame.focus, this.spec.shadowRange > 45));
    this.applyTier();
    quality.onChange(() => {
      this.spec = quality.spec;
      this.applyTier();
    });
    let appliedDpr = quality.dpr;
    quality.onScale(() => {
      if (quality.dpr === appliedDpr) return;
      appliedDpr = quality.dpr;
      this.applyTier();
    });
    stylePrefs.listeners.push(() => this.applyStyle());
    addEventListener("resize", () => this.resize());
    if (location.search.includes("debug")) Object.assign(window, { __gfx: this, __cull: { capFog, distanceCull, restoreCull } });
  }

  private applyTier(): void {
    const s = this.spec;
    const r = this.renderer;
    r.setPixelRatio(Math.min(devicePixelRatio, quality.dpr));
    yardRange.scale = s.yardRange;
    r.setSize(innerWidth, innerHeight);
    if (s.post && !this.art.screen && !this.composer) {
      const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: s.msaa });
      this.composer = new EffectComposer(r, rt);
      this.renderPass = new RenderPass(this.scene, new THREE.PerspectiveCamera());
      this.composer.addPass(this.renderPass);
      this.bloom = new SlimBloomPass(new THREE.Vector2(256, 256), 0.3, 0.35, 1.1);
      const hp = this.bloom.materialHighPassFilter;
      hp.fragmentShader = `
        uniform sampler2D tDiffuse;
        uniform float luminosityThreshold;
        varying vec2 vUv;
        void main() {
          vec3 c = texture2D(tDiffuse, vUv).rgb;
          if (any(isnan(c))) c = vec3(0.0);
          float l = max(c.r, max(c.g, c.b));
          // only the excess above the threshold glows, and it is capped (lamps, not lit snow)
          float e = smoothstep(luminosityThreshold, luminosityThreshold * 2.5, l) * min(l, luminosityThreshold * 4.0);
          gl_FragColor = vec4(c * (e / max(l, 1e-4)), 1.0);
        }`;
      hp.needsUpdate = true;
      this.composer.addPass(this.bloom);
      this.final = new ShaderPass(FinalShader);
      this.final.uniforms.tBloom1.value = this.bloom.mip(0);
      this.final.uniforms.tBloom2.value = this.bloom.mip(1);
      this.final.uniforms.tBloom3.value = this.bloom.mip(2);
      artMaterial("picture", this.final.material as THREE.ShaderMaterial);
      this.composer.addPass(this.final);
      // the last pass draws to the screen, so without a swap the first of the two pictures is never used and never made
      this.final.needsSwap = false;
    } else if (!s.post && this.composer) {
      this.composer.dispose();
      this.bloom?.dispose();
      this.composer = this.renderPass = this.bloom = this.final = null;
    }
    if (this.bloom) this.bloom.enabled = s.bloom;
    this.applyStyle();
    this.resize();
    const was = r.shadowMap.enabled;
    r.shadowMap.enabled = s.shadow > 0;
    r.shadowMap.type = THREE.PCFShadowMap;
    const L = this.findLight();
    if (L) {
      L.castShadow = s.shadow > 0;
      L.shadow.map?.dispose();
      L.shadow.map = null;
      if (s.shadow > 0) {
        L.shadow.mapSize.set(s.shadow, s.shadow);
        const c = L.shadow.camera;
        c.left = c.bottom = -s.shadowRange;
        c.right = c.top = s.shadowRange;
        c.near = 1;
        c.far = 900;
        c.updateProjectionMatrix();
        L.shadow.bias = -0.0004;
        L.shadow.normalBias = 0.05;
        L.shadow.radius = s.shadowRadius;
        // update() starts every shadow pass, as it makes the map first
        L.shadow.autoUpdate = L.shadow.needsUpdate = false;
        this.shadowCadence.reset();
      }
    }
    if (was !== r.shadowMap.enabled)
      this.scene.traverse((o) => {
        const m = (o as THREE.Mesh).material;
        if (m) for (const mm of Array.isArray(m) ? m : [m]) mm.needsUpdate = true;
      });
    this.shadowSweep.restart();
  }

  applyStyle(): void {
    const s = this.spec;
    const c = this.composer;
    const look = artValue("outline", {
      ao: s.ao,
      line: s.outlines && stylePrefs.outlines ? 1 : 0,
      lineFar: s.ao > 0 ? 150 : 110,
      allowed: stylePrefs.outlines,
      samples: s.msaa,
    });
    const want = !!c && (look.line > 0 || look.ao > 0);
    if (want && !this.style) this.style = new StylePass(look.samples);
    if (c && this.style) {
      const p0 = c.passes[0];
      if (p0 === this.renderPass || p0 === this.style) {
        c.passes[0] = want ? this.style : this.renderPass!;
      }
      this.style.setSamples(look.samples);
      this.style.aoScale = look.ao;
      this.style.line = look.line;
      this.style.lineFar = look.lineFar;
    }
    // Three allocates different framebuffers for multisampling. Dispose before changing the count.
    const samples = want ? 0 : s.msaa;
    if (c && (c.renderTarget1.samples !== samples || c.renderTarget1.depthBuffer === want))
      for (const target of [c.renderTarget1, c.renderTarget2]) {
        target.dispose();
        target.samples = samples;
        // the style pass has a depth picture of its own
        target.depthBuffer = !want;
      }
    if (!c && this.style) {
      this.style.dispose();
      this.style = null;
    }
    this.resize();
  }

  private findLight(): THREE.DirectionalLight | null {
    if (this.light) return this.light;
    this.scene.traverse((o) => {
      if (!this.light && (o as THREE.DirectionalLight).isDirectionalLight) this.light = o as THREE.DirectionalLight;
    });
    if (this.light) shadeWhole(this.light);
    return this.light;
  }

  private artScreen(): ArtScreen | null {
    return this.art.screen ?? (this.composer ? null : this.lowScreen);
  }

  private resize(): void {
    if (!this.composer && !this.art.screen) this.lowScreen ??= artLowScreen();
    const screen = this.artScreen();
    if (screen) {
      const r = this.renderer.getPixelRatio();
      screen.setSize(Math.floor(innerWidth * r), Math.floor(innerHeight * r), this.spec.msaa);
    }
    if (this.composer) this.lowScreen?.rest?.();
    if (!this.composer) return;
    const pr = this.renderer.getPixelRatio();
    this.composer.setPixelRatio(pr);
    this.composer.setSize(innerWidth, innerHeight);
    this.style?.setSize(Math.floor(innerWidth * pr), Math.floor(innerHeight * pr));
    this.bloom?.setSize(Math.round(innerWidth * pr * 0.5), Math.round(innerHeight * pr * 0.5));
  }

  private flagShadow(o: THREE.Object3D, focus: THREE.Vector3, cullFar: boolean): void {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const mat = m.material as THREE.Material;
    if (!mat || Array.isArray(mat)) return;
    const lit =
      (mat as THREE.MeshLambertMaterial).isMeshLambertMaterial ||
      (mat as THREE.MeshStandardMaterial).isMeshStandardMaterial ||
      (mat as THREE.MeshPhongMaterial).isMeshPhongMaterial;
    if (!lit) return;
    if (!m.receiveShadow) {
      m.receiveShadow = true;
      mat.needsUpdate = true;
    }
    const n = m.name;
    const crowd = m.userData.crowd === true;
    const big = !crowd && m.geometry.boundingSphere ? m.geometry.boundingSphere.radius > 1500 : false;
    const bs = m.geometry.boundingSphere;
    let far = false;
    if (cullFar && bs && !crowd && !(m as THREE.InstancedMesh).isInstancedMesh) {
      _c.copy(bs.center).applyMatrix4(m.matrixWorld);
      const dx = _c.x - focus.x;
      const dz = _c.z - focus.z;
      far = dropsFromShadowPass(dx * dx + dz * dz, bs.radius * m.matrixWorld.getMaxScaleOnAxis(), m.castShadow);
    }
    m.castShadow =
      !far &&
      !m.userData.noShadow &&
      !mat.transparent &&
      !big &&
      n !== "terrain" &&
      n !== "terrain-detail" &&
      n !== "trees-impostor" &&
      n !== "trees-mid" &&
      (mat as THREE.MeshLambertMaterial).alphaTest === 0;
    if (m.castShadow) shareDepth(m);
  }

  setHour(hours: number): void {
    this.night = nightNow(hours);
    const fromNoon = ((((hours - (weather.sunNoon ?? 12) + 12) % 24) + 24) % 24) - 12;
    const byDay = Math.min(DAY_GRADE_H, Math.abs(fromNoon));
    const h = 12 + Math.sign(fromNoon) * (byDay + (NIGHT_GRADE_H - byDay) * this.night);
    let a = GRADE[0],
      b = GRADE[0],
      t = 0;
    if (h <= GRADE[0][0] || h >= GRADE[GRADE.length - 1][0]) a = b = NIGHT_KEY;
    else
      for (let i = 0; i < GRADE.length - 1; i++)
        if (h >= GRADE[i][0] && h <= GRADE[i + 1][0]) {
          a = GRADE[i];
          b = GRADE[i + 1];
          t = (h - a[0]) / (b[0] - a[0]);
          t = t * t * (3 - 2 * t);
          break;
        }
    const g = this.grade;
    for (const k of [1, 2, 4] as const) for (let j = 0; j < 3; j++) g[k][j] = a[k][j] + (b[k][j] - a[k][j]) * t;
    g[3] = a[3] + (b[3] - a[3]) * t;
  }

  update(dt: number, focus: THREE.Vector3): void {
    this.time += dt;
    this.artFrame.dt += dt;
    this.artFrame.focus.copy(focus);
    const s = this.spec;
    const L = this.findLight();
    if (!L || s.shadow <= 0) {
      setShadowReach(0);
      return;
    }
    this.shadowSweep.step(dt);
    if (!L.position.equals(this.lastSet)) this.sunDir.copy(L.position).normalize();
    const moved = this.lastFocus.distanceTo(focus);
    this.lastFocus.copy(focus);
    const idle = dt > 0 && moved < SHADOW_IDLE_SPEED * dt;
    const range = s.shadowRange;
    setShadowReach(2 * range, this.sunDir);
    const texel = (2 * range) / L.shadow.mapSize.x;
    const q = _q.setFromUnitVectors(_Z, this.sunDir);
    const inv = _qi.copy(q).invert();
    const f = _f.copy(focus).applyQuaternion(inv);
    f.x = Math.round(f.x / texel) * texel;
    f.y = Math.round(f.y / texel) * texel;
    f.applyQuaternion(q);
    L.target.position.copy(f);
    L.target.updateMatrixWorld();
    L.position.copy(f).addScaledVector(this.sunDir, 450);
    this.lastSet.copy(L.position);
    L.shadow.intensity = 0.85;
    L.shadow.autoUpdate = s.shadow >= 2048 ? this.shadowCadence.due(dt, idle ? SHADOW_IDLE_INTERVAL_S : SHADOW_INTERVAL_S) : ++this.mediumShadowFrame % 2 === 0;
    if (!L.shadow.autoUpdate) L.shadow.needsUpdate = false;
    else if (L.castShadow) L.shadow.map ??= shadowTarget(this.renderer, s.shadow);
  }

  /** Builds the shaders of everything in the scene ahead of its first picture. Three builds other ones for a picture that goes to the screen by way of a target. */
  warm(scene: THREE.Scene, camera: THREE.Camera): Promise<void> {
    const r = this.renderer;
    if (!r.compileAsync) return Promise.resolve();
    const was = r.getRenderTarget();
    const screen = this.artScreen();
    if (this.composer || screen) r.setRenderTarget(this.warmTarget);
    try {
      const own = r.compileAsync(scene, camera);
      return Promise.all([own, screen?.warm?.(r, scene, camera)]).then(() => {});
    } finally {
      r.setRenderTarget(was);
    }
  }

  private showArt(scene: THREE.Scene, camera: THREE.Camera, outdoor: boolean): void {
    const f = this.artFrame;
    f.time = this.time;
    f.night = this.night;
    f.outdoor = outdoor;
    f.scene = scene;
    f.camera = camera;
    f.bloom = this.bloom;
    f.picture = this.final?.uniforms ?? null;
    this.art.onFrame?.(f);
  }

  render(scene: THREE.Scene, camera: THREE.Camera, outdoor: boolean): void {
    let saved: Float32Array | null = null;
    let terrShade = 0,
      sunHaze = 0;
    if (!outdoor) {
      saved = FOG_A.slice();
      FOG_A.fill(0);
      terrShade = TERRAIN_SHADE_P[2];
      sunHaze = SUN_HAZE_DIR[3];
      TERRAIN_SHADE_P[2] = SUN_HAZE_DIR[3] = 0;
    }
    const lit = this.spec.styleLight;
    STYLE_L[0] = lit ? 0.5 : 0;
    STYLE_L[1] = lit ? (outdoor ? 0.35 + 0.25 * this.night : 0.3) : 0;
    STYLE_SUN[1] = outdoor ? SUN_DISC.lift : 0;
    if (outdoor) STYLE_RIM.set([0.42 + 0.2 * (1 - this.night), 0.58 + 0.1 * (1 - this.night), 1.0, 0]);
    else STYLE_RIM.set([1.0, 0.62, 0.34, 0]);
    const gk = outdoor ? this.grade : INDOOR_KEY;
    const fog = scene.fog as THREE.Fog | null;
    limitSight(outdoor && fog ? fog.far : Number.POSITIVE_INFINITY);
    const screen = this.artScreen();
    if (screen) {
      this.showArt(scene, camera, outdoor);
      this.renderer.info.autoReset = false;
      this.renderer.info.reset();
      screen.render(this.renderer, this.artFrame);
    } else if (this.composer && this.renderPass && this.final) {
      this.renderPass.scene = scene;
      this.renderPass.camera = camera;
      const u = this.final.uniforms;
      u.uExposure.value = this.renderer.toneMappingExposure;
      u.uNight.value = outdoor ? this.night : 0.3;
      u.uAspect.value = innerWidth / innerHeight;
      u.uTime.value = (this.time * 60) % 1000;
      (u.uLo.value as THREE.Vector3).fromArray(gk[1]);
      (u.uHi.value as THREE.Vector3).fromArray(gk[2]);
      u.uSat.value = gk[3];
      (u.uLift.value as THREE.Vector3).fromArray(gk[4]);
      if (this.style && this.composer.passes[0] === this.style) {
        this.style.scene = scene;
        this.style.camera = camera;
        this.style.ink = outdoor ? DAY_INK + (1 - DAY_INK) * this.night : 1;
      }
      if (this.bloom) {
        const dayFade = outdoor ? Math.min(1, Math.max(0, (this.night - BLOOM_DAY_OFF) / BLOOM_DAY_RAMP)) : 1;
        this.bloom.skip = dayFade === 0;
        this.bloom.strength = (outdoor ? 0.25 + 0.2 * this.night : 0.25) * dayFade;
        this.bloom.threshold = outdoor ? 3.5 : 3.0;
        if (lit) {
          this.bloom.radius = 0.55;
          this.bloom.threshold -= 0.4 * (outdoor ? this.night : 1);
          this.bloom.strength *= 1.0;
        } else this.bloom.radius = 0.35;
        u.uBloomOn.value = this.bloom.enabled && !this.bloom.skip ? 1 : 0;
        if (this.art.onFrame) this.showArt(scene, camera, outdoor);
        this.bloom.weights(u.uBloomW.value as THREE.Vector3);
      }
      this.renderer.info.autoReset = false;
      this.renderer.info.reset();
      this.composer.render();
    } else {
      if (this.art.onFrame) this.showArt(scene, camera, outdoor);
      beginLowGrade(gk[1], gk[2], gk[3], gk[4]);
      this.renderer.render(scene, camera);
      endLowGrade();
    }
    endSight();
    this.artFrame.dt = 0;
    if (saved) {
      FOG_A.set(saved);
      TERRAIN_SHADE_P[2] = terrShade;
      SUN_HAZE_DIR[3] = sunHaze;
    }
  }
}
