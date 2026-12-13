/**
 * The load/flush wrapper shared by the per-character stores (achievements, scores): one JSON blob in
 * localStorage, written lazily. Storage can be full or blocked (private mode), and play must go on then.
 */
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

  /** a changed record is written on the next flush */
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
