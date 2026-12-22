import * as THREE from "three";

const W = 48;
const H = 64;
const GROUND = 6360;
const TOP = 6420;
const BETA_R = [0.0058, 0.0135, 0.0331];
const BETA_M = 0.0026;
const BETA_O = [0.00065, 0.00188, 0.000085];
const G = 0.78;
const STEPS = 20;
const TH = 24;
const TM = 64;
/** Sun irradiance above the air, in the units of the scene's lights. */
export const SUN_E = 13;
const MULTI = 1.15;
/** Light already scattered once by the air and the snow, taken as even from all sides. */
const AMBIENT = [0.034, 0.04, 0.047];

const rho = (h: number, out: Float64Array): void => {
  out[0] = Math.exp(-h / 8);
  out[1] = Math.exp(-h / 1.2);
  out[2] = Math.max(0, 1 - Math.abs(h - 25) / 15);
};

let table: Float32Array | null = null;
const _r = new Float64Array(3);

function depthTable(): Float32Array {
  if (table) return table;
  table = new Float32Array(TH * TM * 3);
  for (let i = 0; i < TH; i++) {
    const h = 60 * (i / (TH - 1)) ** 2;
    const r = GROUND + h;
    for (let j = 0; j < TM; j++) {
      const mu = -0.2 + 1.2 * (j / (TM - 1)) ** 1.5;
      const len = -r * mu + Math.sqrt(Math.max(0, r * r * (mu * mu - 1) + TOP * TOP));
      const n = 40;
      const o = (i * TM + j) * 3;
      for (let k = 0; k < n; k++) {
        const t0 = len * (k / n) ** 2;
        const t1 = len * ((k + 1) / n) ** 2;
        const t = (t0 + t1) / 2;
        rho(Math.max(0, Math.sqrt(r * r + t * t + 2 * r * t * mu) - GROUND), _r);
        for (let c = 0; c < 3; c++) table[o + c] += _r[c] * (t1 - t0);
      }
    }
  }
  return table;
}

const _d = new Float64Array(3);
function depthTo(h: number, mu: number): Float64Array {
  const t = depthTable();
  const fi = Math.min(TH - 1.001, Math.sqrt(Math.max(0, h) / 60) * (TH - 1));
  const fj = Math.min(TM - 1.001, Math.max(0, (mu + 0.2) / 1.2) ** (1 / 1.5) * (TM - 1));
  const i = Math.floor(fi);
  const j = Math.floor(fj);
  const a = fi - i;
  const b = fj - j;
  for (let c = 0; c < 3; c++) {
    const at = (y: number, x: number) => t[(y * TM + x) * 3 + c];
    _d[c] = (at(i, j) * (1 - b) + at(i, j + 1) * b) * (1 - a) + (at(i + 1, j) * (1 - b) + at(i + 1, j + 1) * b) * a;
  }
  return _d;
}

/** A clear winter sky computed from Rayleigh, haze and ozone scattering; only redone when the sun has moved. */
export class Atmosphere {
  readonly texture: THREE.DataTexture;
  readonly sun = new THREE.Color();
  readonly skyLight = new THREE.Color();
  readonly bounce = new THREE.Color();
  readonly horizon = new THREE.Color();
  readonly sunward = new THREE.Color();
  private data = new Uint16Array(W * H * 4);
  private alt = NaN;

  constructor() {
    this.texture = new THREE.DataTexture(this.data, W, H, THREE.RGBAFormat, THREE.HalfFloatType);
    this.texture.minFilter = this.texture.magFilter = THREE.LinearFilter;
    this.texture.needsUpdate = true;
  }

