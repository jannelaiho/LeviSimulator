/**
 * The picture on a video call: the other player as their own phone's front camera would see them, held at arm's
 * length. Nothing is filmed or sent: each side draws the other's character from the pose that already arrives
 * for them over the room (net/remotes.ts), so it works at any distance and costs no bandwidth.
 *
 * The character is drawn alone in a small scene of its own (one CharacterBatch of one, the world's sky colours
 * behind, a scatter of trees where the forest is), not in the world: the caller may be kilometres away, where the
 * world is drawn coarsely or not at all. It is drawn into the corner of the game's canvas before the frame is
 * drawn over it, and copied into the phone's 2D canvas from there, so it gets the game's own tone mapping and needs
 * no render target or pixel read-back. A few frames a second, 144 x 192 pixels: about 40 draw calls a frame shown,
 * 12 times a second (8 on low graphics), and nothing at all while the call is not on screen.
 */
import * as THREE from "three";
import { CharacterBatch, newPose, type Pose } from "../npc/rig";
import { idlePose } from "../npc/anim";
import { quality } from "../render/quality";
import type { RemotePlayer } from "../net/remotes";
import { scatterTrees, selfieView, TREE_MAX, VIDEO_H, VIDEO_W, type SelfieView } from "./selfie";

/** pictures a second */
const VIDEO_HZ = 12;
const VIDEO_HZ_LOW = 8;
/** front camera field of view (degrees, vertical) */
const VIDEO_FOV = 64;
/** a tree's base this far below the caller (metres) is out of the picture anyway */
const TREE_DROP_M = 40;
const INDOOR_TOP = new THREE.Color("#3a2a22");
const INDOOR_HOR = new THREE.Color("#6b4a36");
const INDOOR_HEMI = new THREE.Color("#ffd2a8");
const INDOOR_GROUND = new THREE.Color("#4a3020");
const SNOW = new THREE.Color("#dfe6f0");

export interface VideoDeps {
  renderer: THREE.WebGLRenderer;
  /** the outdoor scene: its sky light, moon or sun and fog colour light the picture */
  scene: THREE.Scene;
  heightAt(x: number, z: number): number;
  forestDensityAt?(x: number, z: number): number;
}

const _vp = new THREE.Vector4();
const _sc = new THREE.Vector4();
const _head = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _view: SelfieView = { x: 0, y: 0, z: 0, tx: 0, ty: 0, tz: 0 };
const noDensity = (): number => 0;

interface Stage {
  scene: THREE.Scene;
  cam: THREE.PerspectiveCamera;
  batch: CharacterBatch;
  hemi: THREE.HemisphereLight;
  sun: THREE.DirectionalLight;
  glow: THREE.DirectionalLight;
  backdrop: THREE.Mesh;
  top: THREE.Color;
  hor: THREE.Color;
  snow: THREE.Color;
  fog: THREE.Fog;
  trees: THREE.InstancedMesh;
  spots: Float32Array;
  ready: boolean;
}

export class CallVideo {
  private stage: Stage | null = null;
  private acc = Infinity;
  private worldHemi: THREE.HemisphereLight | null = null;
  private worldSun: THREE.DirectionalLight | null = null;
  private indoorPose: Pose = newPose();
  /** pictures drawn so far (for the tests) */
  frames = 0;

  constructor(private o: VideoDeps) {}

  /** Start a new call: the first picture comes on the next frame. Builds the small scene on the first call. */
  reset(): void {
    this.acc = Infinity;
    this.build();
  }

  /**
   * Once a frame while a call is on screen: draws a new picture of `r` into `out` when one is due. Must run before
   * the game draws its frame, which covers the corner of the canvas this borrows.
   */
  frame(dt: number, r: RemotePlayer, out: HTMLCanvasElement): void {
    const st = this.build();
    if (!st.ready) return;
    this.acc += dt;
    const period = 1 / (quality.tier === "low" ? VIDEO_HZ_LOW : VIDEO_HZ);
    if (this.acc < period) return;
    this.acc = this.acc > period * 3 ? 0 : this.acc - period;
    const s = r.cur;
    if (!s) return;
    if (!this.pose(st, r)) return;
    this.draw(st, out);
    this.frames++;
  }

