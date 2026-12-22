import * as THREE from "three";
import { artMaterial } from "../art/hooks";
import { lowGradeUniforms } from "../render/lowGrade";
import { fellY } from "../world/fell";
import type { PlumeLight } from "../world/plumes";

const N = 49;
const CELL_M = 3;
const HALF_M = ((N - 1) * CELL_M) / 2;
const REACH_M = HALF_M - CELL_M;
const SHEETS = 2;
const BARE_FROM_Y = fellY(425);
const BARE_FULL_Y = fellY(470);
const VIEW_FADE_FROM_M = 35;
const VIEW_ABOVE_M = 60;
const PAN_WRAP_M = 240;
const RUN = 0.8;
const RUN_MAX_MS = 15;
const TURN_RATE = 0.05;
const RISE_TAU = 3;
const VEER_TAU = 0.8;
const VEER_COS = Math.cos(0.6);
const SEEN = 0.01;

export const driftAmount = (windMs: number, tempC: number): number =>
  THREE.MathUtils.smoothstep(windMs, 1.2, 4.2) * (1 - THREE.MathUtils.smoothstep(tempC, -1.5, 1));

const wrap = (v: number): number => ((v % PAN_WRAP_M) + PAN_WRAP_M) % PAN_WRAP_M;

export interface DriftAir {
  windMs: number;
  tempC: number;
  blowX: number;
  blowZ: number;
}

export class Spindrift {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry, THREE.ShaderMaterial>;
  private readonly ground = new Float32Array(N * N * 2);
  private readonly groundAttr = new THREE.BufferAttribute(this.ground, 2);
  private readonly cam = new THREE.Vector3();
  private readonly dir = new THREE.Vector2(1, 0);
  private readonly pan = new THREE.Vector2();
  private readonly run = new THREE.Vector3();
  private readonly amount = { value: 0 };
  private readonly ambient = new THREE.Color();
  private readonly sun = new THREE.Color();
  private readonly sunDir = new THREE.Vector3(0, 1, 0);
  private lifted = 0;
  private fresh = true;
  private cellX = NaN;
  private cellZ = NaN;

