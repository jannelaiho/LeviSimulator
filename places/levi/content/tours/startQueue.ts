import { emoteFromBits } from "../../../../game/src/player/emotes";
import type { TourId } from "./defs";
import { TOUR_MUSH_EMOTE, TOUR_SEAT_EMOTE } from "./pose";

/** a dog team with its sled is this long, so the next one fits behind it */
const TEAM_M = 12;
/** a friend who does not set off holds the others up for this many seconds, no longer */
const HOLD_MAX_S = 60;

export interface Rider {
  cur: { x: number; z: number; mode: string; flags: number; interior: string } | null;
}
type Start = { x: number; z: number };

/** Keeps two friends from starting the same ride inside each other: the second waits until the first has left. */
export class StartQueue {
  private readonly held = { husky: 0, reindeer: 0, aurora: 0 };

  constructor(private readonly starts: Record<"husky" | "reindeer" | "aurora", Start>) {}

  update(dt: number, riders: readonly Rider[]): void {
    const { held } = this;
    let husky = false;
    let reindeer = false;
    let aurora = false;
    for (let i = 0; i < riders.length; i++) {
      const { cur } = riders[i];
      if (!cur || cur.mode !== "walk" || cur.interior) continue;
      const emote = emoteFromBits(cur.flags);
      if (emote === TOUR_MUSH_EMOTE) husky ||= this.at("husky", cur);
      else if (emote === TOUR_SEAT_EMOTE) {
        reindeer ||= this.at("reindeer", cur);
        aurora ||= this.at("aurora", cur);
      }
    }
    held.husky = husky ? held.husky + dt : 0;
    held.reindeer = reindeer ? held.reindeer + dt : 0;
    held.aurora = aurora ? held.aurora + dt : 0;
  }

  busy(id: TourId): boolean {
    if (id === "safari") return false;
    const s = this.held[id];
    return s > 0 && s < HOLD_MAX_S;
  }

  private at(id: keyof typeof this.starts, c: Start): boolean {
    return Math.hypot(c.x - this.starts[id].x, c.z - this.starts[id].z) < TEAM_M;
  }
}
