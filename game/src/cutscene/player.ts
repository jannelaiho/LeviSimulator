import { smooth01 } from "../math.ts";
import * as THREE from "three";
import type { CameraRig } from "../player/cameraRig";
import type { QuestSystem } from "../quests";
import { GIVERS } from "../quests/defs";
import type { World } from "../types";
import { FilmFrame } from "./film";
import { filmRunning, HoldSkip, RELEASE } from "./holdSkip";
import { type Anchor, type CamKey, duration, type Frame, type Off, place, type Scene, shotAt } from "./script";

const GRACE = 0.4;
const SWALLOW_MS = 450;
const HELD_SWALLOW_MS = 4000;
const FALLBACK: CamKey = { at: "player", eye: [0.85, 1.9, 1.7], look: [0, 1.55, -2.2], fov: 45 };
const SIGHT_STEPS = 5;
const SIGHT_SPAN = 0.8;
const SIGHT_R = 0.25;
const STEP_M = 0.5;
const BODY_R = 0.12;
const LEGS_UP = 0.7;
const HEAD_UP = 1.5;
const BRANCHES_M = 1.5;
const IN_VIEW = 0.8;
const BLOCKED = 10;
const HIDDEN = 2;
const GIVER_HIDDEN = 5;
const PLAIN = 3;
const BEHIND = 4;
const CLOSE = 1.5;
const PULLS = [1, 0.7, 0.45] as const;
const NEAREST_M = 1.4;
const FACE_M = 0.6;
const NOBODY: readonly Bystander[] = [];
const SIDES = [1, -1] as const;
const TURNS = [0, 0.6, -0.6] as const;
const STRAIGHT = [0] as const;

const TAKEN = ["keydown", "pointerdown", "mousedown", "click", "touchstart"] as const;

export type EndHow = "end" | "skip" | "abort";

interface Bystander {
  x: number;
  z: number;
  r: number;
}

export interface PlayerDeps {
  app: HTMLElement;
  camera: THREE.PerspectiveCamera;
  world: Pick<World, "heightAt" | "collide"> & { placement?: { obstacleNear(x: number, z: number, r: number): boolean } };
  quests: Pick<QuestSystem, "giverActs" | "cast" | "quiet">;
  people?: () => readonly Bystander[];
  rig: Pick<CameraRig, "yaw" | "pitch" | "dist">;
}

