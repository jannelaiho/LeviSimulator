/** Brawl sounds, routed through the shared audio engine so mute / volume settings apply. */
import { audio } from "../audio";

const MAP = { hit: "punch", big: "thump", whoosh: "whoosh", boing: "thump" } as const;

/** kind: "hit" punch, "big" heavy hit, "whoosh" a miss, "boing" a headbutt / body hitting the ground (a dull thud). */
export function playFx(kind: "hit" | "big" | "whoosh" | "boing", volume = 0.5): void {
  audio.play(MAP[kind], null, { gain: Math.min(1, volume * 1.6), pitch: kind === "boing" ? 0.8 : 1 });
}
