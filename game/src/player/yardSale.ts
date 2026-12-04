/**
 * Yard sale: when the player crashes on skis, the skis and poles release and scatter on the snow along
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
}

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
  /** seconds during which the crash puff is skipped (the impact that caused the crash made its own) */
  mute = 0;
  /** impact hook (NpcSystem.pow: a powder puff; the text is ignored) */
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
    for (const pc of this.pieces) {
      if (pc.rest) continue;
      const g0 = this.world.heightAt(pc.x, pc.z);
      const onSnow = pc.y <= g0 + 0.04 && pc.vy <= 0;
      if (onSnow) {
        // released gear skids along the snow and stops (skis glide further than poles)
        const v = Math.hypot(pc.vx, pc.vz);
        const nv = Math.max(0, v - 3.5 * dt);
        if (v > 1e-4) {
          pc.vx *= nv / v;
          pc.vz *= nv / v;
        }
        pc.vy = 0;
        if (nv < 0.15) {
          pc.rest = true;
          // the odd one ends up stuck in the snow at an angle, like a real yard sale
          if (Math.random() < 0.2) {
            pc.mesh.quaternion.setFromEuler(E.set(-1.0, pc.yaw, 0.2, "YXZ"));
            pc.y = g0 + 0.45;
            pc.mesh.position.set(pc.x, pc.y, pc.z);
          }
          continue;
        }
      } else pc.vy -= 9.81 * dt;
      pc.x += pc.vx * dt;
      pc.y += pc.vy * dt;
      pc.z += pc.vz * dt;
      const g = this.world.heightAt(pc.x, pc.z);
      if (!onSnow) {
        Q.setFromEuler(E.set(pc.spin.x * dt, pc.spin.y * dt, pc.spin.z * dt));
        pc.mesh.quaternion.premultiply(Q);
      }
      if (pc.y <= g + 0.02 && pc.vy < 0) {
        if (pc.vy < -3) {
          pc.vy *= -0.25;
          pc.vx *= 0.7;
          pc.vz *= 0.7;
          pc.spin.multiplyScalar(0.5);
          audio.play("clack", pc, { gain: 0.35, pitch: 0.9 + Math.random() * 0.4 });
        } else {
          // settle flat on the snow and slide on
          pc.vy = 0;
          pc.yaw = Math.atan2(pc.vx, pc.vz) + (Math.random() - 0.5) * 0.6;
          pc.mesh.quaternion.setFromEuler(E.set(0, pc.yaw, (Math.random() - 0.5) * 0.3, "YXZ"));
        }
      }
      if (pc.y < g + 0.03 && (onSnow || pc.vy === 0)) pc.y = g + 0.03;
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
    if (this.mute <= 0 && sp > 3) this.pow?.("", p.x, p.y, p.z, true);
    if (!s.stats.hasSkis) return; // nothing to scatter (crashed while walking)
    this.avatar.gearOff = true;
    const dir = sp > 0.5 ? Math.atan2(this.prevVx, this.prevVz) : p.yaw;
    const fx = sp > 0.5 ? this.prevVx / sp : -Math.sin(p.yaw), fz = sp > 0.5 ? this.prevVz / sp : -Math.cos(p.yaw);
    const color = this.avatar.gearColor;
    const make = (pole: boolean): void => {
      const mat = pole ? this.poleMat.clone() : this.mat.clone();
      if (!pole) (mat as THREE.MeshLambertMaterial).color.copy(color);
      const mesh = new THREE.Mesh(pole ? this.poleGeo : this.skiGeo, mat);
      // scatter: some keep going down the line, some fly off sideways
      const along = (0.35 + Math.random() * 0.6) * Math.min(sp, 22);
      const side = (Math.random() - 0.5) * (2 + sp * 0.25);
      const pc: Piece = {
        mesh, x: p.x, y: p.y + 0.5, z: p.z,
        vx: fx * along - fz * side, vz: fz * along + fx * side, vy: 0.8 + Math.random() * (0.8 + sp * 0.08),
        spin: new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(6 + sp * 0.4),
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
