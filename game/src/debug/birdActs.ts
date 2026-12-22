import type { AnimalKind } from "../npc/forestLife";
import type { BirdState } from "../npc/beast/birdPose";
import { newBeastPose, type BeastPose } from "../npc/beast/pose";
import type { BeastShow } from "./beastShow";

const TAU = Math.PI * 2;
/** The states every bird has in the forest, for `/gallery.html?set=beasts`. `at` runs 0..1 through each. */
export function birdActs(
  kind: AnimalKind,
  pose: (p: BeastPose, a: BirdState, t: number) => void,
  rate: number,
  perched = false,
): Pick<BeastShow, "acts" | "rolls"> {
  const act = (more: (at: number) => Partial<BirdState> & { time?: number }) => (at: number) => {
    const m = more(at);
    const a: BirdState = {
      ...{ kind, state: "ground", st: 1, v: 0, vy: 0, alt: 0, phase: 0, seed: 0, flap: 0, pitch: 0, roll: 0 },
      ...{ tx: 0, tz: 0, x: 0, z: 0, wings: 0, beat: 0 },
      ...m,
    };
    const p = newBeastPose();
    pose(p, a, m.time ?? 0);
    return p;
  };
  const beat = (at: number) => ({ time: (at * TAU) / rate, state: "fly", alt: 5, flap: 1, v: 9 });
  return {
    acts: {
      open: () => newBeastPose(),
      stand: act((at) => ({ time: at * 20, state: perched ? "perch" : "ground" })),
      walk: act((at) => ({ phase: at * TAU, v: 0.35, time: 1 })),
      hop: act((at) => ({ tx: at * 0.32 + 0.16 })),
      peck: act((at) => ({ pitch: -0.5, time: at, state: "feed" })),
      fly: act((at) => ({ ...beat(at), wings: 1, beat: 1 })),
      glide: act(() => ({ ...beat(0), wings: 1 })),
      fold: act((at) => ({ ...beat(0), wings: at, state: "fly", alt: 0.1 })),
      land: act((at) => ({ ...beat(at), state: "glide", alt: 0.1, vy: -1, wings: 1, beat: 0.6 })),
      dead: act(() => ({ state: "dead", roll: 1.45 })),
    },
    rolls: { dead: 1.45 },
  };
}
