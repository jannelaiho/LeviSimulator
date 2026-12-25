export const STILL_MS = 3000;
const MOVED_M = 0.01;
const TURNED = 0.0005;

interface Place {
  x: number;
  y: number;
  z: number;
}

interface View {
  position: Place;
  quaternion: Place & { w: number };
}

/** Tells when nothing has moved the player or the camera, and nobody has touched the screen or a key, for a few seconds. */
export class Stillness {
  private since = performance.now();
  private fingers = 0;
  private readonly at = { x: 0, y: 0, z: 0 };
  private readonly eye = { x: 0, y: 0, z: 0 };
  private readonly look = { x: 0, y: 0, z: 0, w: 1 };

  constructor() {
    const listen = { capture: true, passive: true };
    const fingers = (e: TouchEvent): void => {
      this.fingers = e.touches.length;
      this.wake();
    };
    for (const type of ["touchstart", "touchend", "touchcancel"] as const) window.addEventListener(type, fingers, listen);
    for (const type of ["pointerdown", "keydown", "wheel"] as const) window.addEventListener(type, () => this.wake(), listen);
  }

  watch(at: Place, camera: View, busy: boolean): void {
    const { quaternion: q } = camera;
    const { look } = this;
    const turned = Math.abs(q.x - look.x) + Math.abs(q.y - look.y) + Math.abs(q.z - look.z) + Math.abs(q.w - look.w) > TURNED;
    if (!busy && !turned && !far(at, this.at) && !far(camera.position, this.eye)) return;
    this.wake();
    copy(at, this.at);
    copy(camera.position, this.eye);
    copy(q, look);
    look.w = q.w;
  }

  resting(): boolean {
    return this.fingers === 0 && performance.now() - this.since >= STILL_MS;
  }

  private wake(): void {
    this.since = performance.now();
  }
}

function far(a: Place, b: Place): boolean {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y) + Math.abs(a.z - b.z) > MOVED_M;
}

function copy(from: Place, to: Place): void {
  to.x = from.x;
  to.y = from.y;
  to.z = from.z;
}
