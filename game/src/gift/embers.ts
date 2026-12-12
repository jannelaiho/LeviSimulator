import * as THREE from "three";
import { LOW_END } from "../ui/device";

const N = LOW_END ? 48 : 180;

/** Glowing embers left behind fire skis: a fixed pool of additive points, nothing allocated per frame. */
export class Embers {
  readonly points: THREE.Points;
  private pos = new Float32Array(N * 3);
  private vy = new Float32Array(N);
  private age = new Float32Array(N).fill(9);
  private life = new Float32Array(N).fill(1);
  private size = new Float32Array(N);
  private heat = new Float32Array(N);
  private next = 0;

  constructor(scene: THREE.Scene) {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("aSize", new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute("aHeat", new THREE.BufferAttribute(this.heat, 1).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({
      uniforms: { uScale: { value: 400 } },
      vertexShader: `
        attribute float aSize;
        attribute float aHeat;
        uniform float uScale;
        varying float vH;
        void main() {
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = clamp(uScale * aSize / max(-mv.z, 0.3), 0.0, 24.0);
          vH = aHeat;
        }`,
      fragmentShader: `
        varying float vH;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          float a = smoothstep(0.5, 0.05, d) * vH;
          gl_FragColor = vec4(mix(vec3(0.75, 0.12, 0.02), vec3(1.0, 0.72, 0.25), vH), a);
        }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.points = new THREE.Points(g, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 14;
    this.points.name = "fire-embers";
    this.points.visible = false;
    scene.add(this.points);
  }

  emit(x: number, y: number, z: number): void {
    const i = this.next;
    this.next = (this.next + 1) % N;
    this.pos[i * 3] = x + (Math.random() - 0.5) * 0.5;
    this.pos[i * 3 + 1] = y + 0.1;
    this.pos[i * 3 + 2] = z + (Math.random() - 0.5) * 0.5;
    this.vy[i] = 0.4 + Math.random() * 0.8;
    this.age[i] = 0;
    this.life[i] = 0.6 + Math.random() * 0.9;
    this.size[i] = 0.05 + Math.random() * 0.06;
  }

  update(dt: number, viewportH: number): void {
    let live = 0;
    for (let i = 0; i < N; i++) {
      const a = (this.age[i] += dt);
      if (a >= this.life[i]) {
        this.heat[i] = 0;
        continue;
      }
      live++;
      const k = a / this.life[i];
      this.pos[i * 3 + 1] += this.vy[i] * dt;
      this.heat[i] = 1 - k;
    }
    this.points.visible = live > 0;
    if (!live) return;
    const g = this.points.geometry;
    (g.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (g.attributes.aSize as THREE.BufferAttribute).needsUpdate = true;
    (g.attributes.aHeat as THREE.BufferAttribute).needsUpdate = true;
    (this.points.material as THREE.ShaderMaterial).uniforms.uScale.value = viewportH * 0.9;
  }
}
