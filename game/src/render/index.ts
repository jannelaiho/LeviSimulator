// Frame rendering: quality tiers, HDR post (bloom + colour grade + vignette + tone mapping + dither)
// and a tight shadow map that follows the player. main.ts calls gfx.render() instead of renderer.render().
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { FOG_A } from "./atmosphere";
import { quality, TIERS, type TierSpec } from "./quality";
import { yardRange } from "../world/yards";
import { StylePass, STYLE_L, STYLE_RIM, stylePrefs } from "./style"; // (style)
import { ShadowCadence } from "./shadowCadence";

export { quality, mountQualitySetting } from "./quality";

/** Final pass: colour grade (cool shadows / warm highlights), vignette, ACES, sRGB, dither. */
const FinalShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uExposure: { value: 1 },
    uNight: { value: 0 },
    uAspect: { value: 1.6 },
    uTime: { value: 0 },
    // (style) per-time-of-day key-art palette (Graphics.setHour): shadow / highlight tints, saturation, shadow lift
    uLo: { value: new THREE.Vector3(0.88, 0.95, 1.16) },
    uHi: { value: new THREE.Vector3(1.08, 1.0, 0.9) },
    uSat: { value: 1.1 },
    uLift: { value: new THREE.Vector3(0, 0, 0) },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uExposure, uNight, uAspect, uTime;
    uniform vec3 uLo, uHi, uLift; // (style)
    uniform float uSat; // (style)
    varying vec2 vUv;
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
      c = clamp(c, 0.0, 64.0);
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      // split toning: shadow / highlight tints from the time-of-day palette (style: was a fixed day / night pair)
      c *= mix(uLo, uHi, smoothstep(0.03, 0.9, l));
      // (style) painted shadows: lift the darkest tones a touch towards the palette colour
      c += uLift * (1.0 - smoothstep(0.0, 0.12, l));
      // a little more colour
      c = max(mix(vec3(l), c, uSat), 0.0);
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

// (style) key-art palettes by hour: [hour, shadow tint, highlight tint, saturation, shadow lift]. Morning leans
// lavender / peach, noon cool cyan / cream, the afternoon dusk violet / amber-rose, night deep blue / amber.
type GradeKey = [number, [number, number, number], [number, number, number], number, [number, number, number]];
const NIGHT_KEY: GradeKey = [0, [0.88, 0.95, 1.16], [1.08, 1.0, 0.9], 1.1, [0.002, 0.003, 0.009]];
const GRADE: GradeKey[] = [
  [7.2, NIGHT_KEY[1], NIGHT_KEY[2], 1.1, NIGHT_KEY[4]],
  [9.5, [0.95, 0.93, 1.12], [1.08, 0.99, 0.95], 1.13, [0.006, 0.004, 0.012]],
  [12, [0.91, 0.98, 1.1], [1.06, 1.02, 0.94], 1.12, [0.003, 0.006, 0.011]],
  [14.5, [0.97, 0.91, 1.13], [1.11, 0.98, 0.9], 1.16, [0.008, 0.003, 0.012]],
  [16.8, NIGHT_KEY[1], NIGHT_KEY[2], 1.1, NIGHT_KEY[4]],
];
const INDOOR_KEY: GradeKey = [0, [0.95, 0.96, 1.06], [1.06, 1.0, 0.92], 1.08, [0.004, 0.002, 0.004]];

const _q = new THREE.Quaternion(),
  _qi = new THREE.Quaternion(),
  _f = new THREE.Vector3(),
  _Z = new THREE.Vector3(0, 0, 1);

export class Graphics {
  composer: EffectComposer | null = null;
  private renderPass: RenderPass | null = null;
  bloom: UnrealBloomPass | null = null;
  /** (style) AO + outlines scene pass (replaces the RenderPass when either is on) */
  style: StylePass | null = null;
  /** (style) debug / perf handles (window.__gfx.styleDebug) */
  readonly styleDebug = { prefs: stylePrefs, tiers: TIERS };
  private grade: GradeKey = [0, [...NIGHT_KEY[1]], [...NIGHT_KEY[2]], 1.1, [...NIGHT_KEY[4]]];
  final: ShaderPass | null = null;
  private light: THREE.DirectionalLight | null = null;
  private lastSet = new THREE.Vector3(NaN, 0, 0);
  private sunDir = new THREE.Vector3(0, 1, 0);
  private flagT = 0;
  private time = 0;
  private mediumShadowFrame = 0;
  private shadowCadence = new ShadowCadence();
  /** 0 day .. 1 night (set by main from the world clock) */
  night = 0;
  spec: TierSpec;

  constructor(
    private renderer: THREE.WebGLRenderer,
    private scene: THREE.Scene,
  ) {
    this.spec = quality.spec;
    this.applyTier();
    quality.onChange(() => {
      this.spec = quality.spec;
      this.applyTier();
    });
    stylePrefs.listeners.push(() => this.applyStyle()); // (style) settings toggles
    addEventListener("resize", () => this.resize());
    if (location.search.includes("debug")) (window as unknown as Record<string, unknown>).__gfx = this;
  }

