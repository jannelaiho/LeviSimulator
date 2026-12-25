import * as THREE from "three";

const RATE = 13;
const _want = new THREE.Vector3();
const _pull = new THREE.Vector3();

/** Keeps a camera off roof edges and canopies. Eased at both ends, because the way off a roof's edge turns round as the camera passes it. */
export class OffEaves {
  private readonly off = new THREE.Vector3();
  private readonly speed = new THREE.Vector3();

  move(at: THREE.Vector3, clearEaves: (pos: THREE.Vector3) => void, fresh: boolean, dt: number, share = 1): void {
    _want.copy(at);
    clearEaves(_want);
    _want.sub(at).multiplyScalar(share);
    if (fresh) {
      this.off.copy(_want);
      this.speed.set(0, 0, 0);
    } else {
      const left = Math.exp(-RATE * dt);
      this.off.sub(_want);
      _pull.copy(this.speed).addScaledVector(this.off, RATE).multiplyScalar(dt);
      this.speed.addScaledVector(_pull, -RATE).multiplyScalar(left);
      this.off.add(_pull).multiplyScalar(left).add(_want);
    }
    at.add(this.off);
  }
}
