export interface PerPisteRules<T> {
  key: string;
  read: (raw: string) => Record<string, T>;
  text: (all: Record<string, T>) => string;
  max?: number;
  /** Whether this tab's value stays when another tab has stored one for the same piste. */
  beats?: (mine: T, theirs: T) => boolean;
  onBeaten?: (id: string) => void;
}

/** One block that every tab writes, so a tab puts in only what it changed. */
export class PerPiste<T> {
  private all: Record<string, T> = {};
  private readonly changed = new Set<string>();
  private seen: string | null = null;

  constructor(private readonly rules: PerPisteRules<T>) {
    this.refresh();
  }

  get(id: string): T | undefined {
    return this.all[id];
  }

  entries(): Record<string, T> {
    return this.all;
  }

  /** Takes in what other tabs stored since the last look. */
  refresh(): void {
    let raw: string | null;
    try {
      raw = localStorage.getItem(this.rules.key);
    } catch {
      return;
    }
    if (raw === null || raw === this.seen) return;
    this.seen = raw;
    const next = this.rules.read(raw);
    for (const id of this.changed) {
      const mine = this.all[id];
      const theirs = next[id];
      if (mine !== undefined && theirs !== undefined && this.rules.beats && !this.rules.beats(mine, theirs)) {
        this.changed.delete(id);
        this.rules.onBeaten?.(id);
        continue;
      }
      delete next[id];
      if (mine !== undefined) next[id] = mine;
    }
    this.all = next;
  }

  /** The value stays unwritten until `write`; undefined removes it. */
  set(id: string, v: T | undefined): void {
    delete this.all[id];
    if (v !== undefined) this.all[id] = v;
    this.changed.add(id);
  }

  forget(id: string): void {
    this.changed.delete(id);
    this.seen = null;
  }

  write(): boolean {
    this.refresh();
    // the oldest-saved goes first, which is the first key of the object
    const ids = Object.keys(this.all);
    for (const id of ids.slice(0, Math.max(0, ids.length - (this.rules.max ?? Infinity)))) delete this.all[id];
    const raw = this.rules.text(this.all);
    try {
      localStorage.setItem(this.rules.key, raw);
    } catch (e) {
      console.warn("ghost: could not save", this.rules.key, e);
      return false;
    }
    this.seen = raw;
    this.changed.clear();
    return true;
  }
}
