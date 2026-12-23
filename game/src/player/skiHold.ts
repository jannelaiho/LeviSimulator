import type { Command, SimState } from "../sim";
import { canPutAway, canStash, skisAway } from "../sim/skiStash";
import { stashCommand, stashLabel, stashSpot } from "./skiStash";

const packed = (s: SimState): boolean => s.player.mode === "walk" && skisAway(s);
const goesInPack = (s: SimState): boolean => canStash(s) && canPutAway(s) && (packed(s) || !stashSpot(s)?.rack);

export function skisHoldLabel(s: SimState): string | null {
  if (!goesInPack(s)) return stashLabel(s);
  if (packed(s)) return s.stats.board ? "carry snowboard" : "carry skis";
  return s.stats.board ? "put snowboard away" : "put skis away";
}

export function holdSkis(s: SimState, commands: Command[]): void {
  if (!goesInPack(s)) {
    const stash = stashCommand(s);
    if (stash) commands.push(stash);
    return;
  }
  const on = !packed(s);
  if (s.player.mode === "ski") commands.push({ type: "toggleSkis" });
  commands.push({ type: "skiHire", a: "away", on });
}
