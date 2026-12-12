/**
 * What the achievements remember in this browser (localStorage "levisim.achv.v1"), per character id
 * (src/profiles), like the leaderboards' store (src/scores/store.ts):
 * metrics, tiers earned, unclaimed rewards, outfits handed over. Travels with the character's codes and backup
 * through Profiles.carry ("achv").
 */
import { cleanChar, type CharAch } from "./engine";

const KEY = "levisim.achv.v1";

interface Data {
  v: 1;
  chars: Record<string, CharAch>;
}

export class AchStore {
  private d: Data;
  private dirty = false;

  constructor() {
    let d: Partial<Data> = {};
    try {
      d = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Data>;
    } catch {}
    this.d = { v: 1, chars: d.chars && typeof d.chars === "object" ? d.chars : {} };
    addEventListener("pagehide", () => this.flush());
  }

  has(char: string): boolean {
    return !!this.d.chars[char];
  }

  of(char: string): CharAch {
    const c = this.d.chars[char];
    if (c && c.v === 1 && c.m && c.got) return c;
    return (this.d.chars[char] = cleanChar(c));
  }

  /** what is kept for the character, without making a fresh record */
  peek(char: string): CharAch | undefined {
    return this.d.chars[char];
  }

  /** a restored character's record, replacing this one's */
  put(char: string, c: CharAch): void {
    this.d.chars[char] = c;
    this.dirty = true;
    this.flush();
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
