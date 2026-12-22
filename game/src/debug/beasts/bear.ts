import { BEAR_COAT, bearPose, type BearMood } from "../../npc/beast/bear";
import { newBeastPose } from "../../npc/beast/pose";
import type { BeastShow } from "../beastShow";

const bear = (mood: (at: number) => Partial<BearMood>) => (at: number) =>
  bearPose(newBeastPose(), {
    ...{ phase: at, v: 0, time: at * 10, seed: 0, headPitch: 0, headYaw: 0, rear: 0, sit: 0, roll: 0, kicking: false, swipe: -1 },
    ...mood(at),
  });

export default {
  coats: [BEAR_COAT],
  acts: {
    stand: bear(() => ({})),
    walk: bear(() => ({ v: 1.3 })),
    run: bear(() => ({ v: 9 })),
    sniff: bear(() => ({ headPitch: 0.75 })),
    sit: bear(() => ({ sit: 1 })),
    rear: bear(() => ({ rear: 1 })),
    swipe: bear((at) => ({ rear: 0.55, swipe: at })),
    fall: bear(() => ({ roll: 1, kicking: true })),
  },
} satisfies BeastShow;
