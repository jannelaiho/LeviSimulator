export function readKept(key: string): unknown {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "{}");
  } catch {
    return {};
  }
}

export class KeptJson<D> {
  protected dirty = false;

  constructor(
    private readonly storageKey: string,
    protected d: D,
  ) {
    addEventListener("pagehide", () => this.flush());
  }

  touch(): void {
    this.dirty = true;
  }

  flush(force = false): void {
    if (!this.dirty && !force) return;
    this.dirty = false;
    try {
      localStorage.setItem(this.storageKey, JSON.stringify(this.d));
    } catch {}
  }
}
