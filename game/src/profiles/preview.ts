import * as THREE from "three";
import { CharacterBatch, newPose, type Look, type Pose } from "../npc/rig";
import { idlePose } from "../npc/anim";
import { QUIET_FPS } from "../render/frameCap";
import { OncePerFrame } from "./oncePerFrame";

const PICTURE_YAW = 0.45;
const STILL_T = 4.5;

export class LookPreview {
  canvas!: HTMLCanvasElement;
  private _renderer: THREE.WebGLRenderer | null = null;
  private get renderer(): THREE.WebGLRenderer {
    if (!this._renderer) this.createRenderer();
    return this._renderer!;
  }
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(30, 0.75, 0.1, 50);
  private batch = new CharacterBatch(1, "preview");
  private pose: Pose = newPose();
  private look: Look | null = null;
  private raf = 0;
  private t = 0;
  private yaw = 0.5;
  private spin = 0.35;
  private drag: number | null = null;
  private stillHost: HTMLElement | null = null;
  private still = new OncePerFrame(() => this.drawStill());
  private resized = new ResizeObserver(() => this.still.ask());

  constructor() {
    this.createRenderer();
    this.batch.glow.value = 0.06;
    this.scene.add(this.batch.group);
    const hemi = new THREE.HemisphereLight(0xe4ecf6, 0x5a5650, 1.5);
    const key = new THREE.DirectionalLight(0xfff2e0, 2.2);
    key.position.set(-2, 3, -3);
    const rim = new THREE.DirectionalLight(0xbcd2ff, 1.2);
    rim.position.set(2.5, 2, 3);
    const floor = new THREE.Mesh(new THREE.CircleGeometry(0.7, 40), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.22 }));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = 0.002;
    this.scene.add(hemi, key, rim, floor);
  }

  private createRenderer(): void {
    // Keep the secondary preview context small and create it again only while
    const renderer = new THREE.WebGLRenderer({ antialias: false, alpha: true });
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    this._renderer = renderer;
    this.canvas = renderer.domElement;
    this.canvas.className = "pf-canvas";
    this.canvas.addEventListener("pointerdown", (e) => {
      this.drag = e.clientX;
      this.canvas.setPointerCapture(e.pointerId);
    });
    this.canvas.addEventListener("pointermove", (e) => {
      if (this.drag === null) return;
      this.yaw += (e.clientX - this.drag) * 0.012;
      this.drag = e.clientX;
      this.askStill();
    });
    const up = () => (this.drag = null);
    this.canvas.addEventListener("pointerup", up);
    this.canvas.addEventListener("pointercancel", up);
    this.canvas.addEventListener("webglcontextrestored", () => this.askStill());
  }

  restore(): void {
    if (!this._renderer) this.createRenderer();
  }

  dispose(): void {
    this.stop();
    const renderer = this._renderer;
    if (!renderer) return;
    this.canvas.remove();
    renderer.dispose();
    renderer.forceContextLoss();
    this._renderer = null;
  }

  setLook(l: Look): void {
    this.look = l;
    this.askStill();
  }

  private askStill(): void {
    if (this.stillHost) this.still.ask();
  }

  private draw(w: number, h: number): void {
    if (!this.look) return;
    const s = this.look.scale;
    this.camera.aspect = w / h;
    this.camera.position.set(0, 1.1 * s, -4.6);
    this.camera.lookAt(0, 0.98 * s, 0);
    this.camera.updateProjectionMatrix();
    idlePose(this.pose, this.t, 5, 0.3);
    this.batch.begin();
    this.batch.add(0, 0, 0, this.yaw, this.pose, this.look, 0);
    this.batch.end();
    this.renderer.render(this.scene, this.camera);
  }

  start(host: HTMLElement): void {
    this.restore();
    host.append(this.canvas);
    this.stop();
    let last = performance.now();
    const loop = (now: number) => {
      this.raf = requestAnimationFrame(loop);
      if (now - last < 1000 / QUIET_FPS - 4) return;
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      this.t += dt;
      if (this.drag === null) this.yaw += this.spin * dt;
      const w = Math.max(1, host.clientWidth),
        h = Math.max(1, host.clientHeight);
      this.fit(w, h);
      this.draw(w, h);
    };
    this.raf = requestAnimationFrame(loop);
  }

  startStill(host: HTMLElement): void {
    this.restore();
    this.stop();
    host.append(this.canvas);
    this.stillHost = host;
    this.yaw = PICTURE_YAW;
    this.t = STILL_T;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.resized.observe(host);
    this.still.ask();
  }

  private drawStill(): void {
    const host = this.stillHost;
    if (!host?.clientWidth || !host.clientHeight) return;
    this.fit(host.clientWidth, host.clientHeight);
    this.draw(host.clientWidth, host.clientHeight);
  }

  private fit(w: number, h: number): void {
    const ratio = this.renderer.getPixelRatio();
    if (this.canvas.width !== Math.floor(w * ratio) || this.canvas.height !== Math.floor(h * ratio)) this.renderer.setSize(w, h, true);
  }

  stop(): void {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    if (!this.stillHost) return;
    this.stillHost = null;
    this.still.cancel();
    this.resized.disconnect();
    this._renderer?.setPixelRatio(Math.min(devicePixelRatio, 1));
  }

  portrait(l: Look, w = 150, h = 190): string {
    const was = this.look,
      yaw = this.yaw,
      t = this.t;
    this.look = l;
    this.yaw = PICTURE_YAW;
    this.t = 1.2;
    this.renderer.setSize(w, h, false);
    this.draw(w, h);
    const url = this.canvas.toDataURL("image/png");
    this.look = was;
    this.yaw = yaw;
    this.t = t;
    this.askStill();
    return url;
  }
}
