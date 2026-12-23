import * as THREE from "three";
import { BeastBatch } from "../npc/beast/batch";
import { RED_NOSED_COATS } from "../npc/beast/coats";
import { deerPose } from "../npc/beast/deer";
import { newBeastPose } from "../npc/beast/pose";
import { strideHz } from "../npc/deerGait";
import { angDiff } from "../npc/rng";

const SIZE = 1.08;
const WEARS = 0b0011;
const JUMP_M = 25;
const COAT = RED_NOSED_COATS[0];

export class RudolfView {
  readonly group = new THREE.Group();
  private readonly deer = new BeastBatch("reindeer", 1, "quest-reindeer");
  private readonly pose = newBeastPose();
  private readonly mood = { phase: 0, v: 0, time: 0, seed: 47, graze: 0 };
  private readonly at = new THREE.Vector3();
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly k = new THREE.Vector3().setScalar(SIZE);
  private yaw = 0;

  constructor() {
    this.group.add(this.deer.group);
    this.group.visible = false;
  }

  hide(): void {
    this.group.visible = false;
  }

  show(x: number, y: number, z: number, dt: number, cam: THREE.Vector3): void {
    const md = this.mood;
    const dx = x - this.at.x,
      dz = z - this.at.z;
    const moved = Math.hypot(dx, dz);
    if (moved > JUMP_M) md.v = 0;
    else if (dt > 0) {
      md.v += (moved / dt / SIZE - md.v) * Math.min(1, dt * 8);
      if (moved > 0.01) this.yaw += angDiff(this.yaw, Math.atan2(-dx, -dz)) * Math.min(1, dt * 8);
    }
    md.time += dt;
    md.phase = (md.phase + strideHz(md.v) * dt) % 1;
    md.graze += ((md.v < 0.2 ? 1 : 0) - md.graze) * Math.min(1, dt * 1.5);
    this.at.set(x, y, z);
    this.m.compose(this.at, this.q.setFromEuler(this.e.set(0, this.yaw, 0)), this.k);
    this.deer.begin();
    this.deer.add(this.m, deerPose(this.pose, md), COAT, WEARS, BeastBatch.level(this.at.distanceTo(cam)));
    this.deer.end();
    this.group.visible = true;
  }
}
