import { CALF_COAT, MOOSE_COAT, moosePose, type MooseMood } from "../../npc/beast/moose";
import { newBeastPose } from "../../npc/beast/pose";
import type { BeastShow } from "../beastShow";

const moose = (mood: (at: number) => Partial<MooseMood>) => (at: number) =>
  moosePose(newBeastPose(), {
    ...{ phase: at, v: 0, time: at * 10, seed: 0, headPitch: 0.1, headYaw: 0, earBack: 0, rear: 0, roll: 0, kicking: false, stamp: 0, kick: -1, stumble: 0 },
    ...mood(at),
  });

export default {
  coats: [MOOSE_COAT, CALF_COAT],
  acts: {
    stand: moose(() => ({ headPitch: -0.1 })),
    graze: moose(() => ({ headPitch: 0.85 })),
    walk: moose(() => ({ v: 1.6 })),
    run: moose(() => ({ v: 8 })),
    angry: moose((at) => ({ headPitch: 0.25, earBack: 1, stamp: at })),
    kick: moose((at) => ({ rear: 0.8, earBack: 1, kick: at })),
    fall: moose(() => ({ roll: 1, kicking: true })),
  },
} satisfies BeastShow;
