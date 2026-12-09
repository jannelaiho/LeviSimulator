/**
 * Live 3D preview of a character look: its own small WebGL renderer + one-character batch,
 * idling and slowly turning (drag to turn). Also renders still portraits for the title-screen cards.
 */
import * as THREE from "three";
import { CharacterBatch, newPose, type Look, type Pose } from "../npc/rig";
import { idlePose } from "../npc/anim";

export class LookPreview {
  readonly canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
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

  constructor() {
    // Keep the secondary preview context as small as possible on mobile GPUs.
    // Portrait capture reads the canvas immediately after render(), so it does not
    // need a permanently preserved drawing buffer.
    this.renderer = new THREE.WebGLRenderer({ antialias: false, alpha: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 1));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.canvas = this.renderer.domElement;
    this.canvas.className = "pf-canvas";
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
    this.canvas.addEventListener("pointerdown", (e) => {
      this.drag = e.clientX;
      this.canvas.setPointerCapture(e.pointerId);
    });
    this.canvas.addEventListener("pointermove", (e) => {
      if (this.drag === null) return;
      this.yaw += (e.clientX - this.drag) * 0.012;
      this.drag = e.clientX;
    });
    const up = () => (this.drag = null);
    this.canvas.addEventListener("pointerup", up);
    this.canvas.addEventListener("pointercancel", up);
  }

  setLook(l: Look): void {
    this.look = l;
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
    host.append(this.canvas);
    this.stop();
    let last = performance.now();
    const loop = (now: number) => {
      this.raf = requestAnimationFrame(loop);
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      this.t += dt;
      if (this.drag === null) this.yaw += this.spin * dt;
      const w = Math.max(1, host.clientWidth),
        h = Math.max(1, host.clientHeight);
      if (this.canvas.width !== Math.round(w * this.renderer.getPixelRatio()) || this.canvas.height !== Math.round(h * this.renderer.getPixelRatio()))
        this.renderer.setSize(w, h, true);
      this.draw(w, h);
    };
    this.raf = requestAnimationFrame(loop);
  }

  stop(): void {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  portrait(l: Look, w = 150, h = 190): string {
    const was = this.look,
      yaw = this.yaw,
      t = this.t;
    this.look = l;
    this.yaw = 0.45;
    this.t = 1.2;
    this.renderer.setSize(w, h, false);
    this.draw(w, h);
    const url = this.canvas.toDataURL("image/png");
    this.look = was;
    this.yaw = yaw;
    this.t = t;
    return url;
  }
}
