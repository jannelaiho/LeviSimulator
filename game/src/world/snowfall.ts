// GPU-animated particles: gentle snowfall around the camera (stronger, wind-blown on the fell top),
import * as THREE from "three";
import { artMaterial, artValue } from "../art/hooks";
import { rng } from "./util";
import { weather } from "../render/weather";
import { lowGradeUniforms } from "../render/lowGrade";
import { quality } from "../render/quality";
import { fallingSnowVisual, stormVisual } from "./stormVisual";

export const flakeWind = new THREE.Vector2();

export class Snowfall {
  readonly points: THREE.Points;
  private mat: THREE.ShaderMaterial;
  private gust = 0;
  private time = 0;
  private readonly flakeCount = artValue("flakeCount", (amount: number, most: number) => amount * most);
  constructor(
    private count = 30000,
    private box = 60,
  ) {
    const r = rng(17);
    const pos = new Float32Array(count * 3);
    const seed = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = r() * box;
      pos[i * 3 + 1] = r() * box * 0.5;
      pos[i * 3 + 2] = r() * box;
      seed[i] = r();
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("seed", new THREE.BufferAttribute(seed, 1));
    this.mat = new THREE.ShaderMaterial({
      uniforms: {
        ...lowGradeUniforms(),
        uTime: { value: 0 },
        uCam: { value: new THREE.Vector3() },
        uWind: { value: new THREE.Vector3() },
        uBright: { value: 1 },
        uDensity: { value: 1 },
        uSnowStyle: { value: new THREE.Vector2() },
        uVelocity: { value: new THREE.Vector2() },
        uScale: { value: 400 },
      },
      vertexShader: `
        attribute float seed;
        uniform float uTime, uScale, uDensity;
        uniform vec3 uCam, uWind;
        uniform vec2 uSnowStyle, uVelocity;
        varying float vA;
        varying vec2 vFlakeAxis;
        varying float vStretch;
        void main() {
          float B = ${box.toFixed(1)};
          vec3 size = vec3(B, B * 0.5, B);
          float fall = 0.7 + seed * 0.6;
          vec3 p = position + vec3(uWind.x, -fall * uTime, uWind.z); // uWind: integrated wind drift (m)
          p.x += sin(uTime * (0.7 + seed) + seed * 40.0) * 0.6;
          p.z += cos(uTime * (0.6 + seed) + seed * 30.0) * 0.6;
          p = mod(p - uCam + size * 0.5, size) - size * 0.5 + uCam;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          float d = -mv.z;
          float edge = 1.0 - smoothstep(B * 0.3, B * 0.5, length(p.xz - uCam.xz));
          float flakeSize = uScale * (0.035 + seed * 0.03) / max(d, 0.5);
          vA = edge * smoothstep(0.4, 2.0, d) * step(seed, uDensity);
          vStretch = 1.0;
          vFlakeAxis = vec2(0.0, 1.0);
          if (uSnowStyle.x > 0.0 || uSnowStyle.y > 0.0) {
            vec3 windView = mat3(viewMatrix) * vec3(uVelocity.x, -mix(1.6, 0.5, uSnowStyle.y), uVelocity.y);
            vec2 screenWind = vec2(windView.x, -windView.y) + vec2(0.0001, 0.0001);
            vFlakeAxis = normalize(screenWind);
            float windSnow = max(uSnowStyle.y, smoothstep(0.28, 0.75, uSnowStyle.x) * 0.42);
            float streak = windSnow * smoothstep(0.8, 6.0, length(screenWind)) * (0.35 + seed * 0.65);
            vStretch += streak * (1.7 + 1.1 * uSnowStyle.y);
            flakeSize *= mix(1.05, 0.72, uSnowStyle.y) * (0.76 + seed * 0.43);
            // Low, wind-aligned ribbons break up the even particle density during gusts.
            vec2 crossWind = normalize(vec2(-uVelocity.y, uVelocity.x) + vec2(0.001));
            float band = sin(dot(p.xz - uWind.xz, crossWind) * 0.29 + p.y * 0.61 + uTime * 0.8);
            float stream = smoothstep(-0.15, 0.85, band);
            vA *= mix(1.0, 0.35 + 0.52 * stream, uSnowStyle.y) * mix(0.92, 0.45, smoothstep(8.0, 27.0, d));
          }
          gl_PointSize = clamp(flakeSize * vStretch, 1.0, 14.0);

        }`,
      fragmentShader: `
        uniform float uBright;
        varying float vA;
        varying vec2 vFlakeAxis;
        varying float vStretch;
        void main() {
          vec2 offset = gl_PointCoord - 0.5;
          float across = dot(offset, vec2(-vFlakeAxis.y, vFlakeAxis.x)) * vStretch;
          float along = dot(offset, vFlakeAxis);
          float a = 1.0 - smoothstep(0.15, 0.5, length(vec2(across, along)));
          gl_FragColor = vec4(vec3(0.92, 0.95, 1.0) * uBright, a * vA * 0.85);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      transparent: true,
      depthWrite: false,
      fog: false,
    });
    artMaterial("snowfall", this.mat);
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 20;
    this.points.name = "snowfall";
    this.near = this.nearLayer();
    this.points.add(this.near.points);
  }

  private near: { points: THREE.Points; mat: THREE.ShaderMaterial; count: number };
  private nearLayer(): { points: THREE.Points; mat: THREE.ShaderMaterial; count: number } {
    const count = 420,
      B = 10;
    const r = rng(29);
    const pos = new Float32Array(count * 3);
    const seed = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = r() * B;
      pos[i * 3 + 1] = r() * B;
      pos[i * 3 + 2] = r() * B;
      seed[i] = r();
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("seed", new THREE.BufferAttribute(seed, 1));
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        ...lowGradeUniforms(),
        uTime: { value: 0 },
        uCam: { value: new THREE.Vector3() },
        uWind: { value: new THREE.Vector3() },
        uScale: { value: 400 },
        uBright: { value: 1 },
        uAmt: { value: 1 },
      },
      vertexShader: `
        attribute float seed;
        uniform float uTime, uScale, uAmt;
        uniform vec3 uCam, uWind;
        varying float vA;
        void main() {
          float B = ${B.toFixed(1)};
          vec3 p = position + vec3(uWind.x, -(0.45 + seed * 0.35) * uTime, uWind.z);
          p.x += sin(uTime * (0.5 + seed) + seed * 40.0) * 0.5;
          p.z += cos(uTime * (0.4 + seed) + seed * 30.0) * 0.5;
          p = mod(p - uCam + B * 0.5, vec3(B)) - B * 0.5 + uCam;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          float d = -mv.z;
          gl_PointSize = clamp(uScale * (0.05 + seed * 0.05) / max(d, 0.3), 1.0, 64.0);
          // out of focus close to the lens: fade in from 0.7 m, out towards the box edge
          vA = smoothstep(0.7, 1.6, d) * (1.0 - smoothstep(B * 0.3, B * 0.5, length(p - uCam))) * step(seed, uAmt);
        }`,
      fragmentShader: `
        uniform float uBright;
        varying float vA;
        void main() {
          vec2 c = gl_PointCoord - 0.5;
          float r = length(c);
          // a soft painted disc with a slightly brighter rim (like a bokeh blob in key art)
          float a = smoothstep(0.5, 0.3, r) * (0.75 + 0.25 * smoothstep(0.15, 0.4, r));
          gl_FragColor = vec4(vec3(0.9, 0.94, 1.0) * uBright, a * vA * 0.55);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      transparent: true,
      depthWrite: false,
      fog: false,
    });
    artMaterial("snowfallNear", mat);
    const points = new THREE.Points(g, mat);
    points.frustumCulled = false;
    points.renderOrder = 21;
    points.name = "snowfall-near";
    return { points, mat, count };
  }

  setNight(n: number): void {
    this.mat.uniforms.uBright.value = 1.0 - 0.3 * n;
    this.near.mat.uniforms.uBright.value = 0.85 - 0.3 * n;
  }

  update(dt: number, camera: THREE.Camera, exposure: number, viewportH: number): void {
    this.time += dt;
    const u = this.mat.uniforms;
    u.uTime.value = this.time;
    (u.uCam.value as THREE.Vector3).copy(camera.position);
    this.gust = 0.5 + 0.5 * Math.sin(this.time * 0.23) * Math.sin(this.time * 0.61 + 1.3);
    const w = exposure * (5 + 9 * this.gust);
    const drift = u.uWind.value as THREE.Vector3;
    flakeWind.set(weather.windX + w * 0.85, weather.windZ + w * 0.5);
    drift.x = (drift.x + flakeWind.x * dt) % this.box;
    drift.z = (drift.z + flakeWind.y * dt) % this.box;
    const amt = Math.min(1, weather.snow + exposure * (0.25 + 0.3 * weather.snow));
    const n = Math.min(this.count, Math.round(this.flakeCount(amt, weather.maxFlakes)));
    this.points.geometry.setDrawRange(0, n);
    this.points.visible = n > 0;
    u.uDensity.value = 1;
    const storm = stormVisual();
    (u.uSnowStyle.value as THREE.Vector2).set(fallingSnowVisual(), storm);
    (u.uVelocity.value as THREE.Vector2).copy(flakeWind);
    u.uScale.value = viewportH * 0.5 * (1 + 0.9 * weather.snow);
    const nu = this.near.mat.uniforms;
    const on = quality.spec.nearSnow && n > 0;
    this.near.points.visible = on;
    if (on) {
      nu.uTime.value = this.time;
      (nu.uCam.value as THREE.Vector3).copy(camera.position);
      (nu.uWind.value as THREE.Vector3).copy(drift);
      nu.uAmt.value = Math.min(1, amt * (1.4 - storm * 0.95));
      nu.uScale.value = viewportH * 0.5;
    }
  }
}
