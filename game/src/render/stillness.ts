export const STILL_MS = 3000;
/** The end of a touch or key can get lost, so one that long without any other sign of life no longer counts. The longest timed hold is 12 s (ui/holdLoop.ts). */
export const HELD_MS = 15_000;
const MOVED_M = 0.01;
const TURNED = 0.0005;
const FIGHT_OVER_S = 8;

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
  private readonly keys = new Set<string>();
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
    for (const type of ["pointerdown", "wheel"] as const) window.addEventListener(type, () => this.wake(), listen);
    window.addEventListener("keydown", (e) => (this.keys.add(e.code), this.wake()), listen);
    window.addEventListener("keyup", (e) => (this.keys.delete(e.code), this.wake()), listen);
    window.addEventListener("blur", () => {
      this.fingers = 0;
      this.keys.clear();
    });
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
    const held = this.fingers > 0 || this.keys.size > 0;
    return performance.now() - this.since >= (held ? HELD_MS : STILL_MS);
  }

  private wake(): void {
    this.since = performance.now();
  }
}

/** The player's body or hands are doing something, though it stands in one place. `calm` is the seconds since the last blow. */
export function occupied(
  body: { acting: boolean },
  wheels: { emote: number },
  room: { playerAnim: string; bar: { busy: boolean } },
  brawl: { guardKept: boolean },
  calm = FIGHT_OVER_S,
): boolean {
  return body.acting || wheels.emote > 0 || room.playerAnim !== "" || room.bar.busy || brawl.guardKept || calm < FIGHT_OVER_S;
}

function far(a: Place, b: Place): boolean {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y) + Math.abs(a.z - b.z) > MOVED_M;
}

function copy(from: Place, to: Place): void {
  to.x = from.x;
  to.y = from.y;
  to.z = from.z;
}
