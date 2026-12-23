import { deerPose, deerStunt, fallenDeerPose, type DeerStunt } from "../../npc/beast/deer";
import { REINDEER_COATS } from "../../npc/beast/coats";
import { bendInto } from "../../npc/beast/bend";
import { newBeastPose, type BeastPose } from "../../npc/beast/pose";
import type { BeastShow } from "../beastShow";

const deer =
  (v: number, graze = 0) =>
  (at: number): BeastPose =>
    deerPose(newBeastPose(), { phase: at, v, time: at * 10, seed: 0.3, graze });

const stunt = (v: number, s: (at: number) => Partial<DeerStunt>) => (at: number) => {
  const p = deer(v)(at);
  deerStunt(p, { buck: 0, buckAt: 0, hop: -1, hopH: 0.6, land: 0, turn: 0, ...s(at) });
  return p;
};
const fallen = (flail: number, fold: number) => (at: number) =>
  fallenDeerPose(newBeastPose(), { time: at, seed: 1, flail, head: 0.2, foldF: fold, foldH: fold, slack: !fold && !flail });

export default {
  coats: REINDEER_COATS,
  wears: 3,
  acts: {
    stand: deer(0),
    graze: deer(0, 1),
    rest: (at) => deerPose(newBeastPose(), { phase: 0, v: 0, time: at * 10, seed: 0.3, graze: 0, rest: at }),
    walk: deer(1.4),
    turn: (at) => bendInto(deer(1.4)(at), 1),
    trot: deer(4.5),
    gallop: deer(11),
    buck: stunt(3, (at) => ({ buck: 1, buckAt: at * Math.PI * 2 })),
    hop: stunt(9, (at) => ({ hop: at })),
    tumble: fallen(1, 0),
    lie: fallen(0, 1),
    stun: fallen(0, 0),
  },
} satisfies BeastShow;