  private pose(st: Stage, r: RemotePlayer): boolean {
    const s = r.cur;
    if (!s) return false;
    const indoors = s.mode === "inside" || !!s.interior;
    st.batch.begin();
    if (indoors) {
      idlePose(this.indoorPose, performance.now() / 1000, 5, r.id * 0.37);
      st.batch.add(0, 0, 0, 0, this.indoorPose, r.renderedLook, 0, _head);
    } else st.batch.add(0, 0, 0, r.held.yaw, r.drawnPose, r.renderedLook, 0, _head);
    st.batch.end();
    if (st.batch.drawn === 0) return false;
    const yaw = indoors ? 0 : r.held.aimYaw;
    selfieView(_head.x, _head.y, _head.z, yaw, _view);
    st.cam.position.set(_view.x, _view.y, _view.z);
    st.cam.lookAt(_view.tx, _view.ty, _view.tz);
    st.backdrop.position.copy(st.cam.position);
    // the light of the phone's own screen on the face: what makes a selfie in the polar night show anything
    st.glow.position.copy(st.cam.position);
    st.glow.target.position.copy(_head);
    st.glow.target.updateMatrixWorld();

    if (indoors) {
      st.top.copy(INDOOR_TOP);
      st.hor.copy(INDOOR_HOR);
      st.snow.copy(INDOOR_GROUND);
      st.hemi.color.copy(INDOOR_HEMI);
      st.hemi.groundColor.copy(INDOOR_GROUND);
      st.hemi.intensity = 1.2;
      st.sun.intensity = 0;
      st.glow.intensity = 0.35;
      st.trees.count = 0;
    } else {
      const fog = this.o.scene.fog as THREE.Fog | null;
      if (fog) st.hor.copy(fog.color);
      st.top.copy(st.hor).multiplyScalar(0.45);
      const wh = this.worldHemi,
        ws = this.worldSun;
      if (wh) {
        st.hemi.color.copy(wh.color);
        st.hemi.groundColor.copy(wh.groundColor);
        st.hemi.intensity = wh.intensity;
      }
      if (ws) {
        st.sun.color.copy(ws.color);
        st.sun.intensity = ws.intensity;
        st.sun.position.copy(ws.position).sub(ws.target.position).normalize().multiplyScalar(20);
      } else st.sun.intensity = 0;
      // brighter than the world's dark sky, the way a phone camera lifts a night picture
      st.snow
        .copy(SNOW)
        .multiplyScalar(0.25 + 0.6 * Math.min(1, wh ? wh.intensity : 1))
        .lerp(st.hor, 0.35);
      st.glow.intensity = 0.55;
      this.placeTrees(st, r);
    }
    st.fog.color.copy(st.hor);
    return true;
  }

  private placeTrees(st: Stage, r: RemotePlayer): void {
    const x = r.held.x,
      z = r.held.z,
      base = r.held.y;
    const n = scatterTrees(x, z, this.o.forestDensityAt ?? noDensity, st.spots);
    let k = 0;
    for (let i = 0; i < n; i++) {
      const dx = st.spots[i * 3],
        dz = st.spots[i * 3 + 1],
        size = st.spots[i * 3 + 2];
      const dy = this.o.heightAt(x + dx, z + dz) - base;
      if (dy < -TREE_DROP_M) continue;
      const h = 5 + 6 * size;
      _p.set(dx, dy - 0.3, dz);
      _s.set(h * 0.22, h, h * 0.22);
      _q.setFromAxisAngle(_up, size * 6.28);
      st.trees.setMatrixAt(k++, _m.compose(_p, _q, _s));
    }
    st.trees.count = k;
    st.trees.instanceMatrix.needsUpdate = k > 0;
  }

