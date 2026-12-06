/**
 * (bum) Bumming a cigarette: from an NPC (src/player/bum.ts picks who and shows their answer as a subtitle), from
 * another player (over the quest relay), and the other way round (an NPC outside a bar asks you for one).
 *
 * The outcome is rolled here, from the sim RNG (rand / pick), so it is deterministic per state. The client passes
 * what it knows about the person (role, smoker, how drunk, next to a bar); the sim keeps a per-person cooldown and a
 * short "moocher" counter that decays, so asking the same person twice or everyone in a row goes worse.
 */
import { BURN_S, carryOf, DRAGS } from "./carry";
import { clamp, pick, rand, toast } from "./state";
import type { SimState } from "./types";

export type BumCommand =
  /** ask NPC `who` (a client-side id) for a cigarette */
  | { a: "bum"; who: number; role: string; smoker: boolean; drunk: number; bar: boolean; lit?: boolean } // (bum2) lit: smoking one right now
  /** give one of yours away (to an NPC who asked, or to a player who asked); `player` = the other player's nick */
  | { a: "giveCig"; player?: string }
  /** a player gave you one (over the relay) */
  | { a: "gotCig"; player: string };

export interface BumState {
  /** game time each person (client id) was last asked */
  asked: Record<string, number>;
  /** how many people you asked lately (decays by one every MOOCH_DECAY game minutes) */
  mooch: number;
  moochT: number;
  /** the answer for the client to say as the person's subtitle (seq changes on every answer) */
  seq: number;
  who: number;
  line: string;
  /** true = you got one */
  ok: boolean;
}

/** game minutes before the same person can be asked again without "you again?" */
export const BUM_ASK_AGAIN = 45;
const MOOCH_DECAY = 20;
/** roles that never hand one over (they are asked all the same, and say no in their own way) */
const NEVER: Record<string, string[]> = {
  police: ['"Sir. We are the poliisi. We are not a kiosk."', '"No. And put that lighter away, there are children on this street."'],
  patrol: ["\"I'm on duty. Also I don't smoke. Also: no.\"", '"Ski patrol. We carry bandages, not cigarettes."'],
  bouncer: ['"No." He doesn\'t even look at you.', '"Do I look like a vending machine?" He looks like a wardrobe. A no-smoking wardrobe.'],
};
const GIVE = [
  '"Sure, here." They shake one out of the pack for you.',
  '"Take one. It\'s minus twenty, we have to stick together."',
  '"Here. Don\'t tell my wife."',
];
const GIVE_REMARK = [
  "\"Here. That'll be one beer later.\" You both know it won't.",
  '"Fine. But this is how it starts. Then you\'re out here at 3 a.m. like me."',
  "\"These are menthol. Don't complain, it's free.\"",
];
const LAST = ['They look into the pack. One left. A long sigh. "…Take it. Merry Christmas."', '"My last one." They hand it over like a family heirloom.'];
const REFUSE = [
  '"Buy your own, they\'re eleven euros."',
  '"Sorry, last one." There are clearly six in the pack.',
  '"Nope. Lapland prices, my friend. Every cigarette is a reindeer sausage."',
  "They pretend not to understand English. Then Finnish. Then Swedish.",
];
const AGAIN = [
  '"You again? I gave you one ten minutes ago."',
  '"No. You\'re the one going round asking everybody."',
  '"Didn\'t you just ask me that? Go buy a pack."',
];
const MOOCHER = ['"I saw you asking half the street. No."', '"The shop is right there. Open till late."'];
const NON_SMOKER = [
  '"I don\'t smoke." A pause. "Want some nuuska? No? Fine."',
  '"Don\'t smoke, sorry. I quit. Eleven years, four months."',
  "\"I don't smoke. Do you want a salmiakki instead?\" They don't actually have one.",
];
const PAID = (n: number) => [`"Sure. €${n}." You pay. Capitalism reaches the smoking area.`, `"€${n} and it's yours." Highway robbery. You pay anyway.`];

export function bumOf(s: SimState): BumState {
  const c = carryOf(s);
  return (c.bum ??= { asked: {}, mooch: 0, moochT: s.time, seq: 0, who: -1, line: "", ok: false });
}

function answer(s: SimState, b: BumState, who: number, line: string, ok: boolean): void {
  b.seq++;
  b.who = who;
  b.line = line;
  b.ok = ok;
}

