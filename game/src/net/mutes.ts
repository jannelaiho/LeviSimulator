const KEY = "levi.mutes";
/** before one list for the whole device, each character had its own, and only for voices */
const OLD_PREFIX = "levi.voice.mutes.";
const KEEP_MAX = 200;

/** One-sided messages of a quest that speak to the player: a muted player's never arrive. Everything else keeps the shared village in step. */
const PERSONAL: Readonly<Record<string, string>> = { give: "open", achv: "mark", daily: "mark" };

export const isPersonalQuest = (qid: string, op: string): boolean => Object.hasOwn(PERSONAL, qid) && PERSONAL[qid] === op;

function readNames(raw: string | null): string[] {
  try {
    const v: unknown = JSON.parse(raw ?? "[]");
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x !== "").map((x) => x.toLowerCase()) : [];
  } catch {
    return [];
  }
}

function load(): Set<string> {
  const out = new Set<string>();
  try {
    for (const n of readNames(localStorage.getItem(KEY))) out.add(n);
    const old: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k?.startsWith(OLD_PREFIX)) old.push(k);
    }
    if (!old.length) return out;
    for (const k of old) for (const n of readNames(localStorage.getItem(k))) out.add(n);
    localStorage.setItem(KEY, JSON.stringify([...out]));
    for (const k of old) localStorage.removeItem(k);
  } catch {}
  return out;
}

/** The players this device wants nothing from. By name, since the server gives players no lasting id; a new name in the same visit does not help them. */
export class Mutes {
  private readonly named = load();
  private readonly renamed = new Map<number, string>();

  hasName(nick: string): boolean {
    return this.named.has(nick.toLowerCase());
  }

  has(id: number, nick: string): boolean {
    return this.renamed.has(id) || this.hasName(nick);
  }

  get names(): string[] {
    return [...this.named].sort((a, b) => a.localeCompare(b));
  }

  set(nick: string, on: boolean, id = 0): void {
    const n = nick.toLowerCase();
    this.named.delete(n);
    if (on) this.named.add(n);
    else {
      const first = this.renamed.get(id);
      if (first !== undefined) this.named.delete(first);
      this.renamed.delete(id);
      for (const [who, name] of this.renamed) if (name === n) this.renamed.delete(who);
    }
    for (const old of this.named) {
      if (this.named.size <= KEEP_MAX) break;
      this.named.delete(old);
    }
    try {
      localStorage.setItem(KEY, JSON.stringify([...this.named]));
    } catch {}
  }

  /** The player `id` was called `from` until now. */
  rename(id: number, from: string): void {
    if (!this.renamed.has(id) && this.hasName(from)) this.renamed.set(id, from.toLowerCase());
  }

  forget(id: number): void {
    this.renamed.delete(id);
  }
}
