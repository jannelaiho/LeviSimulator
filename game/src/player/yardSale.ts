/**
 * Yard sale: when the player crashes on snow gear, the skis and poles or snowboard release and scatter along
 * the crash line while the body tumbles; they stay where they landed and are gone (picked up, as far as
 * the game is concerned) once the player is back up. Render-only (reads SimState.player.mode / crashT);
 * also plays the crash sounds and kicks up a little powder.
 */
import * as THREE from "three";
import type { World } from "../types";
import type { SimState } from "../sim";
import type { Avatar } from "./avatar";
import { audio } from "../audio";

interface Piece {
  mesh: THREE.Mesh;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  spin: THREE.Vector3;
  rest: boolean;
  /** lying yaw when at rest */
  yaw: number;
  /** on the snow, sliding (else airborne) */
  slide: boolean;
  pole: boolean;
  /** seconds since the crash */
  t: number;
}

const E = new THREE.Euler();
const Q = new THREE.Quaternion();
const Q2 = new THREE.Quaternion();
const N = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

export class YardSale {
  private group = new THREE.Group();
  private pieces: Piece[] = [];
  private prevMode = "";
  private prevVx = 0;
  private prevVz = 0;
  private prevSpeed = 0;
  private skiGeo = new THREE.BoxGeometry(0.09, 0.03, 1.65).translate(0, 0.015, 0);
  private boardGeo = new THREE.BoxGeometry(0.3, 0.03, 1.4).translate(0, 0.015, 0);
  private poleGeo = new THREE.CylinderGeometry(0.012, 0.012, 1.2, 5).rotateX(Math.PI / 2);
  private mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  private poleMat = new THREE.MeshLambertMaterial({ color: 0x2a2d33 });
  private collecting = 0;
  /** seconds during which the crash puff is skipped (the impact that caused the crash made its own) */
  mute = 0;
  /** impact hook (NpcSystem.pow: a powder puff; the text is ignored) */
  pow: ((text: string, x: number, y: number, z: number, big: boolean) => void) | null = null;

  constructor(
    scene: THREE.Scene,
    private world: World,
    private avatar: Avatar,
  ) {
    this.group.name = "yard-sale";
    scene.add(this.group);
  }

  /** Call once per render frame after the sim steps. */
  update(s: SimState, dt: number, paused: boolean): void {
    const p = s.player;
    if (paused) return;
    this.mute -= dt;
    if (p.mode === "crashed" && this.prevMode !== "crashed") this.explode(s);
    if (p.mode !== "crashed") {
      this.prevVx = p.vx;
      this.prevVz = p.vz;
      this.prevSpeed = Math.hypot(p.vx, p.vz);
    }
    this.prevMode = p.mode;
    // back on your feet: the gear (collected off-screen, so to speak) fades out where it lies
    if (this.pieces.length && p.mode !== "crashed") this.collecting += dt;
    else this.collecting = 0;
    if (this.collecting > 0) {
      const k = Math.min(1, this.collecting / 0.6);
      for (const pc of this.pieces) {
        const m = pc.mesh.material as THREE.MeshLambertMaterial;
        m.transparent = true;
        m.opacity = 1 - k;
      }
      if (k >= 1) this.clear();
      return;
    }
    const h = Math.min(dt, 0.05);
    for (const pc of this.pieces) {
      if (pc.rest) continue;
      pc.t += h;
      // a runaway ski on a steep face is out of sight by now: it fetches up against something
      if (pc.t > 12) pc.rest = true;
      if (pc.slide) this.slide(pc, h);
      else this.fly(pc, h);
      pc.mesh.position.set(pc.x, pc.y, pc.z);
    }
  }

  /** Airborne: gravity + light drag, tumbling; on touchdown bounce (hard landing) or start sliding. */
  private fly(pc: Piece, h: number): void {
    pc.vy -= 9.81 * h;
    const k = Math.exp(-0.15 * h);
    pc.vx *= k;
    pc.vz *= k;
    pc.x += pc.vx * h;
    pc.y += pc.vy * h;
    pc.z += pc.vz * h;
    Q.setFromEuler(E.set(pc.spin.x * h, pc.spin.y * h, pc.spin.z * h));
    pc.mesh.quaternion.premultiply(Q);
    const g = this.world.heightAt(pc.x, pc.z);
    if (pc.y > g + 0.02 || pc.vy >= 0) return;
    pc.y = g + 0.02;
    this.world.normalAt(pc.x, pc.z, N);
    const vn = pc.vx * N.x + pc.vy * N.y + pc.vz * N.z;
    if (vn < -3) {
      // a pole landing tip-first spears into the snow and stays there
      if (pc.pole && vn < -5 && Math.random() < 0.35) {
        pc.rest = true;
        pc.mesh.quaternion.setFromEuler(E.set(-1.1, pc.yaw, 0.15, "YXZ"));
        pc.y = g + 0.4;
        return;
      }
      // reflect the normal part with little restitution (snow), keep most of the slide
      pc.vx -= 1.25 * vn * N.x;
      pc.vy -= 1.25 * vn * N.y;
      pc.vz -= 1.25 * vn * N.z;
      pc.vx *= 0.75;
      pc.vz *= 0.75;
      pc.spin.multiplyScalar(0.45);
      audio.play("clack", pc, { gain: 0.35, pitch: 0.9 + Math.random() * 0.4 });
      return;
    }
    // touch down: lie flat on the slope, keep the along-surface velocity
    pc.vx -= vn * N.x;
    pc.vz -= vn * N.z;
    pc.vy = 0;
    pc.slide = true;
    pc.yaw = Math.hypot(pc.vx, pc.vz) > 0.5 ? Math.atan2(pc.vx, pc.vz) + (Math.random() - 0.5) * 0.8 : pc.yaw;
    this.lie(pc);
  }

