/**
 * What the bufo cards remember in this browser (localStorage "levisim.cards.v1"), per character id
 * (src/profiles), like the leaderboards' store (src/scores/store.ts). Not part of the character recovery code.
 */
import { freshPity, type Pity } from "./odds";

const KEY = "levisim.cards.v1";

export type Copy = [number, number, number];

export interface CharCards {
  packs: number;
  pulls: number;
  c: Record<string, Copy[]>;
  pity: Pity;
  ven: string[];
  got: number[];
  day: number;
  best: Record<string, number>;
  cd: Record<string, number>;
  earned: number;
  /** robbery packs: game day and how many that day (the daily cap) */
  rob?: { d: number; n: number };
}

interface Data {
  v: 1;
  chars: Record<string, CharCards>;
}

export class CardStore {
  private d: Data;
  private dirty = false;

  constructor() {
    let d: Partial<Data> = {};
    try {
      d = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Data>;
    } catch {}
    this.d = { v: 1, chars: d.chars && typeof d.chars === "object" ? d.chars : {} };
    window.addEventListener("pagehide", () => this.flush());
  }

  of(char: string): CharCards {
    const c = (this.d.chars[char] ??= {} as CharCards);
    c.packs = Number.isFinite(c.packs) ? c.packs : 0;
    c.pulls = Number.isFinite(c.pulls) ? c.pulls : 0;
    c.c ??= {};
    c.pity ??= freshPity();
    c.ven ??= [];
    c.got ??= [];
    c.day ??= 0;
    c.best ??= {};
    c.cd ??= {};
    c.earned ??= 0;
    return c;
  }

  keepOnly(ids: readonly string[]): void {
    for (const id of Object.keys(this.d.chars)) if (!ids.includes(id)) delete this.d.chars[id], (this.dirty = true);
  }

  touch(): void {
    this.dirty = true;
  }

  flush(force = false): void {
    if (!this.dirty && !force) return;
    this.dirty = false;
    try {
      localStorage.setItem(KEY, JSON.stringify(this.d));
    } catch {}
  }
}
