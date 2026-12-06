// Northern lights: folded curtains low over the northern sky (towards -z), animated entirely in shaders.
// Each curtain is a strip on a sky sphere (radius 80, drawn at the far plane by the sky group); the
// vertex shader sways and folds it, the fragment shader draws the ragged bright lower edge, the vertical
// rays drifting along the curtain, and the green -> violet colour with height.
// Low quality: fewer segments, two curtains, a single noise octave.
import * as THREE from "three";

const R = 80;

interface Curtain {
  /** azimuth range (radians, 0 = north) */
  a0: number;
  a1: number;
  /** base elevation (radians) and height (radians) */
  base: number;
  height: number;
  /** fold amplitude (fraction of R) and number of folds */
  fold: number;
  freq: number;
}

const CURTAINS: Curtain[] = [
  { a0: -1.5, a1: 0.6, base: 0.13, height: 0.62, fold: 0.1, freq: 2.5 },
  { a0: -0.5, a1: 1.4, base: 0.22, height: 0.55, fold: 0.12, freq: 3.2 },
  { a0: -1.1, a1: 1.0, base: 0.36, height: 0.42, fold: 0.14, freq: 4.0 },
];

export class Aurora {
  readonly mesh: THREE.Mesh;
  private mat: THREE.ShaderMaterial;
  private time = 0;
  private low: boolean;

