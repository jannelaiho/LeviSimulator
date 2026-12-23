import * as THREE from "three";
import type { Path } from "../events/path";
import { dogSledGeo } from "../../../places/levi/content/tours/models";
import { BeastBatch } from "../npc/beast/batch";
import { bendInto, teamBend } from "../npc/beast/bend";
import { newDogPose, solveDog } from "../npc/beast/dogSolve";
import { huskyCoat, huskyPose, huskySize, huskyStride, huskyWears, newDogMood } from "../npc/beast/husky";
import { dogAtDist, dogTurn, TEAM_SIZE } from "./sim";

const DOG_POSE = newDogPose();
const DOG_MOOD = newDogMood();
const SEE = 450;
/** A road has corners, so a neck needs about this many metres to follow one. */
const BEND_M = 1.2;

export class HuskyRunView {
  readonly group = new THREE.Group();
  private readonly dogs = new BeastBatch("husky", TEAM_SIZE, "husky-run-dogs", solveDog);
  private readonly sled: THREE.Mesh;
  private readonly o = new THREE.Object3D();
  private strides = 0;
  private lastDist = 0;
  private readonly bends = new Float32Array(TEAM_SIZE);
  private readonly at = [0, 0, 0, 0];
  private readonly tail = [0, 0, 0, 0];
  private readonly mats: THREE.Material[];
  readonly lead = { x: 0, z: 0, near: Infinity, on: false, speed: 0 };

  constructor(private heightAt: (x: number, z: number) => number) {
    this.group.name = "husky-run";
    const lit = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.sled = new THREE.Mesh(dogSledGeo(), lit);
    this.sled.frustumCulled = false;
    this.o.rotation.order = "YXZ";
    this.group.add(this.dogs.group, this.sled);
    this.mats = [(this.dogs.group.children[0] as THREE.Mesh).material, this.sled.material] as THREE.Material[];
    this.group.visible = false;
  }

  show(road: Path, stop: number, dist: number, speed: number, sit: number, camX: number, camZ: number, secs: number, fade = 1): void {
    const a = this.at;
    dogAtDist(road, stop, dist, 0, a);
    this.fade(fade);
    this.lead.x = a[0];
    this.lead.z = a[1];
    this.lead.near = Math.hypot(a[0] - camX, a[1] - camZ);
    this.lead.speed = speed;
    this.lead.on = this.group.visible = this.lead.near < SEE;
    if (!this.group.visible) return;
    const step = dist - this.lastDist;
    this.lastDist = dist;
    if (Math.abs(step) < 5) this.strides += step / huskyStride(speed);
    const mood = DOG_MOOD;
    mood.v = sit > 0 ? 0 : Math.max(0.2, speed);
    mood.strides = this.strides;
    mood.time = secs;
    const level = BeastBatch.level(this.lead.near);
    this.dogs.begin();
    for (let i = 0; i < TEAM_SIZE; i++) {
      dogAtDist(road, stop, dist, i, a);
      const seed = i * 1.37;
      mood.seed = seed;
      mood.sit = i % 3 === 1 ? sit : 0;
      mood.down = i % 3 === 1 ? 0 : sit;
      this.bends[i] += (teamBend(dogTurn(road, stop, dist, i), mood.v) - this.bends[i]) * Math.min(1, Math.abs(step) / BEND_M);
      this.o.position.set(a[0], this.heightAt(a[0], a[1]), a[1]);
      this.o.rotation.set(0, Math.atan2(-a[2], -a[3]) + (sit > 0 ? Math.sin(seed * 5) * 0.4 : 0), 0);
      this.o.scale.setScalar(huskySize(i));
      this.o.updateMatrix();
      this.dogs.add(this.o.matrix, bendInto(huskyPose(DOG_POSE, mood), this.bends[i] * (1 - sit)), huskyCoat(i), huskyWears(i, true, true), level);
    }
    this.dogs.end();
    const b = this.tail;
    dogAtDist(road, stop, dist, TEAM_SIZE, b);
    dogAtDist(road, stop, dist, TEAM_SIZE + 1, a);
    const sx = (a[0] + b[0]) / 2,
      sz = (a[1] + b[1]) / 2;
    this.sled.position.set(sx, this.heightAt(sx, sz), sz);
    this.sled.rotation.y = Math.atan2(-(a[2] + b[2]), -(a[3] + b[3])) + Math.sin(dist * 0.35) * 0.18 * Math.min(1, Math.max(0, (speed - 3.8) / 1.6));
    this.sled.visible = true;
  }

  private fade(f: number): void {
    const t = f < 1;
    for (const m of this.mats) {
      // the shader is built opaque (alpha forced to 1), so a change of mode needs a rebuild; opacity alone does not
      if (m.transparent !== t) {
        m.transparent = t;
        m.needsUpdate = true;
      }
      m.opacity = f;
    }
  }

  hide(): void {
    this.fade(1);
    this.lead.on = this.group.visible = false;
    this.lead.near = Infinity;
  }

  dispose(): void {
    this.dogs.dispose();
    this.sled.geometry.dispose();
    (this.sled.material as THREE.Material).dispose();
  }
}
