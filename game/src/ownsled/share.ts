import { SLED_PAINTS } from "./paints";

/**
 * Parked own snowmobiles ride on the quest relay with questId "ownsled"; clients without it ignore the id:
 *   join  []                               a player who has just come in asks where the others' sleds stand
 *   prog  [xCm, zCm, yaw in 1/100, paint]  my sled stands here (on a change, or as an answer)
 *   leave []                               my sled is being ridden, or it is gone
 * The server's generic validQuest check is all it does. A ridden sled is ordinary player state (veh and vcol).
 */
export const OWNSLED_QID = "ownsled";
const ANSWER_MIN_MS = 300;
const ANSWER_SPREAD_MS = 1500;
const MAX_CM = 1_000_000;

export interface ParkedSled {
  x: number;
  z: number;
  yaw: number;
  paint: number;
}

export function encodeSled(p: ParkedSled): number[] {
  const yaw = Math.atan2(Math.sin(p.yaw), Math.cos(p.yaw));
  return [Math.round(p.x * 100), Math.round(p.z * 100), Math.round(yaw * 100), p.paint];
}

export function decodeSled(data: unknown): ParkedSled | null {
  if (!Array.isArray(data) || data.length < 4) return null;
  const [x, z, yaw, paint] = data;
  for (const n of [x, z, yaw, paint]) if (!Number.isInteger(n)) return null;
  if (Math.abs(x) > MAX_CM || Math.abs(z) > MAX_CM || Math.abs(yaw) > 315 || !SLED_PAINTS[paint]) return null;
  return { x: x / 100, z: z / 100, yaw: yaw / 100, paint };
}

export class SledShare {
  readonly others = new Map<number, ParkedSled>();
  private said = "";
  private told = false;
  private ask = false;
  private answerAt = 0;

  constructor(
    private send: (op: "join" | "prog" | "leave", data: number[]) => boolean,
    private random: () => number = Math.random,
  ) {}

  welcome(): void {
    this.others.clear();
    // a sled ridden off while we were cut off still has to be taken back
    this.said = this.told ? "?" : "";
    this.ask = true;
    this.answerAt = 0;
  }

  receive(from: number, op: string, data: unknown, now: number): void {
    if (op === "join") {
      this.answerAt ||= now + ANSWER_MIN_MS + this.random() * ANSWER_SPREAD_MS;
      return;
    }
    if (op === "leave") {
      this.others.delete(from);
      return;
    }
    const p = op === "prog" ? decodeSled(data) : null;
    if (!p) return;
    this.others.set(from, p);
  }

  forget(online: (id: number) => boolean): void {
    for (const id of this.others.keys()) if (!online(id)) this.others.delete(id);
  }

  /** `mine`: where my sled stands, or null when I have none or it is not standing anywhere. `moving`: it is still sliding, so its place waits. */
  tick(mine: ParkedSled | null, now: number, moving = false): void {
    if (this.ask && this.send("join", [])) this.ask = false;
    if (moving) return;
    const data = mine ? encodeSled(mine) : null;
    const key = data ? data.join() : "";
    const due = this.answerAt > 0 && now >= this.answerAt;
    if (due && !data) this.answerAt = 0;
    if (key === this.said && !(due && data)) return;
    if (!(data ? this.send("prog", data) : this.send("leave", []))) return;
    this.said = key;
    if (data) this.told = true;
    if (due) this.answerAt = 0;
  }
}
