/**
 * Plays one cutscene for the local player: takes the camera after the camera rig has posed it, shows two letterbox
 * bars and the lines on the subtitle strip, has the giver and the cast play existing actions, and turns any key,
 * click or tap into a skip. When it ends the rig gets its own yaw, pitch and distance back, so the next frame's
 * camera is the one the player left. Nothing goes on the wire: other players see the player standing idle.
 * Rules for when a scene may start or must stop live in cutscene.feature.ts.
 */
import * as THREE from "three";
import type { CameraRig } from "../player/cameraRig";
import type { QuestSystem } from "../quests";
import { GIVERS } from "../quests/defs";
import type { World } from "../types";
import { subtitles, type Sub } from "../ui/subtitles";
import { HoldSkip, RELEASE } from "./holdSkip";
import { type Anchor, type CamKey, duration, ease, type Frame, type Off, place, type Scene, shotAt } from "./script";

/** seconds at the start in which input is swallowed but does not skip, so the E that started it cannot end it */
const GRACE = 0.4;
/** ms after the end in which the rest of a skipping click or tap is still swallowed */
const SWALLOW_MS = 450;
/** ms a held skip swallows clicks at most while waiting for the key or finger to come up */
const HELD_SWALLOW_MS = 4000;
/** seconds the skip hint shows before it fades */
const HINT_S = 3;
/** the shot used when a scripted one and its mirror image both look through a wall: over the player's shoulder */
const FALLBACK: CamKey = { at: "player", eye: [0.85, 1.9, 1.7], look: [0, 1.55, -2.2], fov: 45 };
/** points tested along a sight line, and the part of it tested (the far end is a person, often beside a wall) */
const SIGHT_STEPS = 5;
const SIGHT_SPAN = 0.8;
/** the smallest post that blocks the camera, as the camera rig uses */
const MIN_POST = 0.15;

/** the input events a scene takes for itself; touchstart must not be passive so the tap stops there */
const TAKEN = ["keydown", "pointerdown", "mousedown", "click", "touchstart"] as const;

export type EndHow = "end" | "skip" | "abort";

const CSS = `
.cs{position:absolute;inset:0;pointer-events:none;z-index:4}
.cs i{position:absolute;left:0;right:0;height:10vh;background:#000;transition:transform .45s ease}
.cs .cs-t{top:0;transform:translateY(-100%)}
.cs .cs-b{bottom:0;transform:translateY(100%)}
.cs.on .cs-t,.cs.on .cs-b{transform:none}
.cs small{position:absolute;right:16px;top:calc(10vh - 24px);font:500 12px/1 var(--f-body,system-ui);color:#fff;opacity:0;transition:opacity .6s;letter-spacing:.02em}
.cs.on.hint small{opacity:.5}
html.cutscene .ui,html.cutscene .tc{visibility:hidden}
`;

export interface PlayerDeps {
  app: HTMLElement;
  camera: THREE.PerspectiveCamera;
  world: Pick<World, "heightAt" | "collide">;
  quests: Pick<QuestSystem, "giverActs" | "cast" | "quiet">;
  rig: Pick<CameraRig, "yaw" | "pitch" | "dist">;
}

const _eye = new THREE.Vector3();
const _look = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _p = new THREE.Vector3();
const _xz = { x: 0, z: 0 };
const _at = { i: 0, u: 0 };
const _frustum = new THREE.Frustum();
const _m = new THREE.Matrix4();
const _sphere = new THREE.Sphere(new THREE.Vector3(), 1.2);

export class CutscenePlayer {
  private scene: Scene | null = null;
  private fr: Frame | null = null;
  private t = 0;
  private len = 0;
  private shot = -1;
  /** 1 plays the shot as written, -1 mirrored left to right, 0 swaps it for FALLBACK */
  private side = 1;
  private sub: Sub | null = null;
  private fov = 0;
  private rigYaw = 0;
  private rigPitch = 0;
  private rigDist = 0;
  private done: ((how: EndHow) => void) | null = null;
  private swallowUntil = 0;
  private el: HTMLDivElement | null = null;
  /** cast left standing after a scene, taken away once out of sight */
  private lingering = false;
  private readonly swallow = (e: Event): void => this.input(e);
  private readonly release = (): void => {
    this.hold.up();
    if (!this.scene && this.swallowUntil > performance.now() + SWALLOW_MS) this.swallowUntil = performance.now() + SWALLOW_MS;
  };
  private readonly hold: HoldSkip;

