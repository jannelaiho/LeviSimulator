import type { QuestData, QuestOp, WireState } from "../net/protocol";
import type { Pose } from "./flight";

/**
 * A rented helicopter left standing, on the quest relay: ["mark", x, y, z in cm, yaw 0..4095] from its owner every few
 * seconds while it stands, ["leave"] when it goes back to the company. Old clients ignore the id and old servers relay it.
 */
export const HELI_QID = "heli";
/** the owner's own helicopter goes home when they are further off than about 110 m */
const HELI_RANGE_CM = 20_000;
const TURN = 4096;
const BEAT_MS = 5000;

export function validHeli(op: string, d: readonly unknown[], s: WireState | null): boolean {
  if (op === "leave") return d.length === 0;
  if (op !== "mark" || d.length !== 4 || !d.every((v) => Number.isInteger(v)) || !s) return false;
  const [x, y, z, yaw] = d as number[];
  return yaw >= 0 && yaw < TURN && Math.hypot(x - s[0], z - s[2]) <= HELI_RANGE_CM && Math.abs(y - s[1]) <= HELI_RANGE_CM;
}

export function parkedFromWire(d: readonly unknown[]): Pose | null {
  if (d.length !== 4 || !d.every((v) => Number.isInteger(v))) return null;
  const [x, y, z, yaw] = d as number[];
  return { x: x / 100, y: y / 100, z: z / 100, yaw: (yaw / TURN) * Math.PI * 2 };
}

const turn = (yaw: number): number => ((Math.round((yaw / (Math.PI * 2)) * TURN) % TURN) + TURN) % TURN;

/** tells the others where the player's own parked helicopter stands: at once when it is left or moved, then as a heartbeat */
export class ParkedCall {
  private toldAt = -Infinity;
  private x = Number.NaN;
  private z = Number.NaN;
  private told = false;

  constructor(private send: (op: QuestOp, data: QuestData) => boolean) {}

  update(parked: Pose | null, flying: boolean, nowMs: number): void {
    if (parked) {
      if (this.told && parked.x === this.x && parked.z === this.z && nowMs - this.toldAt < BEAT_MS) return;
      const cm = [Math.round(parked.x * 100), Math.round(parked.y * 100), Math.round(parked.z * 100), turn(parked.yaw)];
      if (!this.send("mark", cm)) return;
      this.told = true;
      this.toldAt = nowMs;
      this.x = parked.x;
      this.z = parked.z;
    } else if (this.told && (flying || this.send("leave", []))) this.told = false;
  }
}