  update(alt: number): void {
    if (Math.abs(alt - this.alt) < 0.003) return;
    this.alt = alt;
    const ss = Math.sin(alt);
    const cs = Math.cos(alt);
    const sunD = depthTo(0.3, ss);
    const s = [0, 1, 2].map((c) => Math.exp(-(BETA_R[c] * sunD[0] + BETA_M * 1.1 * sunD[1] + BETA_O[c] * sunD[2])) * SUN_E);
    this.sun.setRGB(s[0], s[1], s[2], THREE.LinearSRGBColorSpace);
    const sky = [0, 0, 0];
    const hz = [0, 0, 0];
    const sw = [0, 0, 0];
    const L = [0, 0, 0];
    for (let y = 0; y < H; y++) {
      const v = (y + 0.5) / H;
      const el = v * v * (Math.PI / 2);
      const mu = Math.sin(el);
      const r0 = GROUND + 0.3;
      const len = -r0 * mu + Math.sqrt(r0 * r0 * (mu * mu - 1) + TOP * TOP);
      for (let x = 0; x < W; x++) {
        const cosG = Math.cos(el) * cs * Math.cos(((x + 0.5) / W) * Math.PI) + mu * ss;
        const pr = (3 / (16 * Math.PI)) * (1 + cosG * cosG);
        const pm = (3 / (8 * Math.PI)) * (((1 - G * G) * (1 + cosG * cosG)) / ((2 + G * G) * (1 + G * G - 2 * G * cosG) ** 1.5));
        L[0] = L[1] = L[2] = 0;
        let dr = 0;
        let dm = 0;
        let doz = 0;
        for (let k = 0; k < STEPS; k++) {
          const t0 = len * (k / STEPS) ** 2;
          const t1 = len * ((k + 1) / STEPS) ** 2;
          const t = (t0 + t1) / 2;
          const dt = t1 - t0;
          const r = Math.sqrt(r0 * r0 + t * t + 2 * r0 * t * mu);
          rho(Math.max(0, r - GROUND), _r);
          const a = _r[0] * dt;
          const m = _r[1] * dt;
          const oz = _r[2] * dt;
          dr += a / 2;
          dm += m / 2;
          doz += oz / 2;
          const muS = (r0 * ss + t * cosG) / r;
          const d = depthTo(r - GROUND, muS);
          for (let c = 0; c < 3; c++) {
            const tau = BETA_R[c] * (dr + d[0]) + BETA_M * 1.1 * (dm + d[1]) + BETA_O[c] * (doz + d[2]);
            const view = Math.exp(-(BETA_R[c] * dr + BETA_M * 1.1 * dm + BETA_O[c] * doz));
            L[c] += Math.exp(-tau) * (BETA_R[c] * a * pr + BETA_M * m * pm) + view * (BETA_R[c] * a + BETA_M * m) * AMBIENT[c];
          }
          dr += a / 2;
          dm += m / 2;
          doz += oz / 2;
        }
        const o = (y * W + x) * 4;
        const solid = ((2 * Math.PI) / W) * Math.cos(el) * (v * Math.PI) * (1 / H) * mu;
        for (let c = 0; c < 3; c++) {
          const q = L[c] * SUN_E * MULTI;
          this.data[o + c] = THREE.DataUtils.toHalfFloat(q);
          sky[c] += q * solid;
          if (y > 5 && y < 14) {
            hz[c] += q / (8 * W);
            if (x < 8) sw[c] += q / 64;
          }
        }
        this.data[o + 3] = THREE.DataUtils.toHalfFloat(1);
      }
    }
    const lin = THREE.LinearSRGBColorSpace;
    this.skyLight.setRGB(sky[0], sky[1], sky[2], lin);
    this.bounce.setRGB(sky[0] + s[0] * ss, sky[1] + s[1] * ss, sky[2] + s[2] * ss, lin).multiplyScalar(0.62);
    this.horizon.setRGB(hz[0], hz[1], hz[2], lin);
    this.sunward.setRGB(Math.max(0, sw[0] - hz[0]), Math.max(0, sw[1] - hz[1]), Math.max(0, sw[2] - hz[2]), lin);
    this.texture.needsUpdate = true;
  }
}
