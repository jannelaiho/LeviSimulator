import * as THREE from "three";
import { BeastBatch } from "../npc/beast/batch";
import { newBeastPose } from "../npc/beast/pose";
import { solveYeti, YETI_COATS, yetiPose, yetiStride, type YetiMood } from "../npc/beast/yeti";

const HERE = new THREE.Matrix4();
const PROBE_M = 0.5;

export interface YetiStance {
  x: number;
  y: number;
  z: number;
  yaw: number;
  v: number;
  /** 0..1 how far the arm is up. */
  wave: number;
  clock: number;
  /** From the player, for the level of detail. */
  distance: number;
  /** Lives above the tree line, so it carries more snow. */
  fell: boolean;
}

export class YetiFigure {
  readonly root = new THREE.Group();
  readonly at: YetiStance = { x: 0, y: 0, z: 0, yaw: 0, v: 0, wave: 0, clock: 0, distance: 0, fell: true };
  private readonly batch = new BeastBatch("yeti", 1, "yeti", solveYeti);
  private readonly pose = newBeastPose();
  private readonly mood: YetiMood = { phase: 0, v: 0, wave: 0, time: 0, ahead: 0, right: 0 };

  constructor(private readonly ground: { heightAt(x: number, z: number): number }) {
    this.root.name = "yeti";
    this.root.add(this.batch.group);
  }

  draw(dt: number): void {
    const { at, mood, root, batch, ground } = this;
    const fx = -Math.sin(at.yaw) * PROBE_M,
      fz = -Math.cos(at.yaw) * PROBE_M;
    mood.v += (at.v - mood.v) * Math.min(1, dt * 5);
    mood.phase = (mood.phase + (mood.v * dt) / yetiStride(mood.v)) % 1;
    mood.wave = at.wave;
    mood.time = at.clock;
    mood.ahead = ground.heightAt(at.x + fx, at.z + fz) - ground.heightAt(at.x - fx, at.z - fz);
    mood.right = ground.heightAt(at.x - fz, at.z + fx) - ground.heightAt(at.x + fz, at.z - fx);
    root.position.set(at.x, at.y, at.z);
    root.rotation.y = at.yaw;
    batch.begin();
    batch.add(HERE, yetiPose(this.pose, mood), YETI_COATS[at.fell ? 0 : 1], 0, BeastBatch.level(at.distance));
    batch.end();
  }

  dispose(): void {
    this.root.removeFromParent();
    this.batch.dispose();
  }
}