  /**
   * On the snow: gravity along the slope minus Coulomb friction. A released ski's brake digs in (high
   * friction), so skis stop within a few metres on a normal piste but keep running on a steep one, like
   * real runaway skis; poles drag their baskets.
   */
  private slide(pc: Piece, h: number): void {
    this.world.normalAt(pc.x, pc.z, N);
    const mu = pc.pole ? 0.3 : 0.45;
    // gravity tangent to the surface: g * (n_x n_y, -, n_z n_y) horizontal part
    pc.vx += 9.81 * N.x * N.y * h;
    pc.vz += 9.81 * N.z * N.y * h;
    const sp = Math.hypot(pc.vx, pc.vz);
    const ns = Math.max(0, sp - mu * 9.81 * N.y * h);
    if (sp > 1e-5) {
      pc.vx *= ns / sp;
      pc.vz *= ns / sp;
    }
    pc.x += pc.vx * h;
    pc.z += pc.vz * h;
    const slope = Math.hypot(N.x, N.z) / Math.max(0.2, N.y);
    if (ns < 0.08 && slope < mu) pc.rest = true;
    // slowly turn to point the way it slides
    if (ns > 0.6) {
      const want = Math.atan2(pc.vx, pc.vz);
      let d = want - pc.yaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      pc.yaw += d * Math.min(1, h * 1.5);
    }
    this.lie(pc);
  }

  /** Lie flat on the terrain (aligned to the surface normal N) at yaw. */
  private lie(pc: Piece): void {
    pc.y = this.world.heightAt(pc.x, pc.z) + 0.01;
    Q.setFromUnitVectors(UP, N);
    Q2.setFromAxisAngle(UP, pc.yaw);
    pc.mesh.quaternion.copy(Q).multiply(Q2);
  }

  private explode(s: SimState): void {
    this.clear();
    const p = s.player;
    const sp = Math.max(this.prevSpeed, Math.hypot(p.vx, p.vz));
    const big = sp > 9;
    this.avatar.rollFor = sp > 14 ? 1.6 : sp > 8 ? 1.0 : 0.45;
    audio.play("tumble", p, { gain: big ? 1 : 0.7 });
    audio.play("clatter", p, { gain: 0.7, delay: 0.12 });
    if (sp > 6) audio.play("groan", p, { gain: 0.7, delay: 0.7 });
    if (this.mute <= 0 && sp > 3) this.pow?.("", p.x, p.y, p.z, true);
    if (!s.stats.hasSkis) return; // nothing to scatter (crashed while walking)
    this.avatar.gearOff = true;
    const dir = sp > 0.5 ? Math.atan2(this.prevVx, this.prevVz) : p.yaw;
    const fx = sp > 0.5 ? this.prevVx / sp : -Math.sin(p.yaw),
      fz = sp > 0.5 ? this.prevVz / sp : -Math.cos(p.yaw);
    const color = this.avatar.gearColor;
    const make = (pole: boolean, board: boolean): void => {
      const mat = pole ? this.poleMat.clone() : this.mat.clone();
      if (!pole) (mat as THREE.MeshLambertMaterial).color.copy(color);
      const mesh = new THREE.Mesh(pole ? this.poleGeo : board ? this.boardGeo : this.skiGeo, mat);
      // scatter: some keep going down the line, some fly off sideways
      const along = (0.35 + Math.random() * 0.6) * Math.min(sp, 22);
      const side = (Math.random() - 0.5) * (2 + sp * 0.25);
      const pc: Piece = {
        mesh,
        x: p.x,
        y: p.y + 0.5,
        z: p.z,
        vx: fx * along - fz * side,
        vz: fz * along + fx * side,
        vy: 0.8 + Math.random() * (0.8 + sp * 0.08),
        spin: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(6 + sp * 0.4),
        rest: false,
        yaw: dir + (Math.random() - 0.5) * 3,
        slide: false,
        pole,
        t: 0,
      };
      mesh.position.set(pc.x, pc.y, pc.z);
      this.group.add(mesh);
      this.pieces.push(pc);
    };
    if (s.drive?.skis?.kind === "board") make(false, true);
    else {
      make(false, false);
      make(false, false);
      make(true, false);
      make(true, false);
    }
  }

  private clear(): void {
    for (const pc of this.pieces) {
      this.group.remove(pc.mesh);
      (pc.mesh.material as THREE.Material).dispose();
    }
    this.pieces.length = 0;
    this.collecting = 0;
    this.avatar.gearOff = false;
  }

  /** Scattered pieces right now (tests). */
  get scattered(): number {
    return this.pieces.length;
  }
}
