/**
 * Yard sale: when the player crashes on skis, the skis and poles fly off and scatter on the snow along
 * the crash line while the body tumbles; when the player gets up the gear pops back. Render-only
 * (reads SimState.player.mode / crashT); also plays the crash sounds and the comic "YARD SALE!" text.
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
}

const POW = ["YARD SALE!", "KA-TUMBLE!", "WIPEOUT!", "TÖMPS!", "SPLAT!", "OOF!"];
const E = new THREE.Euler();
const Q = new THREE.Quaternion();

export class YardSale {
  private group = new THREE.Group();
  private pieces: Piece[] = [];
  private prevMode = "";
  private prevVx = 0;
  private prevVz = 0;
  private prevSpeed = 0;
  private skiGeo = new THREE.BoxGeometry(0.09, 0.03, 1.65).translate(0, 0.015, 0);
  private poleGeo = new THREE.CylinderGeometry(0.012, 0.012, 1.2, 5).rotateX(Math.PI / 2);
  private mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  private poleMat = new THREE.MeshLambertMaterial({ color: 0x2a2d33 });
  private collecting = 0;
  /** seconds during which the crash text is skipped (the impact that caused the crash drew its own) */
  mute = 0;
  /** comic text hook (NpcSystem.pow) */
  pow: ((text: string, x: number, y: number, z: number, big: boolean) => void) | null = null;

  constructor(scene: THREE.Scene, private world: World, private avatar: Avatar) {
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
    // getting up: the gear flies back to the player
    if (this.pieces.length && (p.mode !== "crashed" || p.crashT < 0.8)) this.collecting += dt;
    else this.collecting = 0;
    if (this.collecting > 0) {
      const k = Math.min(1, this.collecting * 3.5);
      for (const pc of this.pieces) {
        pc.mesh.position.lerp(new THREE.Vector3(p.x, p.y + 0.6, p.z), Math.min(1, dt * 9));
        pc.mesh.scale.setScalar(Math.max(0.01, 1 - k));
      }
      if (k >= 1 || p.mode !== "crashed") this.clear();
      return;
    }
    for (const pc of this.pieces) {
      if (pc.rest) continue;
      pc.vy -= 14 * dt;
      pc.x += pc.vx * dt;
      pc.y += pc.vy * dt;
      pc.z += pc.vz * dt;
      const g = this.world.heightAt(pc.x, pc.z);
      Q.setFromEuler(E.set(pc.spin.x * dt, pc.spin.y * dt, pc.spin.z * dt));
      pc.mesh.quaternion.premultiply(Q);
      if (pc.y <= g + 0.02 && pc.vy < 0) {
        if (pc.vy < -3.5) {
          pc.vy *= -0.35;
          pc.vx *= 0.6;
          pc.vz *= 0.6;
          pc.spin.multiplyScalar(0.6);
          audio.play("clack", pc, { gain: 0.35, pitch: 0.9 + Math.random() * 0.4 });
        } else {
          pc.rest = true;
          pc.y = g + 0.03;
          // lie flat in the snow (sticking up at an angle now and then, like a real yard sale)
          const stuck = Math.random() < 0.25;
          pc.mesh.quaternion.setFromEuler(E.set(stuck ? -1.0 : 0, pc.yaw, stuck ? 0.2 : (Math.random() - 0.5) * 0.3, "YXZ"));
          if (stuck) pc.y = g + 0.45;
        }
      }
      pc.mesh.position.set(pc.x, pc.y, pc.z);
    }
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
    if (this.mute <= 0) this.pow?.(POW[Math.floor(Math.random() * POW.length)], p.x, p.y + 1.6, p.z, big);
    if (!s.stats.hasSkis) return; // nothing to scatter (crashed while walking)
    this.avatar.gearOff = true;
    const dir = sp > 0.5 ? Math.atan2(this.prevVx, this.prevVz) : p.yaw;
    const fx = sp > 0.5 ? this.prevVx / sp : -Math.sin(p.yaw), fz = sp > 0.5 ? this.prevVz / sp : -Math.cos(p.yaw);
    const color = this.avatar.gearColor;
    const make = (pole: boolean): void => {
      const mat = pole ? this.poleMat : this.mat.clone();
      if (!pole) (mat as THREE.MeshLambertMaterial).color.copy(color);
      const mesh = new THREE.Mesh(pole ? this.poleGeo : this.skiGeo, mat);
      // scatter: some keep going down the line, some fly off sideways
      const along = (0.3 + Math.random() * 0.9) * Math.min(sp, 22);
      const side = (Math.random() - 0.5) * (3 + sp * 0.35);
      const pc: Piece = {
        mesh, x: p.x, y: p.y + 0.5, z: p.z,
        vx: fx * along - fz * side, vz: fz * along + fx * side, vy: 2.5 + Math.random() * (2 + sp * 0.25),
        spin: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(18),
        rest: false, yaw: dir + (Math.random() - 0.5) * 3,
      };
      mesh.position.set(pc.x, pc.y, pc.z);
      this.group.add(mesh);
      this.pieces.push(pc);
    };
    make(false);
    make(false);
    make(true);
    make(true);
  }

  private clear(): void {
    for (const pc of this.pieces) {
      this.group.remove(pc.mesh);
      if (pc.mesh.material !== this.poleMat) (pc.mesh.material as THREE.Material).dispose();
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
