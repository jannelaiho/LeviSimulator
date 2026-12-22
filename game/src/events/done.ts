import type { SimState } from "../sim/types";
import type { Happening } from "./schedule";

export const doneEncounters = new Set<string>();

const KEEP_MIN = 180;

export function keepStarted(next: Happening | null, cur: Happening | null, started: boolean, time: number): Happening | null {
  return started && cur && next?.id !== cur.id && time >= cur.start && time < cur.end + KEEP_MIN ? cur : next;
}

export function loadClaimed(key: string): string {
  try {
    return localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}

export function saveClaimed(key: string, id: string): void {
  try {
    localStorage.setItem(key, id);
  } catch {}
}

/** Offline happenings count the trip's own days; online ones the world's, which are far beyond any trip. */
const FIRST_WORLD_DAY = 100_000;
const ofTrip = (id: string): boolean => Number.parseInt(id, 10) < FIRST_WORLD_DAY;

let trip: Pick<SimState, "claims"> = {};

export function openTrip(s: Pick<SimState, "claims">): void {
  trip = s;
  for (const id of doneEncounters) if (ofTrip(id)) doneEncounters.delete(id);
  for (const note of Object.values(s.claims ?? {})) doneEncounters.add(note.split("|")[0]);
}

export function noteOn(key: string, id: string): string {
  return ofTrip(id) ? (trip.claims?.[key] ?? "") : loadClaimed(key);
}

export function saveNote(key: string, id: string, note: string): void {
  if (!ofTrip(id)) return saveClaimed(key, note);
  trip.claims ??= {};
  trip.claims[key] = note;
}

/** The last happening of a kind that was dealt with: one per device in the shared world, one per trip offline. */
export class Claim {
  world: string;

  constructor(private readonly key: string) {
    this.world =
      loadClaimed(key)
        .split("|")
        .filter((id) => id && !ofTrip(id))
        .at(-1) ?? "";
    if (this.world) doneEncounters.add(this.world);
  }

  has(id: string): boolean {
    return id === this.world || id === trip.claims?.[this.key];
  }

  set(id: string): void {
    if (!ofTrip(id)) this.world = id;
    saveNote(this.key, id, id);
    doneEncounters.add(id);
  }

  forget(): void {
    this.world = "";
  }
}