  constructor(
    noise: THREE.Texture,
    private readonly heightAt: (x: number, z: number) => number,
    private readonly woodsAt: (x: number, z: number) => number,
  ) {
    const geo = new THREE.InstancedBufferGeometry();
    geo.instanceCount = SHEETS;
    const pos = new Float32Array(N * N * 3);
    for (let j = 0, i = 0; j < N; j++)
      for (let k = 0; k < N; k++, i += 3) {
        pos[i] = k * CELL_M - HALF_M;
        pos[i + 2] = j * CELL_M - HALF_M;
      }
    const idx = new Uint16Array((N - 1) * (N - 1) * 6);
    for (let j = 0, i = 0; j < N - 1; j++)
      for (let k = 0; k < N - 1; k++) {
        const a = j * N + k;
        idx[i++] = a;
        idx[i++] = a + N;
        idx[i++] = a + 1;
        idx[i++] = a + 1;
        idx[i++] = a + N;
        idx[i++] = a + N + 1;
      }
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("ground", this.groundAttr.setUsage(THREE.DynamicDrawUsage));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog),
        ...lowGradeUniforms(),
        uNoise: { value: noise },
        uCam: { value: this.cam },
        uDir: { value: this.dir },
        uPan: { value: this.pan },
        uRun: { value: this.run },
        uAmount: this.amount,
        uAmbient: { value: this.ambient },
        uSun: { value: this.sun },
        uSunDir: { value: this.sunDir },
      },
      vertexShader: `
        attribute vec2 ground;
        uniform vec3 uCam;
        uniform vec2 uDir, uPan;
        uniform float uAmount;
        varying vec2 vWind;
        varying vec3 vRay;
        varying float vA, vSheet;
        #include <fog_pars_vertex>
        void main() {
          vSheet = float(gl_InstanceID);
          vec3 world = vec3(position.x + modelMatrix[3].x, ground.x + 0.1 + vSheet * 0.35, position.z + modelMatrix[3].z);
          vRay = world - uCam;
          vWind = vec2(dot(vRay.xz, uDir), dot(vRay.xz, vec2(-uDir.y, uDir.x))) + uPan;
          float away = length(vRay.xz);
          vA = ground.y * uAmount * (1.0 - smoothstep(${(REACH_M * 0.45).toFixed(1)}, ${REACH_M.toFixed(1)}, away)) * (1.0 - 0.45 * vSheet);
          vec4 mvPosition = viewMatrix * vec4(world, 1.0);
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: `
        uniform sampler2D uNoise;
        uniform vec3 uAmbient, uSun, uSunDir, uRun;
        uniform float uAmount;
        varying vec2 vWind;
        varying vec3 vRay;
        varying float vA, vSheet;
        #include <fog_pars_fragment>
        void main() {
          if (vA < 0.004) discard;
          float gust = texture2D(uNoise, vec2((vWind.x - uRun.z) / 240.0, vWind.y / 120.0)).r;
          vec2 w = vWind;
          w.y += (texture2D(uNoise, vec2((w.x - uRun.y) / 120.0, w.y / 60.0) + 0.37).r - 0.5) * 9.0;
          float a = texture2D(uNoise, vec2((w.x - uRun.x) / 80.0, w.y / 12.0 + vSheet * 0.31)).r;
          float b = texture2D(uNoise, vec2((w.x - uRun.y) / 60.0 + 0.5, w.y / 7.5 + vSheet * 0.17)).r;
          float ribbon = (1.0 - smoothstep(0.0, 0.085, abs(a - 0.5))) * (0.35 + 1.3 * b);
          float strands = texture2D(uNoise, vec2((w.x - uRun.x) / 48.0 + 0.2, w.y / 3.0 + vSheet * 0.43)).r;
          ribbon *= 0.55 + 0.9 * smoothstep(0.35, 0.65, strands);
          float haze = smoothstep(0.42, 0.75, b) * (0.5 + strands);
          float swell = smoothstep(0.6 - 0.25 * uAmount, 0.76 - 0.2 * uAmount, gust);
          float near = smoothstep(0.6, 3.5, length(vRay));
          float alpha = vA * near * (0.12 + 0.88 * swell) * (1.1 * ribbon * ribbon + 0.32 * haze);
          float glow = pow(max(dot(normalize(vRay), uSunDir), 0.0), 5.0);
          gl_FragColor = vec4(uAmbient + uSun * (0.55 + 0.9 * glow), min(alpha, 0.85));
          #include <fog_linear_fragment>
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      fog: true,
    });
    artMaterial("spindrift", mat);
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.name = "spindrift";
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 11;
    this.mesh.visible = false;
  }

  hide(): void {
    this.mesh.visible = false;
    this.lifted = 0;
    this.fresh = true;
  }

  update(dt: number, camera: THREE.Vector3, air: DriftAir, light: PlumeLight): void {
    const blow = Math.hypot(air.blowX, air.blowZ);
    const x = blow > 0.01 ? air.blowX / blow : this.dir.x;
    const z = blow > 0.01 ? air.blowZ / blow : this.dir.y;
    const starting = this.lifted <= SEEN;
    if (starting) this.dir.set(x, z);
    const veered = this.dir.x * x + this.dir.y * z < VEER_COS;
    const target = camera.y > BARE_FROM_Y && !veered ? driftAmount(air.windMs, air.tempC) : 0;
    this.lifted += (target - this.lifted) * (this.fresh ? 1 : 1 - Math.exp(-dt / (veered ? VEER_TAU : RISE_TAU)));
    this.fresh = false;
    const above = this.lifted > SEEN ? camera.y - this.heightAt(camera.x, camera.z) : VIEW_ABOVE_M;
    this.amount.value = this.lifted * (1 - THREE.MathUtils.smoothstep(above, VIEW_FADE_FROM_M, VIEW_ABOVE_M));
    const shown = this.amount.value > 0;
    this.mesh.visible = shown;
    if (!shown) return;
    this.follow(camera);
    this.cam.copy(camera);
    this.turn(x, z, dt);
    const step = Math.min(RUN_MAX_MS, blow * RUN) * dt;
    this.run.set(wrap(this.run.x + step), wrap(this.run.y + step * 0.7), wrap(this.run.z + step * 0.5));
    this.layGround(Math.round(camera.x / CELL_M), Math.round(camera.z / CELL_M));
    this.setLight(light);
  }

  /** The pattern is laid out around the camera, so a turning wind swings it there instead of sweeping it past from the map's origin. */
  private follow(camera: THREE.Vector3): void {
    const dx = camera.x - this.cam.x;
    const dz = camera.z - this.cam.z;
    this.pan.set(wrap(this.pan.x + dx * this.dir.x + dz * this.dir.y), wrap(this.pan.y - dx * this.dir.y + dz * this.dir.x));
  }

  private turn(x: number, z: number, dt: number): void {
    const off = Math.atan2(this.dir.x * z - this.dir.y * x, this.dir.x * x + this.dir.y * z);
    const a = THREE.MathUtils.clamp(off, -TURN_RATE * dt, TURN_RATE * dt);
    const c = Math.cos(a);
    const s = Math.sin(a);
    this.dir.set(this.dir.x * c - this.dir.y * s, this.dir.x * s + this.dir.y * c).normalize();
  }

  private layGround(cx: number, cz: number): void {
    if (cx === this.cellX && cz === this.cellZ) return;
    const sx = cx - this.cellX;
    const sz = cz - this.cellZ;
    this.cellX = cx;
    this.cellZ = cz;
    this.mesh.position.set(cx * CELL_M, 0, cz * CELL_M);
    this.mesh.updateMatrixWorld();
    const keep = Math.abs(sx) < N && Math.abs(sz) < N;
    if (keep) this.ground.copyWithin(Math.max(0, -(sz * N + sx) * 2), Math.max(0, (sz * N + sx) * 2));
    for (let j = 0; j < N; j++)
      for (let k = 0; k < N; k++) {
        if (keep && j + sz >= 0 && j + sz < N && k + sx >= 0 && k + sx < N) continue;
        const x = (cx + k) * CELL_M - HALF_M;
        const z = (cz + j) * CELL_M - HALF_M;
        const y = this.heightAt(x, z);
        const i = (j * N + k) * 2;
        this.ground[i] = y;
        this.ground[i + 1] = THREE.MathUtils.smoothstep(y, BARE_FROM_Y, BARE_FULL_Y) * (1 - Math.min(1, this.woodsAt(x, z) * 2));
      }
    this.groundAttr.needsUpdate = true;
  }

  private setLight(light: PlumeLight): void {
    this.ambient
      .copy(light.hemi.color)
      .lerp(light.hemi.groundColor, 0.25)
      .multiplyScalar(light.hemi.intensity / Math.PI);
    this.sun.copy(light.dir.color).multiplyScalar(light.dir.intensity / Math.PI);
    this.sunDir.copy(light.dir.position).sub(light.dir.target.position).normalize();
  }
}
