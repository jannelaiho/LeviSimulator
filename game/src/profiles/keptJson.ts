export function readKept(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "{}");
  } catch {
    return {};
  }
}

/** What the page remembers beside the saves: written once more before another tab takes over, and never after. */
export const pageMemory = {
  old: (): boolean => false,
  writers: new Set<() => void>(),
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
    this.dirty = false;
    try {
      localStorage.setItem(this.storageKey, JSON.stringify(this.d));
    } catch {}
  }
}