  constructor(private d: PlayerDeps) {
    // the skip was held to its end: the click or tap that comes when the finger lifts is still swallowed
    this.hold = new HoldSkip(d.app, () => {
      this.stop("skip");
      this.swallowUntil = performance.now() + HELD_SWALLOW_MS;
    });
    for (const type of TAKEN) window.addEventListener(type, this.swallow, { capture: true, passive: false });
    for (const type of RELEASE) window.addEventListener(type, this.release, true);
  }

  get playing(): Scene | null {
    return this.scene;
  }

  get time(): number {
    return this.t;
  }

  play(sc: Scene, fr: Frame, done: (how: EndHow) => void): void {
    if (this.scene) this.stop("abort");
    this.clearCast();
    this.scene = sc;
    this.fr = fr;
    this.t = 0;
    this.len = duration(sc);
    this.shot = -1;
    this.done = done;
    this.fov = this.d.camera.fov;
    this.rigYaw = this.d.rig.yaw;
    this.rigPitch = this.d.rig.pitch;
    this.rigDist = this.d.rig.dist;
    this.d.quests.quiet = true;
    for (const c of sc.cast ?? []) {
      place(fr, c.at, c.off[0], c.off[1], _xz);
      _a.set(_xz.x, 0, _xz.z);
      this.d.world.collide(_a, 0.4);
      const fx = c.face === "giver" ? fr.gx : fr.px;
      const fz = c.face === "giver" ? fr.gz : fr.pz;
      this.d.quests.cast.push({ key: c.key, x: _a.x, z: _a.z, outfit: c.outfit, role: c.role, act: "idle", yaw: Math.atan2(_a.x - fx, _a.z - fz) });
    }
    const el = this.letterbox();
    el.querySelector("small")!.textContent = document.documentElement.classList.contains("touch") ? "Hold to skip" : "Hold any key to skip";
    el.classList.add("on", "hint");
    document.documentElement.classList.add("cutscene");
  }

  /** Ends the scene now; `how` says whether it ran out, was skipped or was cut short by the world. */
  stop(how: EndHow): void {
    const sc = this.scene;
    if (!sc) return;
    this.scene = null;
    this.hold.up();
    // only a skip has the rest of its click or tap still to come; after an end or an abort the next tap is the player's
    if (how === "skip") this.swallowUntil = performance.now() + SWALLOW_MS;
    if (this.sub) subtitles.drop(this.sub);
    this.sub = null;
    this.d.quests.giverActs.delete(sc.giver);
    this.d.quests.quiet = false;
    for (const c of this.d.quests.cast) c.act = "idle";
    this.lingering = this.d.quests.cast.length > 0;
    this.el?.classList.remove("on", "hint");
    document.documentElement.classList.remove("cutscene");
    const cam = this.d.camera;
    if (cam.fov !== this.fov) {
      cam.fov = this.fov;
      cam.updateProjectionMatrix();
    }
    this.d.rig.yaw = this.rigYaw;
    this.d.rig.pitch = this.rigPitch;
    this.d.rig.dist = this.rigDist;
    const done = this.done;
    this.done = null;
    done?.(how);
  }

  /** Per frame, after the camera rig: poses the camera for the scene, or sends the cast away once nobody sees it. */
  frame(dt: number): void {
    const sc = this.scene;
    if (!sc) {
      if (this.lingering) this.sweep();
      return;
    }
    this.t += dt;
    this.hold.frame(dt);
    if (!this.scene) return;
    if (this.t >= this.len) return this.stop("end");
    if (this.t > HINT_S) this.el?.classList.remove("hint");
    shotAt(sc, this.t, _at);
    const sh = sc.shots[_at.i];
    if (_at.i !== this.shot) {
      this.shot = _at.i;
      if (this.sub) subtitles.drop(this.sub);
      this.sub = sh.say ? subtitles.offer(sh.say.text, sh.say.who === "giver" ? GIVERS[sc.giver].name : sh.say.who, 2, sh.s) : null;
      const to = sh.to ?? sh.from;
      this.side = this.clear(sh.from, 1) && this.clear(to, 1) ? 1 : this.clear(sh.from, -1) && this.clear(to, -1) ? -1 : 0;
      if (sh.act) this.d.quests.giverActs.set(sc.giver, sh.act);
      if (sh.castAct) for (const c of this.d.quests.cast) c.act = sh.castAct;
    }
    if (this.side) this.pose(sh.from, sh.to ?? sh.from, this.side, ease(_at.u));
    else this.pose(FALLBACK, FALLBACK, 1, 0);
  }

