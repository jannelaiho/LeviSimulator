import { NICK_MAX } from "./protocol";

/** Whether the room gave this name for what was asked: a taken name gets a number at its end. */
export function grants(asked: string, given: string): boolean {
  if (given === asked) return true;
  const number = /[1-9]\d{0,2}$/.exec(given)?.[0] ?? "";
  for (let k = 1; k <= number.length; k++) if (given === [...asked].slice(0, NICK_MAX - k).join("") + number.slice(-k)) return true;
  return false;
}

/** The names sent to the room and not answered yet, oldest first: the room answers them in order. */
export class NickAsks {
  private asks: { name: string; typed: boolean }[] = [];
  /** The room refused the character's own name, so the others still see the one before. */
  ownRefused = false;

  /** Another character plays: it does not get what was typed for the one before. */
  voidTyped(): void {
    for (const a of this.asks) a.typed = false;
  }

  /** `typed` by the player, so the character is to keep it. */
  ask(name: string, typed: boolean): void {
    this.asks.push({ name, typed });
  }

  /** The name the character keeps from now on, if the player typed it. */
  accepted(given: string): string | null {
    this.ownRefused = false;
    const i = this.asks.findIndex((a) => grants(a.name, given));
    if (i < 0) return null;
    const [a] = this.asks.splice(0, i + 1).slice(-1);
    return a.typed ? a.name : null;
  }

  refused(): void {
    if (this.asks.shift()?.typed === false) this.ownRefused = true;
  }

  /** The connection is gone, and the answers with it: the name to come back with, if the player typed one. */
  lost(): string | null {
    const last = this.asks.at(-1);
    this.asks.length = 0;
    this.ownRefused = false;
    return last?.typed ? last.name : null;
  }
}
