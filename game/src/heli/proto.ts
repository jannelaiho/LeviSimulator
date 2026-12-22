import type { QuestData, QuestOp, WireState } from "../net/protocol";

/**
 * A rented helicopter left standing, on the quest relay: ["mark", x, z in cm, yaw 0..4095] from its owner every few
 * seconds while it stands, ["leave"] when it goes back to the company. Old clients ignore the id and old servers relay it.
 */
export const HELI_QID = "heli";
/** the owner's own helicopter goes home when they are further off than about 110 m */
const HELI_RANGE_CM = 20_000;
const TURN = 4096;
const BEAT_MS = 5000;
/** ms before a report that could not be sent is tried again */
const RETRY_MS = 250;

/** a helicopter standing on the ground; whoever draws it knows how high the ground is */
export interface Parked {
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
}

/** `lastOut`: where the owner was last seen outdoors, since a state sent from a building holds the room's own coordinates */
export function validHeli(op: string, d: readonly unknown[], s: WireState | null, lastOut?: readonly [number, number] | null): boolean {
  if (op === "leave") return d.length === 0;
  if (op !== "mark" || d.length !== 3 || !d.every((v) => Number.isInteger(v)) || !s) return false;
  const [x, z, yaw] = d as number[];
  if (yaw < 0 || yaw >= TURN) return false;
  if (!s[11]) return Math.hypot(x - s[0], z - s[2]) <= HELI_RANGE_CM;
  return !lastOut || Math.hypot(x - lastOut[0], z - lastOut[1]) <= HELI_RANGE_CM;
}

export function parkedFromWire(d: readonly unknown[]): Parked | null {
  if (d.length !== 3 || !d.every((v) => Number.isInteger(v))) return null;
  const [x, z, yaw] = d as number[];
  return { x: x / 100, z: z / 100, yaw: (yaw / TURN) * Math.PI * 2 };
}

const turn = (yaw: number): number => ((Math.round((yaw / (Math.PI * 2)) * TURN) % TURN) + TURN) % TURN;

/** tells the others where the player's own parked helicopter stands: at once when it is left or moved, then as a heartbeat */
export class ParkedCall {
  private toldAt = -Infinity;
  private x = Number.NaN;
  private z = Number.NaN;
  private told = false;
  private tryAt = -Infinity;

  constructor(private send: (op: QuestOp, data: QuestData) => boolean) {}

  update(parked: Parked | null, flying: boolean, nowMs: number): void {
    if (parked) {
      if (this.told && parked.x === this.x && parked.z === this.z && nowMs - this.toldAt < BEAT_MS) return;
      if (!this.say("mark", parked, nowMs)) return;
      this.told = true;
      this.toldAt = nowMs;
      this.x = parked.x;
      this.z = parked.z;
    } else if (this.told && (flying || this.say("leave", null, nowMs))) this.told = false;
  }

  private say(op: QuestOp, at: Parked | null, nowMs: number): boolean {
    if (nowMs < this.tryAt) return false;
    const sent = this.send(op, at ? [Math.round(at.x * 100), Math.round(at.z * 100), turn(at.yaw)] : []);
    this.tryAt = sent ? -Infinity : nowMs + RETRY_MS;
    return sent;
  }
}
