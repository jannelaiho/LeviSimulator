import { KeptJson, readKept } from "../profiles/keptJson";
import { cleanChar, type CharAch } from "./engine";

const KEY = "levisim.achv.v1";

interface Data {
  v: 1;
  chars: Record<string, CharAch>;
}

export class AchStore extends KeptJson<Data> {
  constructor() {
    const d = readKept(KEY) as Partial<Data>;
    super(KEY, { v: 1, chars: d.chars && typeof d.chars === "object" ? d.chars : {} });
  }

  has(char: string): boolean {
    return !!this.d.chars[char];
  }

  of(char: string): CharAch {
    const c = this.d.chars[char];
    if (c && c.v === 1 && c.m && c.got) return c;
    return (this.d.chars[char] = cleanChar(c));
  }

  get stored(): boolean {
    try {
      return localStorage.getItem(KEY) !== null;
    } catch {
      return false;
    }
  }

  peek(char: string): CharAch | undefined {
    return this.d.chars[char];
  }

  put(char: string, c: CharAch): void {
    this.d.chars[char] = c;
    this.dirty = true;
    this.flush();
  }

  keepOnly(ids: readonly string[]): void {
    for (const id of Object.keys(this.d.chars)) if (!ids.includes(id)) delete this.d.chars[id], (this.dirty = true);
  }
}
