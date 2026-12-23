import { KeptChars, keptChars, readKept } from "../profiles/keptJson";
import { cleanChar, type CharAch } from "./engine";

const KEY = "levisim.achv.v1";

interface Data {
  v: 1;
  chars: Record<string, CharAch>;
}

export class AchStore extends KeptChars<CharAch, Data> {
  constructor() {
    super(KEY, { v: 1, chars: keptChars(readKept(KEY)) ?? {} });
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
    return this.latest(char);
  }

  put(char: string, c: CharAch): void {
    this.bringIn(char, () => (this.d.chars[char] = c));
  }
}