const _eye = new THREE.Vector3();
const _look = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _p = new THREE.Vector3();
const _to = new THREE.Vector3();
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
  private side = 1;
  private turn = 0;
  private pull = 1;
  private from = FALLBACK;
  private to = FALLBACK;
  private crowd: readonly Bystander[] = NOBODY;
  private fov = 0;
  private rigYaw = 0;
  private rigPitch = 0;
  private rigDist = 0;
  private done: ((how: EndHow) => void) | null = null;
  private swallowUntil = 0;
  private readonly film: FilmFrame;
  private readonly forget: () => void;
  private lingering = false;
  private readonly swallow = (e: Event): void => this.input(e);
  private readonly release = (): void => {
    this.hold.up();
    if (!this.scene && this.swallowUntil > performance.now() + SWALLOW_MS) this.swallowUntil = performance.now() + SWALLOW_MS;
  };
  private readonly hold: HoldSkip;

  constructor(private d: PlayerDeps) {
    this.film = new FilmFrame(d.app);
    this.forget = filmRunning(() => !!this.scene);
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
      this.d.quests.cast.push({ key: c.key, x: _a.x, z: _a.z, outfit: c.outfit, role: c.role, as: c.as, act: "idle", yaw: Math.atan2(_a.x - fx, _a.z - fz) });
    }
    this.film.open();
  }

  stop(how: EndHow): void {
    const sc = this.scene;
    if (!sc) return;
    this.scene = null;
    this.hold.up();
    // only a skip has the rest of its click or tap still to come; after an end or an abort the next tap is the player's
    if (how === "skip") this.swallowUntil = performance.now() + SWALLOW_MS;
    this.film.close();
    this.d.quests.giverActs.delete(sc.giver);
    this.d.quests.quiet = false;
    for (const c of this.d.quests.cast) c.act = "idle";
    this.lingering = this.d.quests.cast.length > 0;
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
    this.film.frame(dt, this.hold.holding);
    shotAt(sc, this.t, _at);
    const sh = sc.shots[_at.i];
    if (_at.i !== this.shot) {
      this.shot = _at.i;
      if (sh.say) this.film.say(sh.say.text, sh.say.who === "giver" ? GIVERS[sc.giver].name : sh.say.who, sh.s);
      else this.film.hush();
      this.angle(sh.from, sh.to ?? sh.from);
      if (sh.act) this.d.quests.giverActs.set(sc.giver, sh.act);
      if (sh.castAct) for (const c of this.d.quests.cast) c.act = sh.castAct;
    }
    this.pose(this.from, this.to, smooth01(_at.u));
  }

  private pose(a: CamKey, b: CamKey, k: number): void {
    const w = this.d.world;
    this.aim(a, this.side, this.turn, this.pull, _a, _look);
    this.aim(b, this.side, this.turn, this.pull, _b, _to);
    _eye.lerpVectors(_a, _b, k);
    _look.lerp(_to, k);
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

  private angle(a: CamKey, b: CamKey): void {
    this.crowd = this.d.people?.() ?? NOBODY;
    this.from = a;
    this.to = b;
    this.side = 1;
    let best = Infinity;
    // nearest to the scene as written first, so an open place needs only the first try
    for (const pull of PULLS) for (const turn of a.at === "giver" ? TURNS : STRAIGHT) for (const side of SIDES) best = this.weigh(a, b, side, turn, pull, best);
    for (const side of SIDES) best = this.weigh(FALLBACK, FALLBACK, side, 0, 1, best);
  }

  private weigh(a: CamKey, b: CamKey, side: number, turn: number, pull: number, best: number): number {
    const extra = a === FALLBACK ? PLAIN : 1 - pull + Math.abs(turn);
    if (extra >= best) return best;
    const cost = extra + this.cost(a, side, turn, pull) + (a === b ? 0 : this.cost(b, side, turn, pull));
    if (cost >= best) return best;
    this.from = a;
    this.to = b;
    this.side = side;
    this.turn = turn;
    this.pull = pull;
    return cost;
  }

  private cost(k: CamKey, side: number, turn: number, pull: number): number {
    const fr = this.fr!;
    const w = this.d.world;
    this.aim(k, side, turn, pull, _eye, _look);
    let cost = this.open(_eye, _look, SIGHT_SPAN, SIGHT_R, 0.75) ? 0 : BLOCKED;
    // a turned camera must still see the giver's face
    if (turn && (_eye.x - fr.gx) * fr.fx + (_eye.z - fr.gz) * fr.fz < 0) cost += BEHIND;
    // branches reach far out from a trunk
    if (w.placement?.obstacleNear(_eye.x, _eye.z, BRANCHES_M)) cost += CLOSE;
    for (const p of this.crowd) if (Math.hypot(p.x - _eye.x, p.z - _eye.z) < p.r + FACE_M) cost += HIDDEN;
    for (let i = 0; i < 2; i++) {
      const x = i ? fr.px : fr.gx;
      const z = i ? fr.pz : fr.gz;
      const dx = x - _eye.x;
      const dz = z - _eye.z;
      const d = Math.hypot(dx, dz);
      const lx = _look.x - _eye.x;
      const lz = _look.z - _eye.z;
      if (d < 1.2 || (dx * lx + dz * lz) / (d * Math.hypot(lx, lz) || 1) < IN_VIEW) continue;
      const y = w.heightAt(x, z);
      const span = 1 - 0.7 / d;
      const hidden = i ? HIDDEN : GIVER_HIDDEN;
      if (!this.open(_eye, _to.set(x, y + HEAD_UP, z), span, BODY_R, 0.1)) cost += hidden;
      if (!this.open(_eye, _to.set(x, y + LEGS_UP, z), span, BODY_R, 0.1)) cost += HIDDEN / 2;
      for (const p of this.crowd) {
        const px = p.x - _eye.x;
        const pz = p.z - _eye.z;
        const along = (px * dx + pz * dz) / d;
        if (along > 0 && along < d - 0.6 && Math.abs(px * dz - pz * dx) / d < p.r + BODY_R) cost += hidden;
      }
    }
    return cost;
  }

  private open(from: THREE.Vector3, to: THREE.Vector3, span: number, r: number, below: number): boolean {
    const n = Math.max(SIGHT_STEPS, Math.ceil((from.distanceTo(to) * span) / STEP_M));
    for (let i = 0; i <= n; i++) {
      _p.lerpVectors(from, to, (i / n) * span);
      if (this.d.world.collide(_p, r, _p.y - below)) return false;
    }
    return true;
  }

  private aim(k: CamKey, side: number, turn: number, pull: number, eye: THREE.Vector3, look: THREE.Vector3): void {
    this.point(k.at, k.eye, side, eye);
    this.point(k.at, k.look, side, look);
    if (turn) {
      const c = Math.cos(turn);
      const s = Math.sin(turn);
      const x = eye.x - look.x;
      const z = eye.z - look.z;
      eye.x = look.x + x * c - z * s;
      eye.z = look.z + x * s + z * c;
    }
    if (pull < 1) eye.lerp(look, Math.max(0, Math.min(1 - pull, 1 - NEAREST_M / eye.distanceTo(look))));
  }

  private point(at: Anchor, off: Off, side: number, out: THREE.Vector3): void {
    const fr = this.fr!;
    place(fr, at, off[0] * side, off[2], _xz);
    const gy = this.d.world.heightAt(at === "giver" ? fr.gx : fr.px, at === "giver" ? fr.gz : fr.pz);
    out.set(_xz.x, gy + off[1], _xz.z);
  }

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
    this.hold.down();
  }

  dispose(): void {
    this.stop("abort");
    this.clearCast();
    this.film.dispose();
    this.forget();
    for (const type of TAKEN) window.removeEventListener(type, this.swallow, true);
    for (const type of RELEASE) window.removeEventListener(type, this.release, true);
    this.hold.dispose();
  }
}
