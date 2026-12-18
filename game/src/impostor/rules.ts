import { hash01 } from "../npc/rng";

export const SANTA_COUNT = 4;
export const REACH_M = 2.8;
export const TALK_M = 6;
export const CATCH_FEE = 100;
export const LOOT_FEE = 40;
export const MAX_WRONG = 2;
export const FLEE_S = 3.5;
export const FLEE_SPEED = 7;

/** Which of the SANTA_COUNT Santas is the fake one, from the happening's seed so every client agrees. */
export const impostorOf = (seed: number): number => Math.floor(hash01(seed, 313, 0x5a7) * SANTA_COUNT) % SANTA_COUNT;

export interface Spot {
  x: number;
  z: number;
}

export function layout(seed: number, sq: readonly [number, number], ok: (x: number, z: number) => boolean, gap = 7): Spot[] {
  const out: Spot[] = [];
  const a0 = hash01(seed, 5, 0x5a7) * Math.PI * 2;
  for (let r = 13; r < 40 && out.length < SANTA_COUNT; r += 3)
    for (let k = 0; k < 24 && out.length < SANTA_COUNT; k++) {
      const a = a0 + (k / 24) * Math.PI * 2 + r * 0.31;
      const x = sq[0] + Math.cos(a) * r;
      const z = sq[1] + Math.sin(a) * r;
      if (!ok(x, z) || out.some((p) => Math.hypot(p.x - x, p.z - z) < gap)) continue;
      out.push({ x, z });
    }
  for (let i = out.length; i < SANTA_COUNT; i++) out.push({ x: sq[0] + 12 + i * gap, z: sq[1] + 12 });
  return out;
}

export const REAL_LINES = [
  '"Ho ho ho! Have you been good this year?" The beard holds. The boots shine.',
  '"Ho ho ho! Merry Christmas." A full, round laugh, and not a hand out of place.',
  '"Ho ho ho!" He waves a mitten, and the belly waves a second later.',
  '"Ho ho! Joulupukki is busy, ask the elves." Black boots, straight beard.',
];
export const FAKE_LINES = [
  '"Ho... ho ho?" His voice cracks. His beard hangs loose at his chin, and instead of boots he wears white trainers.',
  '"Ho ho ho!" The beard has slipped down under his chin. Under the red trousers, white trainers.',
];
export const lineFor = (isFake: boolean, i: number): string => (isFake ? FAKE_LINES[i % FAKE_LINES.length] : REAL_LINES[i % REAL_LINES.length]);

export const WRONG_LINES = [
  "😳 That was the real Joulupukki. His beard is real and so are his boots. He is very polite about it, and very hurt.",
  "😳 You accuse a man of fraud on the village square. He turns out to be a retired postman who was Santa in 1988.",
];
export const wrongLine = (n: number): string => WRONG_LINES[n % WRONG_LINES.length];
export const GIVE_UP_LINE = "The fake Santa grins, tips his hat and walks off with the crowd's wallets. Nobody believes you now.";
export const caughtLine = (eur: number): string => `🎅 Gotcha! The beard comes off, and so do three wallets. The owners pay €${eur}.`;

export const caughtPay = (): number => CATCH_FEE + LOOT_FEE;