  private pose(a: CamKey, b: CamKey, side: number, k: number): void {
    const w = this.d.world;
    this.point(a.at, a.eye, side, _a);
    this.point(b.at, b.eye, side, _b);
    _eye.lerpVectors(_a, _b, k);
    this.point(a.at, a.look, side, _a);
    this.point(b.at, b.look, side, _b);
    _look.lerpVectors(_a, _b, k);
    _eye.y = Math.max(_eye.y, w.heightAt(_eye.x, _eye.z) + 0.4);
    const cam = this.d.camera;
    cam.position.copy(_eye);
    cam.up.set(0, 1, 0);
    cam.lookAt(_look);
    const fov = (a.fov ?? this.fov) + ((b.fov ?? this.fov) - (a.fov ?? this.fov)) * k;
    if (Math.abs(cam.fov - fov) > 0.01) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
  }

  /** Whether a camera key sees what it looks at: samples its sight line against walls and posts. */
  private clear(k: CamKey, side: number): boolean {
    this.point(k.at, k.eye, side, _a);
    this.point(k.at, k.look, side, _b);
    for (let i = 0; i <= SIGHT_STEPS; i++) {
      _p.lerpVectors(_a, _b, (i / SIGHT_STEPS) * SIGHT_SPAN);
      if (this.d.world.collide(_p, 0.25, _p.y - 0.75, MIN_POST)) return false;
    }
    return true;
  }

  private point(at: Anchor, off: Off, side: number, out: THREE.Vector3): void {
    const fr = this.fr!;
    place(fr, at, off[0] * side, off[2], _xz);
    const gy = this.d.world.heightAt(at === "giver" ? fr.gx : fr.px, at === "giver" ? fr.gz : fr.pz);
    out.set(_xz.x, gy + off[1], _xz.z);
  }

  /** Takes away the cast members the camera cannot see; characters never vanish in view. */
  private sweep(): void {
    const cam = this.d.camera;
    _m.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    _frustum.setFromProjectionMatrix(_m);
    const cast = this.d.quests.cast;
    for (let i = cast.length - 1; i >= 0; i--) {
      const c = cast[i];
      _sphere.center.set(c.x, this.d.world.heightAt(c.x, c.z) + 1, c.z);
      if (cam.position.distanceToSquared(_sphere.center) > 120 * 120 || !_frustum.intersectsSphere(_sphere)) cast.splice(i, 1);
    }
    this.lingering = cast.length > 0;
  }

  private clearCast(): void {
    this.d.quests.cast.length = 0;
    this.lingering = false;
  }

  private input(e: Event): void {
    // after the end only the rest of a skipping click or tap is swallowed; keys go straight to the wheel that opens
    if (!this.scene && (e.type === "keydown" || performance.now() > this.swallowUntil)) return;
    if (e.type === "keydown" && (e as KeyboardEvent).key === "F12") return;
    e.preventDefault();
    e.stopPropagation();
    if (!this.scene || this.t < GRACE || (e.type === "keydown" && (e as KeyboardEvent).repeat)) return;
    // one gesture fires several of these; the first starts the hold and the rest are swallowed
    this.hold.down();
  }

  private letterbox(): HTMLDivElement {
    if (this.el) return this.el;
    if (!document.getElementById("cs-css")) {
      const st = document.createElement("style");
      st.id = "cs-css";
      st.textContent = CSS;
      document.head.append(st);
    }
    const el = document.createElement("div");
    el.className = "cs";
    el.innerHTML = '<i class="cs-t"></i><i class="cs-b"></i><small></small>';
    this.d.app.append(el);
    this.el = el;
    return el;
  }

  dispose(): void {
    this.stop("abort");
    this.clearCast();
    this.el?.remove();
    for (const type of TAKEN) window.removeEventListener(type, this.swallow, true);
    for (const type of RELEASE) window.removeEventListener(type, this.release, true);
    this.hold.dispose();
  }
}
