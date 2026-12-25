import * as THREE from "three";
import { clamp, smoothstep } from "../../../../game/src/math";
import { BeastBatch } from "../../../../game/src/npc/beast/batch";
import type { BirdState } from "../../../../game/src/npc/beast/birdPose";
import { newDogPose, solveDog } from "../../../../game/src/npc/beast/dogSolve";
import { huskyCoat, huskyPose, huskySize, huskyWears, newDogMood } from "../../../../game/src/npc/beast/husky";
import { jayCoat, jayPose, solveJay } from "../../../../game/src/npc/beast/jay";
import { newBeastPose, resetBeastPose } from "../../../../game/src/npc/beast/pose";
import { JAY_BACK_S } from "./poses";

const FLIGHT_S = 0.9;
const JAY_SEED = 0.31;
const DOG = 3;
const DOG_UP_S = 9;

const o = new THREE.Object3D();
o.rotation.order = "YXZ";

/** The one jay: on the hand that feeds it, or for a while on the hat of who holds still. */
export class Jay {
  readonly batch = new BeastBatch("jay", 1, "streetlife-jay", solveJay);
  private readonly pose = newBeastPose();
  private readonly bird: BirdState = {
    state: "sit",
    st: 0,
    v: 0,
    vy: 0,
    alt: 0,
    phase: 0,
    seed: JAY_SEED,
    flap: 0,
    pitch: 0,
    roll: 0,
    tx: 0,
    tz: 0,
    x: 0,
    z: 0,
    wings: 0,
    beat: 0,
  };
  private readonly at = new THREE.Vector3();

  draw(time: number, since: number, hand: THREE.Vector3, hat: THREE.Vector3, yaw: number, distance: number): void {
    const there = smoothstep(0, FLIGHT_S, since);
    const home = smoothstep(JAY_BACK_S, JAY_BACK_S + FLIGHT_S, since);
    const k = there - home;
    const up = Math.sin(Math.PI * k);
    this.at.lerpVectors(hand, hat, k);
    this.at.y += up * 0.45;
    const flying = k > 0.02 && k < 0.98;
    const way = home > 0 ? -1 : 1;
    const heading = flying ? Math.atan2(-(hat.x - hand.x) * way, -(hat.z - hand.z) * way) : yaw;
    const b = this.bird;
    b.wings = b.beat = clamp(up * 3, 0, 1);
    b.alt = up;
    o.position.copy(this.at);
    o.rotation.set(0, heading, 0);
    o.scale.setScalar(1);
    o.updateMatrix();
    jayPose(resetBeastPose(this.pose), b, time);
    this.batch.begin();
    this.batch.add(o.matrix, this.pose, jayCoat(JAY_SEED), 0, BeastBatch.level(distance));
    this.batch.end();
  }

  hide(): void {
    this.batch.begin();
    this.batch.end();
  }
}

/** A husky that lies down in the road and gets up for a while when it is patted. */
export class LazyDog {
  readonly batch = new BeastBatch("husky", 1, "streetlife-dog", solveDog);
  private readonly pose = newDogPose();
  private readonly mood = newDogMood();
  private down = 1;
  /** where the leash clips on */
  readonly neck = new THREE.Vector3();

  draw(time: number, dt: number, since: number, x: number, y: number, z: number, yaw: number, distance: number): void {
    this.down += clamp((since < DOG_UP_S ? 0 : 1) - this.down, -dt * 1.5, dt * 0.8);
    const m = this.mood;
    m.time = time;
    m.down = this.down;
    m.keen = 1 - this.down;
    o.position.set(x, y, z);
    o.rotation.set(0, yaw, 0);
    o.scale.setScalar(huskySize(DOG));
    o.updateMatrix();
    this.neck.set(0, 0.56 - 0.28 * this.down, -0.3).applyMatrix4(o.matrix);
    this.batch.begin();
    this.batch.add(o.matrix, huskyPose(this.pose, m), huskyCoat(DOG), huskyWears(DOG, false, this.down < 0.5), BeastBatch.level(distance));
    this.batch.end();
  }

  hide(): void {
    this.batch.begin();
    this.batch.end();
  }
}
