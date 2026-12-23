import type { Race } from "./model";

export type RaceSound = "start" | "finish";

/** a tab that wakes up in the middle of a race does not blow the start it missed */
const LATE_S = 2;

/** What there is to hear in the player's own race: the start once, every racer who crosses the finish, and the gates the player passes. */
export class RaceEar {
  private race: Race | null = null;
  private phase: Race["phase"] = "gather";
  private home = 0;
  private gate = -1;

  hear(race: Race | null, now: number): RaceSound | null {
    const fresh = race !== this.race;
    const from = this.phase;
    const before = this.home;
    this.race = race;
    this.home = 0;
    if (!race) return null;
    this.phase = race.phase;
    for (const r of race.racers) if (r.time !== null) this.home++;
    if (fresh) return null;
    if (from === "count" && race.phase === "run") return now - race.goAt < LATE_S ? "start" : null;
    return this.home > before ? "finish" : null;
  }

  /** `next` is the gate to head for now, -1 when there is none. */
  passed(next: number): boolean {
    const was = this.gate;
    this.gate = next;
    return was >= 0 && next > was;
  }
}
