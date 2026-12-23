export function readKept(key: string): object {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(key) ?? "{}");
    return kept && typeof kept === "object" ? kept : {};
  } catch {
    return {};
  }
}

/** What the page remembers beside the saves: written when a trip ends, and never once another tab has played on. */
export const pageMemory = {
  old: (): boolean => false,
  writers: new Set<() => void>(),
  write(): void {
    for (const write of pageMemory.writers) {
      try {
        write();
      } catch (e) {
        console.warn("[profiles] a store could not be written", e);
      }
    }
  },
};

interface PerChar<C> {
  chars: Record<string, C>;
}

export function keptChars<C>(kept: object): Record<string, C> | null {
  const { chars } = kept as Partial<PerChar<C>>;
  return chars && typeof chars === "object" && !Array.isArray(chars) ? chars : null;
}

/** All characters lie in one block that every tab writes, so a tab puts in only those it changed. */
export class KeptChars<C, D extends PerChar<C>> {
  private readonly changed = new Set<string>();
  private readonly gone = new Set<string>();
  private refused = false;

  constructor(
    private readonly storageKey: string,
    protected d: D,
  ) {
    addEventListener("pagehide", () => this.flush());
    pageMemory.writers.add(() => this.flush());
  }

  touch(char: string): void {
    this.changed.add(char);
  }

  flush(): void {
    if ((this.changed.size || this.gone.size) && !pageMemory.old()) this.write();
  }

  keepOnly(ids: readonly string[]): void {
    for (const id of Object.keys(this.d.chars)) if (!ids.includes(id)) delete this.d.chars[id], this.gone.add(id);
  }

  /** What comes with an imported character is new even on an old page, whose own changes are not. */
  protected bringIn(char: string, change: () => void): void {
    if (pageMemory.old()) {
      this.changed.clear();
      this.d = { ...this.d, ...readKept(this.storageKey) };
    }
    change();
    this.touch(char);
    this.write();
  }

  /** Another tab may have played that character since this page read it. */
  protected latest(char: string): C | undefined {
    const here = this.d.chars[char];
    return this.changed.has(char) ? here : (keptChars<C>(readKept(this.storageKey))?.[char] ?? here);
  }

  protected join(_kept: Partial<D>): void {}

  protected write(): void {
    const kept = readKept(this.storageKey) as Partial<D>;
    this.join(kept);
    const chars = { ...(keptChars<C>(kept) ?? this.d.chars) };
    for (const id of this.gone) delete chars[id];
    for (const id of this.changed) chars[id] = this.d.chars[id];
    try {
      localStorage.setItem(this.storageKey, JSON.stringify({ ...this.d, chars }));
      this.changed.clear();
      this.gone.clear();
      this.refused = false;
    } catch (e) {
      if (!this.refused) console.warn("[profiles] could not save", this.storageKey, e);
      this.refused = true;
    }
  }
}
