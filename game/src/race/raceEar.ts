import type { Race } from "./model";

export type RaceSound = "start" | "finish";

/** The race as a bystander at the line hears it: the start once, and every racer who crosses the finish. */
export class RaceEar {
  private race: Race | null = null;
  private phase: Race["phase"] = "gather";
  private home = 0;

  hear(race: Race | null): RaceSound | null {
    const fresh = race !== this.race;
    const from = this.phase;
    const before = this.home;
    this.race = race;
    this.home = 0;
    if (!race) return null;
    this.phase = race.phase;
    for (const r of race.racers) if (r.time !== null) this.home++;
    if (fresh) return null;
    if (from === "count" && race.phase === "run") return "start";
    return this.home > before ? "finish" : null;
  }
}