  private draw(st: Stage, out: HTMLCanvasElement): void {
    const R = this.o.renderer;
    const target = R.getRenderTarget();
    const autoClear = R.autoClear;
    const scissor = R.getScissorTest();
    R.getViewport(_vp);
    R.getScissor(_sc);
    const pr = R.getPixelRatio();
    R.setRenderTarget(null);
    R.setViewport(0, 0, VIDEO_W / pr, VIDEO_H / pr);
    R.setScissor(0, 0, VIDEO_W / pr, VIDEO_H / pr);
    R.setScissorTest(true);
    R.autoClear = true;
    R.render(st.scene, st.cam);
    R.autoClear = autoClear;
    R.setScissorTest(scissor);
    R.setScissor(_sc);
    R.setViewport(_vp);
    R.setRenderTarget(target);
    const g = out.getContext("2d");
    if (!g) return;
    const c = R.domElement;
    // the drawing buffer is still there: the game draws its own frame over this corner later in the same task
    g.drawImage(c, 0, c.height - VIDEO_H, VIDEO_W, VIDEO_H, 0, 0, out.width, out.height);
  }

  private build(): Stage {
    if (this.stage) return this.stage;
    this.o.scene.traverse((ob) => {
      if (!this.worldHemi && ob instanceof THREE.HemisphereLight) this.worldHemi = ob;
      if (!this.worldSun && ob instanceof THREE.DirectionalLight) this.worldSun = ob;
    });
    const scene = new THREE.Scene();
    scene.name = "call-video";
    const cam = new THREE.PerspectiveCamera(VIDEO_FOV, VIDEO_W / VIDEO_H, 0.05, 120);
    const batch = new CharacterBatch(1, "call-video");
    const hemi = new THREE.HemisphereLight();
    const sun = new THREE.DirectionalLight();
    const glow = new THREE.DirectionalLight("#e4ecff", 0.55);
    scene.add(batch.group, hemi, sun, sun.target, glow, glow.target);
    const top = new THREE.Color(),
      hor = new THREE.Color(),
      snow = new THREE.Color();
    const backdrop = new THREE.Mesh(
      new THREE.SphereGeometry(100, 24, 12),
      new THREE.ShaderMaterial({
        uniforms: { uTop: { value: top }, uHor: { value: hor }, uSnow: { value: snow } },
        vertexShader: `varying vec3 vDir;
void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: `uniform vec3 uTop, uHor, uSnow;
varying vec3 vDir;
void main() {
  float e = normalize(vDir).y;
  vec3 c = e > 0.0 ? mix(uHor, uTop, pow(clamp(e, 0.0, 1.0), 0.6)) : mix(uHor, uSnow, smoothstep(0.0, -0.12, e));
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`,
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
      }),
    );
    backdrop.renderOrder = -1;
    backdrop.frustumCulled = false;
    const tree = new THREE.ConeGeometry(1, 1, 7, 1).translate(0, 0.5, 0);
    const trees = new THREE.InstancedMesh(tree, new THREE.MeshStandardMaterial({ color: "#26392f", roughness: 1, flatShading: true }), TREE_MAX);
    trees.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    trees.frustumCulled = false;
    trees.count = 0;
    const fog = new THREE.Fog(0, 14, 90);
    scene.fog = fog;
    scene.add(backdrop, trees);
    const st: Stage = {
      scene,
      cam,
      batch,
      hemi,
      sun,
      glow,
      backdrop,
      top,
      hor,
      snow,
      fog,
      trees,
      spots: new Float32Array(TREE_MAX * 3),
      ready: false,
    };
    this.stage = st;
    // compile the few new programs off the frame where the renderer can, so the first picture does not stall it
    const R = this.o.renderer;
    if (typeof R.compileAsync === "function")
      R.compileAsync(scene, cam).then(
        () => void (st.ready = true),
        () => void (st.ready = true),
      );
    else st.ready = true;
    return st;
  }
}
