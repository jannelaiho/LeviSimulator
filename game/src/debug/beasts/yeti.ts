import { newBeastPose, type BeastPose } from "../../npc/beast/pose";
import { solveYeti, YETI_COATS, yetiPose, type YetiMood } from "../../npc/beast/yeti";
import type { BeastShow } from "../beastShow";

const yeti =
  (m: Partial<YetiMood>) =>
  (at: number): BeastPose =>
    yetiPose(newBeastPose(), { phase: at, v: 0, wave: 0, time: at * 10, ahead: 0, right: 0, ...m });

export default {
  coats: YETI_COATS,
  solve: solveYeti,
  acts: {
    sculpted: () => newBeastPose(),
    stand: yeti({}),
    walk: yeti({ v: 1.2 }),
    leave: yeti({ v: 2.2 }),
    bolt: yeti({ v: 6.5 }),
    wave: yeti({ wave: 1 }),
    raise: (at) => yeti({ wave: at })(0),
    uphill: yeti({ v: 1.2, ahead: 0.35 }),
    across: yeti({ right: 0.35 }),
  },
} satisfies BeastShow;
