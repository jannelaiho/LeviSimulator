/** Brawl sounds, routed through the shared audio engine so mute / volume settings apply. */
import { audio } from "../audio";

const MAP = { hit: "punch", big: "thump", whoosh: "whoosh", boing: "land" } as const;

/** kind: "hit" thwack, "big" bigger thwack, "whoosh" a miss, "boing" a headbutt / fall. */
export function playFx(kind: "hit" | "big" | "whoosh" | "boing", volume = 0.5): void {
  audio.play(MAP[kind], null, { gain: Math.min(1, volume * 1.6), pitch: kind === "boing" ? 1.4 : 1 });
}
