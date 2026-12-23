export function readKept(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "{}");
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

export class KeptJson<D> {
  protected dirty = false;

  constructor(
    private readonly storageKey: string,
    protected d: D,
  ) {
    addEventListener("pagehide", () => this.flush());
    pageMemory.writers.add(() => this.flush());
  }

  touch(): void {
    this.dirty = true;
  }

  flush(force = false): void {
    if ((!this.dirty && !force) || pageMemory.old()) return;
    this.write();
  }

  /** What comes with an imported character is new even on an old page: it goes on top of what the other tabs wrote. */
  protected bringIn(change: () => void): void {
    if (pageMemory.old()) this.d = { ...this.d, ...(readKept(this.storageKey) as Partial<D> | null) };
    change();
    this.write();
  }

  private write(): void {
    this.dirty = false;
    try {
      localStorage.setItem(this.storageKey, JSON.stringify(this.d));
    } catch {}
  }
}
