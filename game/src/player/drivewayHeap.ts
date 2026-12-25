import * as THREE from "three";
import { fuse } from "../render/fuse";
import { addThinPole, shareOwner } from "../world/thinSolids";

const WIDTH_M = 1.7;
const HEIGHT_M = 0.5;
/** Snow higher than this over the ground stops a walker; what is left when most is shovelled is stepped over. */
const SHIN_M = 0.28;
export const STAKE_AT_M = 1.8;
const STAKE_R = 0.025;
const STAKE_H = 1.1;
/** A heap that comes back round somebody lets them out first. */
const LET_OUT_M = 0.5;

const widthOf = (left: number): number => WIDTH_M * (0.5 + 0.5 * left);
const heightOf = (left: number): number => HEIGHT_M * left + 0.02;

/** How far from its middle a heap stops a walker, with `left` of its snow still there. */
export function heapReach(left: number): number {
  const h = heightOf(left);
  return h <= SHIN_M ? 0 : widthOf(left) * Math.sqrt(1 - (SHIN_M / h) ** 2);
}

/** The heap of a driveway that pays for shovelling, and the four stakes round it. */
export class DrivewayHeap {
  readonly root = new THREE.Group();
  private readonly pile = new THREE.Mesh(
    new THREE.SphereGeometry(1, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2),
    new THREE.MeshLambertMaterial({ color: "#f2f6fb" }),
  );
  private left = 1;
  private solid = false;

  constructor(x: number, y: number, z: number, yaw: number) {
    this.root.position.set(x, y, z);
    this.root.rotation.y = yaw;
    const stake = new THREE.CylinderGeometry(STAKE_R, STAKE_R, STAKE_H, 5);
    const orange = new THREE.MeshLambertMaterial({ color: "#ff6a00", emissive: "#5a2000" });
    const c = Math.cos(yaw),
      s = Math.sin(yaw);
    const stands = shareOwner(() => (this.solid ? 1 : 0));
    for (const sx of [-STAKE_AT_M, STAKE_AT_M])
      for (const sz of [-STAKE_AT_M, STAKE_AT_M]) {
        const st = new THREE.Mesh(stake, orange);
        st.position.set(sx, STAKE_H / 2, sz);
        this.root.add(st);
        addThinPole(x + sx * c + sz * s, z - sx * s + sz * c, STAKE_R, undefined, false, y + STAKE_H, stands);
      }
    fuse(this.root);
    this.root.add(this.pile);
    const whole = heapReach(1);
    addThinPole(
      x,
      z,
      whole,
      undefined,
      false,
      Infinity,
      shareOwner(() => (this.solid ? heapReach(this.left) / whole : 0)),
    );
  }

  show(shown: boolean, left: number, player: { x: number; z: number }): void {
    this.root.visible = shown;
    this.left = left;
    this.pile.scale.set(widthOf(left), heightOf(left), widthOf(left));
    this.solid = shown && (this.solid || this.clearOf(player));
  }

  private clearOf(p: { x: number; z: number }): boolean {
    const dx = p.x - this.root.position.x,
      dz = p.z - this.root.position.z;
    const c = Math.cos(this.root.rotation.y),
      s = Math.sin(this.root.rotation.y);
    const inStakes = Math.max(Math.abs(dx * c - dz * s), Math.abs(dx * s + dz * c));
    return inStakes > STAKE_AT_M + LET_OUT_M;
  }
}
