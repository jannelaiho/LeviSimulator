// Frame rendering: quality tiers, HDR post (bloom + colour grade + vignette + tone mapping + dither)
// and a tight shadow map that follows the player. main.ts calls gfx.render() instead of renderer.render().
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { FOG_A } from "./atmosphere";
import { quality, type TierSpec } from "./quality";
import { yardRange } from "../world/yards";

export { quality, mountQualitySetting } from "./quality";

/** Final pass: colour grade (cool shadows / warm highlights), vignette, ACES, sRGB, dither. */
const FinalShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uExposure: { value: 1 },
    uNight: { value: 0 },
    uAspect: { value: 1.6 },
    uTime: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uExposure, uNight, uAspect, uTime;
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
      // split toning: blue-violet shadows, warm highlights (stronger at night)
      vec3 lo = mix(vec3(0.93, 0.97, 1.09), vec3(0.88, 0.95, 1.16), uNight);
      vec3 hi = mix(vec3(1.05, 1.0, 0.95), vec3(1.08, 1.0, 0.9), uNight);
      c *= mix(lo, hi, smoothstep(0.03, 0.9, l));
      // a little more colour
      c = max(mix(vec3(l), c, 1.1), 0.0);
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

const _q = new THREE.Quaternion(), _qi = new THREE.Quaternion(), _f = new THREE.Vector3(), _Z = new THREE.Vector3(0, 0, 1);

export class Graphics {
  composer: EffectComposer | null = null;
  private renderPass: RenderPass | null = null;
  bloom: UnrealBloomPass | null = null;
  final: ShaderPass | null = null;
  private light: THREE.DirectionalLight | null = null;
  private lastSet = new THREE.Vector3(NaN, 0, 0);
  private sunDir = new THREE.Vector3(0, 1, 0);
  private flagT = 0;
  private time = 0;
  private frameN = 0;
  /** 0 day .. 1 night (set by main from the world clock) */
  night = 0;
  spec: TierSpec;

  constructor(private renderer: THREE.WebGLRenderer, private scene: THREE.Scene) {
    this.spec = quality.spec;
    this.applyTier();
    quality.onChange(() => {
      this.spec = quality.spec;
      this.applyTier();
    });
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
      }
    }
    if (was !== r.shadowMap.enabled) this.scene.traverse((o) => {
      const m = (o as THREE.Mesh).material;
      if (m) for (const mm of Array.isArray(m) ? m : [m]) mm.needsUpdate = true;
    });
    this.flagT = 0;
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
      const lit = (mat as THREE.MeshLambertMaterial).isMeshLambertMaterial || (mat as THREE.MeshStandardMaterial).isMeshStandardMaterial || (mat as THREE.MeshPhongMaterial).isMeshPhongMaterial;
      if (!lit) return;
      if (!m.receiveShadow) {
        m.receiveShadow = true;
        mat.needsUpdate = true;
      }
      const n = m.name;
      const big = m.geometry.boundingSphere ? m.geometry.boundingSphere.radius > 1500 : false;
      // userData.noShadow: opt-out for fine detail that would only cost shadow-pass time (town facade trim)
      m.castShadow = !m.userData.noShadow && !mat.transparent && !big && n !== "terrain" && n !== "terrain-detail" && n !== "trees-impostor" && n !== "trees-mid" && (mat as THREE.MeshLambertMaterial).alphaTest === 0;
    });
  }

  /** Day/night from the clock (same curve as the sky). */
  setHour(hours: number): void {
    const h = ((hours % 24) + 24) % 24;
    const x = Math.min(Math.max(1 - (Math.abs(h - 12) - 1.8) / 2.6, 0), 1);
    this.night = 1 - x * x * (3 - 2 * x);
  }

  /** Call once per frame before render(): moves the shadow box with the focus point (the player). */
  update(dt: number, focus: THREE.Vector3): void {
    this.time += dt;
    quality.probe(dt * 1000, true);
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
    // medium: refresh the shadow map every other frame
    this.frameN++;
    L.shadow.autoUpdate = s.shadow >= 2048 || this.frameN % 2 === 0;
    if (!L.shadow.autoUpdate) L.shadow.needsUpdate = false;
  }

  render(scene: THREE.Scene, camera: THREE.Camera, outdoor: boolean): void {
    // the atmosphere extras only belong to the outdoor world
    let saved: Float32Array | null = null;
    if (!outdoor) {
      saved = FOG_A.slice();
      FOG_A.fill(0);
    }
    if (this.composer && this.renderPass && this.final) {
      this.renderPass.scene = scene;
      this.renderPass.camera = camera;
      const u = this.final.uniforms;
      u.uExposure.value = this.renderer.toneMappingExposure;
      u.uNight.value = outdoor ? this.night : 0.3;
      u.uAspect.value = innerWidth / innerHeight;
      u.uTime.value = (this.time * 60) % 1000;
      if (this.bloom) {
        this.bloom.strength = outdoor ? 0.25 + 0.2 * this.night : 0.25;
        this.bloom.threshold = outdoor ? 3.5 : 3.0;
      }
      this.renderer.info.autoReset = false;
      this.renderer.info.reset();
      this.composer.render();
    } else this.renderer.render(scene, camera);
    if (saved) FOG_A.set(saved);
  }
}