/** a cigarette for you: lit straight away (they light it for you) when your hands are free, else into the pack */
function receive(s: SimState): void {
  const c = carryOf(s);
  if (!c.smoke && !c.hand && s.player.mode !== "inside") {
    c.smoke = { drags: DRAGS, burn: BURN_S };
    c.litSeq++;
    c.dragT = 0;
  } else c.cigs++;
}

export function applyBumCommand(s: SimState, cmd: BumCommand): void {
  const c = carryOf(s);
  const b = bumOf(s);
  const st = s.stats;
  // the moocher counter decays with game time
  const steps = Math.floor((s.time - b.moochT) / MOOCH_DECAY);
  if (steps > 0) {
    b.mooch = Math.max(0, b.mooch - steps);
    b.moochT += steps * MOOCH_DECAY;
  }
  if (b.mooch <= 0) b.moochT = s.time;
  switch (cmd.a) {
    case "bum": {
      if (!Number.isFinite(cmd.who) || cmd.role === "kid" || s.player.mode === "inside") return;
      const key = String(cmd.who);
      for (const k in b.asked) if (s.time - b.asked[k] > BUM_ASK_AGAIN * 2) delete b.asked[k];
      const last = b.asked[key];
      b.asked[key] = s.time;
      b.mooch++;
      if (NEVER[cmd.role]) return answer(s, b, cmd.who, pick(s, NEVER[cmd.role]), false);
      if (last !== undefined && s.time - last < BUM_ASK_AGAIN) return answer(s, b, cmd.who, pick(s, AGAIN), false);
      const drunk = clamp(cmd.drunk || 0, 0, 1);
      const r = rand(s);
      if (!cmd.smoker) {
        // non-smokers: now and then someone has an emergency pack
        if (r < 0.12 + drunk * 0.15 - (b.mooch - 1) * 0.05) {
          receive(s);
          return answer(s, b, cmd.who, '"I don\'t smoke… but I keep a pack for emergencies. This is an emergency."', true);
        }
        return answer(s, b, cmd.who, pick(s, NON_SMOKER), false);
      }
      if (b.mooch >= 4 && r < 0.6) return answer(s, b, cmd.who, pick(s, MOOCHER), false);
      const give = clamp(0.62 + drunk * 0.3 + (cmd.bar ? 0.05 : 0) + (cmd.lit ? 0.12 : 0) - Math.max(0, b.mooch - 2) * 0.12, 0.1, 0.95); // (bum2) lit: the pack is already out
      if (r < give) {
        const k = rand(s);
        if (k < 0.15 && drunk < 0.5) {
          // a price, €1–2 (sober smokers only)
          const n = 1 + Math.floor(rand(s) * 2);
          if (st.money < n) return answer(s, b, cmd.who, `"€${n}." You turn out your pockets. "Then no."`, false);
          st.money -= n;
          receive(s);
          return answer(s, b, cmd.who, pick(s, PAID(n)), true);
        }
        receive(s);
        // (bum2) smoking one already: they light yours off theirs
        if (cmd.lit && carryOf(s).smoke && k < 0.45)
          return answer(
            s,
            b,
            cmd.who,
            pick(s, [
              "They hand you one and hold out their own: you light yours off the glowing tip. Very film noir.",
              '"Here." They light yours off theirs, tip to tip. Instant smoking-area friends.',
            ]),
            true,
          );
        if (k < 0.27) return answer(s, b, cmd.who, pick(s, LAST), true);
        if (k < 0.5) return answer(s, b, cmd.who, pick(s, GIVE_REMARK), true);
        return answer(s, b, cmd.who, drunk > 0.5 ? '"Take TWO! No, take one, I need the other. Love you, man."' : pick(s, GIVE), true);
      }
      return answer(s, b, cmd.who, pick(s, REFUSE), false);
    }
    case "giveCig": {
      if (c.cigs <= 0) return;
      c.cigs--;
      st.fun += 2; // the smoking-area friendship
      if (cmd.player) toast(s, `You give ${cmd.player} a cigarette. ${c.cigs} left.`, "good");
      return;
    }
    case "gotCig": {
      receive(s);
      toast(s, `${cmd.player} gives you a cigarette.${c.smoke ? " Already lit, even." : ""}`, "good");
      return;
    }
  }
}