  constructor(low = false) {
    this.low = low;
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uStrength: { value: 1 }, uActivity: { value: 0.8 } },
      defines: low ? { AURORA_LOW: 1 } : {},
      vertexShader: /* glsl */ `
        attribute vec4 curtain; // a0, a1, base, height
        attribute vec3 shape;   // fold, freq, index
        uniform float uTime;
        varying vec2 vUv;
        varying float vIdx;
        varying float vFold;
        void main() {
          float u = uv.x, v = uv.y;
          float k = shape.z;
          float t = uTime * 0.06 + k * 3.1;
          // the whole curtain drifts sideways a little; folds travel along it
          float a = mix(curtain.x, curtain.y, u) + 0.06 * sin(t * 0.7 + k);
          float fold = sin(u * shape.y * 6.2832 + t * 1.3) * 0.7 + sin(u * shape.y * 15.0 - t * 2.1 + k) * 0.3;
          #if !defined(AURORA_LOW) && defined(AURORA_STYLE)
          fold = fold * 1.25 + 0.35 * sin(u * 3.1 - t * 0.5 + k); // (style) bigger, slower S-curves
          #endif
          float rr = ${R.toFixed(1)} * (1.0 + shape.x * fold);
          float e = curtain.z + sin(u * 5.0 + k * 2.0 + t * 0.4) * 0.025 + v * curtain.w;
          float ce = cos(e);
          vec3 p = vec3(sin(a) * ce * rr, sin(e) * ${R.toFixed(1)}, -cos(a) * ce * rr);
          vUv = uv;
          vIdx = k;
          // folds turned edge-on look brighter (longer path through the glowing sheet)
          vFold = cos(u * shape.y * 6.2832 + t * 1.3);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
          gl_Position.z = gl_Position.w * 0.999999;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uTime, uStrength, uActivity;
        varying vec2 vUv;
        varying float vIdx;
        varying float vFold;
        float h1(float n) { return fract(sin(n) * 43758.5453); }
        float n1(float x) { float i = floor(x); float f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(h1(i), h1(i + 1.0), f); }
        void main() {
          float u = vUv.x, v = vUv.y;
          float t = uTime + vIdx * 17.0;
          float x = u * 12.0;
          // vertical rays drifting along the curtain
          #ifdef AURORA_LOW
            float rays = n1(x * 10.0 + t * 0.3);
            rays = 0.25 + 0.75 * rays * rays;
          #elif !defined(AURORA_STYLE)
            float rays = 0.5 * n1(x * 8.0 + t * 0.22) + 0.3 * n1(x * 23.0 - t * 0.45) + 0.2 * n1(x * 61.0 + t * 0.9);
            rays = 0.25 + 0.75 * rays * rays;
          #else
            // (style, off: AURORA_STYLE define not set yet) painted look: soft, broad rays plus a sheen flowing along the ribbon instead of fine noisy streaks
            float rays = 0.6 * n1(x * 4.0 + t * 0.12) + 0.4 * n1(x * 9.0 - t * 0.25);
            rays = 0.45 + 0.55 * rays * rays;
            rays *= 0.8 + 0.35 * smoothstep(0.35, 0.95, 0.5 + 0.5 * sin((u * 5.0 + v * 0.8) * 6.2832 - t * 0.45));
          #endif
          // brightness pulses travelling along the band; patchy coverage
          float pulse = 0.6 + 0.4 * sin(u * 9.0 - t * 0.35 + vIdx * 2.0);
          float band = smoothstep(0.25, 0.75, n1(u * 3.5 + t * 0.025 + vIdx * 5.0));
          // ragged, sharp lower edge, long fade upwards
          #if defined(AURORA_LOW) || !defined(AURORA_STYLE)
          float edge0 = 0.03 + 0.07 * n1(x * 3.0 + t * 0.15);
          #else
          float edge0 = 0.03 + 0.06 * n1(x * 1.2 + t * 0.1); // (style) a smoother, flowing lower hem
          #endif
          float vert = smoothstep(edge0 - 0.03, edge0 + 0.02, v) * exp(-(v - edge0) * 2.4);
          float lower = exp(-max(v - edge0, 0.0) * 14.0); // the bright bottom rim
          float ends = smoothstep(0.0, 0.2, u) * smoothstep(1.0, 0.8, u);
          float fold = 0.75 + 0.25 * vFold * vFold;
          float a = rays * band * vert * ends * pulse * fold * uStrength;
          // oxygen green low down, violet / magenta higher; the rim goes whitish-green, strong storms show a pink fringe
          vec3 green = vec3(0.12, 1.0, 0.42);
          vec3 violet = vec3(0.55, 0.18, 0.95);
          #if defined(AURORA_LOW) || !defined(AURORA_STYLE)
          vec3 col = mix(green, violet, smoothstep(0.25, 0.85, v));
          col = mix(col, vec3(0.65, 1.0, 0.75), lower * 0.5);
          #else
          // (style) colour in soft posterised bands: mint hem, green body, teal, then violet crown
          vec3 col = mix(vec3(0.55, 1.0, 0.78), green, smoothstep(0.1, 0.16, v - edge0));
          col = mix(col, vec3(0.1, 0.85, 0.75), smoothstep(0.34, 0.42, v));
          col = mix(col, violet, smoothstep(0.58, 0.7, v));
          #endif
          col += vec3(0.9, 0.1, 0.45) * lower * smoothstep(0.6, 1.0, uActivity) * 0.35 * (1.0 - smoothstep(0.0, 0.04, v - edge0 + 0.04));
          gl_FragColor = vec4(col * a * (1.0 + 0.8 * lower), 1.0);
          #include <colorspace_fragment>
        }`,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: false,
    });
    this.mesh = new THREE.Mesh(this.geometry(), this.mat);
    this.mesh.name = "aurora";
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -998;
  }

  private geometry(): THREE.BufferGeometry {
    const list = this.low ? CURTAINS.slice(0, 2) : CURTAINS;
    const segs = this.low ? 64 : 180;
    const rows = this.low ? 1 : 3; // a few rows so the vertical profile isn't stretched across 2 vertices
    const pos: number[] = [],
      uv: number[] = [],
      cur: number[] = [],
      shp: number[] = [],
      idx: number[] = [];
    list.forEach((c, k) => {
      const start = pos.length / 3;
      for (let i = 0; i <= segs; i++) {
        for (let j = 0; j <= rows; j++) {
          pos.push(0, 0, 0); // placed in the vertex shader
          uv.push(i / segs, j / rows);
          cur.push(c.a0, c.a1, c.base, c.height);
          shp.push(c.fold, c.freq, k);
        }
      }
      const W = rows + 1;
      for (let i = 0; i < segs; i++) {
        for (let j = 0; j < rows; j++) {
          const a = start + i * W + j;
          idx.push(a, a + W, a + 1, a + 1, a + W, a + W + 1);
        }
      }
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute("curtain", new THREE.Float32BufferAttribute(cur, 4));
    g.setAttribute("shape", new THREE.Float32BufferAttribute(shp, 3));
    g.setIndex(idx);
    return g;
  }

  /** Switch between the simple (low tier) and full curtains. */
  setLow(low: boolean): void {
    if (low === this.low) return;
    this.low = low;
    this.mesh.geometry.dispose();
    this.mesh.geometry = this.geometry();
    this.mat.defines = low ? { AURORA_LOW: 1 } : {};
    this.mat.needsUpdate = true;
  }

  /** strength: visible amount 0..1 (already includes darkness / clouds); activity 0..1 shapes the colours. */
  update(dt: number, strength: number, activity: number): void {
    // more active = faster motion
    this.time += dt * (0.6 + 0.9 * activity);
    const u = this.mat.uniforms;
    u.uTime.value = this.time;
    // slow breathing, plus brief brightenings during strong activity
    const s = this.time;
    const breathe = 0.7 + 0.3 * Math.sin(s * 0.05) * Math.sin(s * 0.13 + 1.0);
    const surge = activity > 0.6 ? 1 + 0.5 * Math.max(0, Math.sin(s * 0.021) * Math.sin(s * 0.17)) : 1;
    u.uStrength.value = strength * breathe * surge * (0.8 + 0.6 * activity);
    u.uActivity.value = activity;
    this.mesh.visible = u.uStrength.value > 0.005;
  }
}
