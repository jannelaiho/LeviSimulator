import { newDogPose, solveDog } from "../../npc/beast/dogSolve";
import { HUSKY_COATS, huskyPose, newDogMood, type DogMood } from "../../npc/beast/husky";
import { bendInto } from "../../npc/beast/bend";
import type { BeastPose } from "../../npc/beast/pose";
import type { BeastShow } from "../beastShow";

const dog =
  (mood: Partial<DogMood>) =>
  (at: number): BeastPose =>
    huskyPose(newDogPose(), { ...newDogMood(), strides: at, time: at * 10, ...mood });

export default {
  coats: HUSKY_COATS,
  wears: 19,
  solve: solveDog,
  acts: {
    stand: dog({}),
    keen: dog({ keen: 1 }),
    trot: dog({ v: 3.2 }),
    tired: dog({ v: 2.6, tired: 1 }),
    lope: dog({ v: 5.4 }),
    gallop: dog({ v: 9 }),
    turn: (at) => bendInto(dog({ v: 5.4 })(at), 1),
    leap: dog({ hype: 1, seed: 0 }),
    howl: dog({ hype: 1, seed: 0.4 }),
    pull: dog({ hype: 1, seed: 0.7 }),
    sit: dog({ sit: 1 }),
    down: dog({ down: 1 }),
    sleep: dog({ curl: 1 }),
  },
} satisfies BeastShow;
