import * as THREE from "three";
import { artMaterial } from "../art/hooks";
import { glowDisc, sparkle } from "../loot/models";

const W = 0.08;
const H = 0.165;
const T = 0.011;
const LEANS = 0.9;
const UP_M = 0.045;
const DARK = new THREE.Color("#10151c");
const LIT = new THREE.Color("#a8d8ff");

/** A phone stuck in the snow at a slant. Its screen looks up and towards the group's +z. */
export class LyingPhone {
  readonly group = new THREE.Group();
  private readonly screen = new THREE.MeshBasicMaterial({ color: DARK.clone() });
  private readonly glow = glowDisc("#8fc6ff");
  private readonly spark = sparkle();

  constructor() {
    const body = new THREE.Mesh(new THREE.BoxGeometry(W, T, H), artMaterial("things", new THREE.MeshLambertMaterial({ color: "#8a2f5a" })));
    body.castShadow = true;
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(W * 0.9, H * 0.92).rotateX(-Math.PI / 2), this.screen);
    glass.position.y = T / 2 + 0.002;
    const slab = new THREE.Group().add(body, glass);
    slab.position.y = UP_M;
    slab.rotation.x = LEANS;
    this.glow.position.y = 0.03;
    this.glow.scale.setScalar(0.55);
    this.spark.position.y = 0.3;
    this.group.add(slab, this.glow, this.spark);
    this.group.visible = false;
  }

  /** `ring` from 0 to 1: how brightly the screen is lit. `near` from 0 to 1 brings the twinkle of a thing to pick up. */
  light(ring: number, night: number, near: number, twinkle: number): void {
    this.screen.color.lerpColors(DARK, LIT, ring);
    (this.glow.material as THREE.MeshBasicMaterial).opacity = ring * (0.15 + 0.55 * night);
    this.spark.material.opacity = near * (0.35 + 0.55 * twinkle);
    this.spark.scale.setScalar(0.25 + 0.2 * twinkle);
    this.spark.visible = near > 0;
  }

  dispose(): void {
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!(o as THREE.Sprite).isSprite) m.geometry?.dispose();
      (m.material as THREE.Material | undefined)?.dispose();
    });
  }
}
