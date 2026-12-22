import { makeLook } from "../npc/look";
import { Rng } from "../npc/rng";
import type { RaceSkill, SkiRacer } from "../npc/skiRace";

type Speed = "fast" | "mid" | "slow";

export interface Villager {
  name: string;
  speed: Speed;
  look: number;
  skill: RaceSkill;
  /** falls per kilometre, on average */
  falls: number;
  kid?: boolean;
  board?: boolean;
  plough?: boolean;
  hello: string;
  win: string;
  done: string;
}

const skill = (drag: number, push: number, top: number, amp: number, wave: number, react: number): RaceSkill => ({ drag, push, top, amp, wave, react });

export const VILLAGERS: readonly Villager[] = [
  {
    name: "Rauni, 78",
    speed: "fast",
    look: 11,
    skill: skill(0.0046, 3.4, 26, 1.5, 70, 0.4),
    falls: 0,
    hello: "These skis are older than you.",
    win: "I had soup on the stove.",
    done: "The skis were slow. I wasn't.",
  },
  {
    name: "Jarmo",
    speed: "fast",
    look: 22,
    skill: skill(0.0042, 3.6, 28, 1, 80, 0.2),
    falls: 1.1,
    hello: "New suit. Very aerodynamic.",
    win: "The suit works!",
    done: "The suit was too tight.",
  },
  {
    name: "Seija",
    speed: "mid",
    look: 33,
    skill: skill(0.0052, 3.1, 21, 2.5, 55, 0.6),
    falls: 0.2,
    hello: "I have a twenty minute break. Let's go.",
    win: "Back to work, then.",
    done: "I stopped for the view.",
  },
  {
    name: "Reijo",
    speed: "mid",
    look: 44,
    skill: skill(0.0056, 3.2, 20, 2, 60, 1.4),
    falls: 0.1,
    hello: "Hm.",
    win: "Hm. Well.",
    done: "Hm.",
  },
  {
    name: "Ville",
    speed: "mid",
    look: 55,
    skill: skill(0.005, 2.4, 22, 3.5, 60, 0.8),
    falls: 0.6,
    board: true,
    hello: "Is it downhill the whole way?",
    win: "Wait, was that the finish?",
    done: "Flat bits should be illegal.",
  },
  {
    name: "Aino, 9",
    speed: "mid",
    look: 66,
    skill: skill(0.0058, 3.6, 19, 1, 50, 0.1),
    falls: 0.4,
    kid: true,
    hello: "Loser buys the cocoa!",
    win: "Cocoa! Cocoa! Cocoa!",
    done: "You had longer legs.",
  },
  {
    name: "Pertti",
    speed: "slow",
    look: 77,
    skill: skill(0.0085, 2.8, 16, 4, 45, 1.2),
    falls: 0.8,
    hello: "I only came up for the pancakes.",
    win: "Something must have gone wrong.",
    done: "Still faster than walking.",
  },
  {
    name: "Nigel",
    speed: "slow",
    look: 88,
    skill: skill(0.014, 2.4, 11, 5, 34, 1.8),
    falls: 0.9,
    plough: true,
    hello: "How does one stop on these?",
    win: "I couldn't find the brakes!",
    done: "Lovely scenery. Saw all of it.",
  },
];

const FIELD: readonly Speed[] = ["fast", "mid", "mid", "slow"];
const FALL_FROM_M = 60;
const FALL_CLEAR_M = 60;
const COME_EVERY_S = 0.9;

export interface Entrant {
  readonly who: Villager;
  readonly racer: SkiRacer;
}

function fallsOn(v: Villager, len: number, rng: () => number): number[] {
  const span = len - FALL_FROM_M - FALL_CLEAR_M;
  const out: number[] = [];
  if (span <= 0) return out;
  for (let left = (v.falls * len) / 1000; left > 0; left--) if (rng() < left) out.push(FALL_FROM_M + rng() * span);
  return out.sort((a, b) => a - b);
}

/** one fast, two middling and one slow villager, a different mix each time */
export function drawField(len: number, rng: () => number = Math.random): Entrant[] {
  const left = [...VILLAGERS];
  return FIELD.map((speed, i) => {
    const of = left.filter((v) => v.speed === speed);
    const who = of[Math.floor(rng() * of.length)];
    left.splice(left.indexOf(who), 1);
    return {
      who,
      racer: {
        name: who.name,
        look: makeLook(new Rng(who.look), who.kid ? "kid" : "ski"),
        kid: !!who.kid,
        board: !!who.board,
        plough: !!who.plough,
        skill: who.skill,
        falls: fallsOn(who, len, rng),
        phase: "wait",
        lane: 0,
        wait: i * COME_EVERY_S,
        s: 0,
        line: "",
      },
    };
  });
}