  private applyTier(): void {
    const s = this.spec;
    const r = this.renderer;
    r.setPixelRatio(Math.min(devicePixelRatio, s.dpr));
    yardRange.scale = s.yardRange;
    r.setSize(innerWidth, innerHeight);
    // ---- post
    if (s.post && !this.composer) {
      const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: s.msaa });
      this.composer = new EffectComposer(r, rt);
      this.renderPass = new RenderPass(this.scene, new THREE.PerspectiveCamera());
      this.composer.addPass(this.renderPass);
      this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.3, 0.35, 1.1);
      // guard against stray Inf/NaN (additive sprites in half floats) so one pixel can't flood the bloom
      const hp = this.bloom.materialHighPassFilter;
      hp.fragmentShader = /* glsl */ `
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
      this.composer.addPass(this.final);
    } else if (!s.post && this.composer) {
      this.composer.dispose();
      this.bloom?.dispose();
      this.composer = this.renderPass = this.bloom = this.final = null;
    }
    if (this.composer) {
      this.composer.renderTarget1.samples = this.composer.renderTarget2.samples = s.msaa;
      if (this.bloom) this.bloom.enabled = s.bloom;
    }
    this.applyStyle(); // (style)
    this.resize();
    // ---- shadows
    const was = r.shadowMap.enabled;
    r.shadowMap.enabled = s.shadow > 0;
    r.shadowMap.type = THREE.PCFShadowMap;
    const L = this.findLight();
    if (L) {
      L.castShadow = s.shadow > 0;
      if (s.shadow > 0) {
        L.shadow.mapSize.set(s.shadow, s.shadow);
        L.shadow.map?.dispose();
        L.shadow.map = null;
        const c = L.shadow.camera;
        c.left = c.bottom = -s.shadowRange;
        c.right = c.top = s.shadowRange;
        c.near = 1;
        c.far = 900;
        c.updateProjectionMatrix();
        L.shadow.bias = -0.0004;
        L.shadow.normalBias = 0.05;
        L.shadow.radius = 2.5;
        L.shadow.needsUpdate = true;
        this.shadowCadence.reset();
      }
    }
    if (was !== r.shadowMap.enabled)
      this.scene.traverse((o) => {
        const m = (o as THREE.Mesh).material;
        if (m) for (const mm of Array.isArray(m) ? m : [m]) mm.needsUpdate = true;
      });
    this.flagT = 0;
  }

  /** (style) Put the AO / outline pass in (or take it out) for the tier and the player's settings. */
  applyStyle(): void {
    const s = this.spec;
    const c = this.composer;
    const want = !!c && ((s.outlines && stylePrefs.outlines) || (s.ao > 0 && stylePrefs.lighting));
    if (want && !this.style) this.style = new StylePass(s.msaa);
    if (c && this.style) {
      const p0 = c.passes[0];
      // only swap our own passes (another module may have replaced passes[0], e.g. the ?hd slice)
      if (p0 === this.renderPass || p0 === this.style) {
        c.passes[0] = want ? this.style : this.renderPass!;
        // MSAA happens in the style pass's own target; the ping-pong targets only take full-screen passes
        const ns = want ? 0 : s.msaa;
        if (c.renderTarget1.samples !== ns) {
          // a render target can't change its sample count once allocated: drop the GL side, it re-allocates
          c.renderTarget1.dispose();
          c.renderTarget2.dispose();
          c.renderTarget1.samples = c.renderTarget2.samples = ns;
        }
      }
      this.style.setSamples(s.msaa);
      this.style.aoScale = stylePrefs.lighting ? s.ao : 0;
      this.style.line = s.outlines && stylePrefs.outlines ? 1 : 0;
      this.style.lineFar = s.ao > 0 ? 150 : 110;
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
    return this.light;
  }

  private resize(): void {
    if (!this.composer) return;
    const pr = this.renderer.getPixelRatio();
    this.composer.setPixelRatio(pr);
    this.composer.setSize(innerWidth, innerHeight);
    // (stripefix) floor, like the canvas and the composer targets (WebGL truncates their fractional sizes): with round the
    // scene target was a row / column bigger than the frame at fractional sizes (1497 x 435 css at 1.5 -> 2246 x 653 vs
    // 2245 x 652) and every pass sampled it slightly rescaled
    this.style?.setSize(Math.floor(innerWidth * pr), Math.floor(innerHeight * pr)); // (style)
    // bloom at a quarter of the render size is plenty (and cheap)
    this.bloom?.setSize(Math.round(innerWidth * pr * 0.5), Math.round(innerHeight * pr * 0.5));
  }

  /** Shadow casters / receivers: re-scanned every couple of seconds (NPCs, events and props come and go). */
  private flagShadows(): void {
    this.scene.traverse((o) => {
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
      const big = m.geometry.boundingSphere ? m.geometry.boundingSphere.radius > 1500 : false;
      // userData.noShadow: opt-out for fine detail that would only cost shadow-pass time (town facade trim)
      m.castShadow =
        !m.userData.noShadow &&
        !mat.transparent &&
        !big &&
        n !== "terrain" &&
        n !== "terrain-detail" &&
        n !== "trees-impostor" &&
        n !== "trees-mid" &&
        (mat as THREE.MeshLambertMaterial).alphaTest === 0;
    });
  }

  /** Day/night from the clock (same curve as the sky). */
  setHour(hours: number): void {
    const h = ((hours % 24) + 24) % 24;
    const x = Math.min(Math.max(1 - (Math.abs(h - 12) - 1.8) / 2.6, 0), 1);
    this.night = 1 - x * x * (3 - 2 * x);
    // (style) time-of-day grade: blend the neighbouring palette keys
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

  /** Call once per frame before render(): moves the shadow box with the focus point (the player). */
  update(dt: number, focus: THREE.Vector3, probeQuality = true): void {
    this.time += dt;
    if (probeQuality) quality.probe(dt * 1000, true);
    const s = this.spec;
    const L = this.findLight();
    if (!L || s.shadow <= 0) return;
    this.flagT -= dt;
    if (this.flagT <= 0) {
      this.flagT = 2;
      this.flagShadows();
    }
    // the sky sets the light direction each frame as position (target at origin)
    if (!L.position.equals(this.lastSet)) this.sunDir.copy(L.position).normalize();
    const range = s.shadowRange;
    // centre the box a little ahead of the camera, snapped to shadow texels (no shimmering)
    const texel = (2 * range) / s.shadow;
    const q = _q.setFromUnitVectors(_Z, this.sunDir); // (perf) scratch objects, no per-frame allocations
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
    L.shadow.autoUpdate = s.shadow >= 2048 ? this.shadowCadence.due(dt) : ++this.mediumShadowFrame % 2 === 0;
    if (!L.shadow.autoUpdate) L.shadow.needsUpdate = false;
  }

  render(scene: THREE.Scene, camera: THREE.Camera, outdoor: boolean): void {
    // the atmosphere extras only belong to the outdoor world
    let saved: Float32Array | null = null;
    if (!outdoor) {
      saved = FOG_A.slice();
      FOG_A.fill(0);
    }
    // (style) painterly ramp + rim: shared uniforms (render/style.ts); cool sky rim outdoors, warm indoors
    const lit = this.spec.styleLight && stylePrefs.lighting;
    STYLE_L[0] = lit ? 0.5 : 0;
    STYLE_L[1] = lit ? (outdoor ? 0.35 + 0.25 * this.night : 0.3) : 0;
    if (outdoor) STYLE_RIM.set([0.42 + 0.2 * (1 - this.night), 0.58 + 0.1 * (1 - this.night), 1.0, 0]);
    else STYLE_RIM.set([1.0, 0.62, 0.34, 0]);
    if (this.composer && this.renderPass && this.final) {
      this.renderPass.scene = scene;
      this.renderPass.camera = camera;
      const u = this.final.uniforms;
      u.uExposure.value = this.renderer.toneMappingExposure;
      u.uNight.value = outdoor ? this.night : 0.3;
      u.uAspect.value = innerWidth / innerHeight;
      u.uTime.value = (this.time * 60) % 1000;
      const n = outdoor ? this.night : 0.3;
      const old: GradeKey = [
        0,
        [0.93 + (0.88 - 0.93) * n, 0.97 + (0.95 - 0.97) * n, 1.09 + (1.16 - 1.09) * n],
        [1.05 + 0.03 * n, 1.0, 0.95 - 0.05 * n],
        1.1,
        [0, 0, 0],
      ];
      const gk = !this.spec.styleLight ? old : outdoor ? this.grade : INDOOR_KEY; // (style) old fixed day / night pair unless stylised
      (u.uLo.value as THREE.Vector3).fromArray(gk[1]);
      (u.uHi.value as THREE.Vector3).fromArray(gk[2]);
      u.uSat.value = gk[3];
      (u.uLift.value as THREE.Vector3).fromArray(stylePrefs.lighting ? gk[4] : [0, 0, 0]);
      if (this.style && this.composer.passes[0] === this.style) {
        this.style.scene = scene;
        this.style.camera = camera;
      }
      if (this.bloom) {
        this.bloom.strength = outdoor ? 0.25 + 0.2 * this.night : 0.25;
        this.bloom.threshold = outdoor ? 3.5 : 3.0;
        // (style) softer, wider, slightly lower-threshold glow: a hand-painted halo round windows and lamps
        if (lit) {
          this.bloom.radius = 0.62;
          this.bloom.threshold -= 0.6 * (outdoor ? this.night : 1);
          this.bloom.strength *= 1.1;
        } else this.bloom.radius = 0.35;
      }
      this.renderer.info.autoReset = false;
      this.renderer.info.reset();
      this.composer.render();
    } else this.renderer.render(scene, camera);
    if (saved) FOG_A.set(saved);
  }
}
