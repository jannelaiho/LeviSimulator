/**
 * The party loop: happy hour and regulars' discounts, a daily drinks tracker with achievements, the
 * intox "sweet spot" fun bonus, DJ announcements, rounds for the house, shot roulette, drinking
 * contests against locals, and the arena gig actions (mosh, crowd-surf, song requests).
 * Plain serialisable state on SimState.party (optional: old saves lack it). No three.js.
 */
import { HAPPY, happyHour, ITEMS } from "./items";
import { noteHand, SIPS } from "./carry";
import { venueStyle } from "./venueStyle"; // (venues)
import { clamp, day, hourOfDay, pick, rand, toast } from "./state";
import type { ItemId, SimState, SimWorld } from "./types";

export type PartyAction = "kippis" | "contest" | "roulette" | "mosh" | "surf" | "request" | "slots"; // (sweepfix) slots: the €1 slot machine

export interface PartyState {
  day: number;
  /** alcoholic drinks today (bought, rounds, contest shots, free DJ shots) */
  today: number;
  shotsToday: number;
  /** venue id -> drinks bought there (regulars get discounts) */
  regular: Record<string, number>;
  /** achievement ids already announced */
  ach: string[];
  contest: { t: number; round: number; opp: string; oppIntox: number; oppTol: number; venue: string } | null;
  /** seconds until the next DJ / bar announcement */
  djT: number;
  sweetDay: number;
  /** render hints */
  surfSeq: number;
  cheerSeq: number;
}

export function partyOf(s: SimState): PartyState {
  if (!s.party) s.party = { day: day(s), today: 0, shotsToday: 0, regular: {}, ach: [], contest: null, djT: 90, sweetDay: 0, surfSeq: 0, cheerSeq: 0 };
  const P = s.party;
  if (P.day !== day(s)) {
    P.day = day(s);
    P.today = 0;
    P.shotsToday = 0;
  }
  return P;
}

const venueOf = (s: SimState, w: SimWorld) => (s.player.venueId ? w.features.venues.find((v) => v.id === s.player.venueId) : undefined);

/** Price at the till: happy hour (bars / clubs 15–18) and regulars' discount. */
export function priceOf(s: SimState, id: ItemId, w: SimWorld): number {
  const def = ITEMS[id];
  if ((def.intox ?? 0) <= 0) return def.price;
  const v = venueOf(s, w);
  let k = 1;
  if (happyHour(v ? venueStyle(v.kind, v.name) : undefined, hourOfDay(s))) k *= HAPPY; // (venues) by establishment style
  const n = v ? (s.party?.regular[v.id] ?? 0) : 0;
  if (n >= 12) k *= 0.8;
  else if (n >= 5) k *= 0.9;
  return Math.max(1, Math.round(def.price * k));
}

/** Intox sweet spot: 40–75 is where the magic happens. */
export function sweet(intox: number): number {
  return intox < 15 ? 0 : intox < 40 ? 0.4 : intox <= 75 ? 1 : 0.35;
}

function award(s: SimState, id: string, text: string, fun = 5): void {
  const P = partyOf(s);
  if (P.ach.includes(id)) return;
  P.ach.push(id);
  s.stats.fun += fun;
  toast(s, `★ ${text}`, "good");
}

/** Count one alcoholic drink (any source) and hand out achievements. */
export function countDrink(s: SimState, shot: boolean, venueId: string | null, venueName?: string): void {
  const P = partyOf(s);
  P.today++;
  if (shot) P.shotsToday++;
  const d = P.day;
  if (venueId) {
    const n = (P.regular[venueId] = (P.regular[venueId] ?? 0) + 1);
    const nm = venueName ?? "this place";
    if (n === 5) award(s, "reg5:" + venueId, `Regular at ${nm}: the bartender learns your name. 10% off from now on.`, 3);
    if (n === 12) award(s, "reg12:" + venueId, `Part of the furniture at ${nm}: they named a stool after you. 20% off.`, 6);
  }
  award(s, "first", "Kippis! First drink of the trip. Lapland approves.", 2);
  if (P.today === 5) award(s, "d5:" + d, "Après Pro: 5 drinks today. Your ski boots are now dancing shoes.");
  if (P.today === 10) award(s, "d10:" + d, "Certified Lapland Legend: 10 drinks in one day! The locals whisper your name.", 20);
  if (P.today === 15) award(s, "d15:" + d, "Liver of Steel (pending review): 15 drinks today. Tomorrow-you has questions.", 10);
  if (P.shotsToday === 5) award(s, "s5:" + d, "Shot o'Clock: 5 shots today. Kippis kippis kippis!", 6);
}

/** After a purchase went through (commands.ts buy()). */
export function onBought(s: SimState, id: ItemId, w: SimWorld): void {
  const def = ITEMS[id];
  if ((def.intox ?? 0) <= 0) return;
  const v = venueOf(s, w);
  countDrink(s, !SIPS[id], v?.id ?? null, v?.name);
  s.stats.fun += (def.fun ?? 0) * sweet(s.stats.intox);
  if (id === "metri") {
    partyOf(s).cheerSeq++;
    countDrink(s, true, null);
  }
}

// ------------------------------------------------------------------ actions

const LOCALS = [
  "Jussi (reindeer herder)",
  "Pirkko (retired ski instructor)",
  "Big Pekka",
  "Tuomas from the lift crew",
  "a silent man called Esa",
  "Hannele from Rovaniemi",
];

export function partyAct(s: SimState, a: PartyAction, w: SimWorld): void {
  const st = s.stats;
  const P = partyOf(s);
  const v = venueOf(s, w);
  const say = (text: string, kind: "info" | "good" | "bad" | "drunk" = "info") => {
    s.venueLine = text;
    toast(s, text, kind);
  };
  switch (a) {
    case "kippis": {
      if (st.money < 40) return say("You reach for your wallet. Your wallet reaches for the exit. (€40 needed)", "bad");
      st.money -= 40;
      st.intox = clamp(st.intox + 6, 0, 100);
      st.fun += 12 + 6 * sweet(st.intox);
      noteHand(s, "drink", "beer");
      P.cheerSeq++;
      countDrink(s, true, v?.id ?? null, v?.name);
      return say(
        pick(s, [
          "You buy a round for the house! The whole bar shouts KIPPIS! A stranger hugs you. You have 14 new best friends.",
          '"A ROUND FOR EVERYONE!" The room erupts. A Finn smiles. Visibly. Historians will write about this.',
          "KIPPIS! Thirty glasses go up. Someone starts a conga line. It's you. You started it.",
        ]),
        "good",
      );
    }
    case "slots": {
      // (sweepfix) the slot machine really takes the euro now; a small payout now and then
      if (st.money < 1) return say("You pat your pockets for a euro. The slot machine waits. It has all night.", "bad");
      st.money -= 1;
      st.fun += 1;
      const r = rand(s);
      if (r < 0.04) {
        st.money += 10;
        st.fun += 4;
        return say("Reindeer, reindeer, REINDEER! The machine coughs up €10 in coins. Everyone in the bar now knows you have €10.", "good");
      }
      if (r < 0.2) {
        st.money += 1;
        return say(
          pick(s, [
            "You feed the slot machine a euro. Three lemons. It pays out a euro. Net result: you are older.",
            "Cherry, cherry, reindeer. So close. The machine spits your euro back out of pity.",
          ]),
        );
      }
      return say(
        pick(s, [
          "You feed the slot machine a euro. The machine plays a fanfare for nobody. You won €0. The fanfare was free.",
          "One euro in. Lemon, bell, moose. The machine thanks you for your donation.",
          "The reels spin. Nothing. The euro is gone. The machine glows smugly.",
        ]),
      );
    }
    case "roulette": {
      if (st.money < 12) return say("Shot roulette costs €12. Your wallet spins and lands on 'no'.", "bad");
      st.money -= 12;
      st.intox = clamp(st.intox + 10, 0, 100);
      countDrink(s, true, v?.id ?? null, v?.name);
      noteHand(s, "drink", "shot");
      const r = rand(s);
      if (r < 1 / 6) {
        st.fun += 12;
        return say("BANG! You got the evil one: chili-salmiakki-fisu. Your face is a sauna. The bar applauds your suffering.", "drunk");
      }
      st.fun += 4 + 3 * sweet(st.intox);
      return say(
        pick(s, [
          "Click... safe! Just kossu. You live to drink another day.",
          "Safe! It was salmari. You stare down the remaining five glasses like a gunslinger.",
          "Safe. The guy next to you got the evil one. He is making a noise like a kettle.",
        ]),
        "drunk",
      );
    }
    case "contest": {
      if (P.contest) return say("You're already in a drinking contest. Focus. Blink less.", "bad");
      if (st.money < 20) return say("The stake is €20. The local looks at your wallet and laughs in Finnish.", "bad");
      st.money -= 20;
      const opp = pick(s, LOCALS);
      P.contest = { t: 1.5, round: 0, opp, oppIntox: 10 + rand(s) * 25, oppTol: 65 + rand(s) * 45, venue: s.player.venueId ?? "" };
      return say(`Drinking contest vs. ${opp}! €20 each in the pot. Kossu shots, alternating, last one on the stool wins. Leaving = forfeit.`, "drunk");
    }
    case "mosh": {
      st.fun += 6 + 8 * sweet(st.intox);
      return say(
        pick(s, [
          "You storm the front and jump with 200 strangers in ski boots. The floor jumps back.",
          "Mosh pit! Someone's elbow, someone's beer, someone's grandma. Pure joy.",
          "You headbang so hard your beanie achieves orbit.",
        ]),
        "good",
      );
    }
    case "surf": {
      if (st.intox < 50) return say("You're too sober to trust 200 strangers with your body. (Needs some liquid courage.)", "bad");
      P.surfSeq++;
      const drop = rand(s) < 0.25 + st.intox * 0.003;
      if (drop) {
        st.fun += 12;
        return say("You crowd-surf majestically for three metres. Then the crowd parts like the Red Sea. The floor is sticky. Legend anyway.", "bad");
      }
      st.fun += 20;
      award(s, "surf", "Crowd Surfer of the Fells: carried by Lapland itself.", 8);
      return say("You crowd-surf all the way to the stage! The singer high-fives you. The bassist tries to steal your beanie.", "good");
    }
    case "request": {
      if (st.money < 20) return say("A song request is a €20 tip. You offer a lint ball. The band declines.", "bad");
      st.money -= 20;
      st.fun += 4;
      return say("You slip the singer €20. She winks: \"This one's next!\" (It was next anyway. Rock'n'roll.)", "good");
    }
  }
}

// ------------------------------------------------------------------ per tick

const DJ_SHOUTS: { text: string; free?: boolean; fun?: number }[] = [
  { text: 'DJ: "SHOTS FOR EVERYONE WEARING SKI BOOTS!" You are wearing ski boots. A shot appears in your hand.', free: true },
  { text: 'Bartender rings the bell: "Next round of kossu is on the birthday boy!" Nobody knows the birthday boy. Kippis!', free: true },
  { text: 'DJ: "Everybody who fell on the slopes today, put your hands UP!" The whole room raises a hand. You raise two.', fun: 3 },
  { text: 'DJ: "Make some noise for the people from Helsinki!" Polite silence. "...and for everyone else!" CHAOS.', fun: 2 },
  { text: 'DJ: "This one goes out to the reindeer! They work so hard!" Someone moos. That\'s not even the right animal.', fun: 2 },
  { text: 'Bartender: "Happy hour! Everything is 30% cheaper and 100% louder!"', fun: 1 },
];

export function tickParty(s: SimState, w: SimWorld, dt: number): void {
  const P = s.party;
  const p = s.player;
  const st = s.stats;
  // sweet-spot fun (only once you've started partying; old saves without party state skip it)
  if (!P) return;
  const sw = sweet(st.intox);
  if (sw > 0) {
    const social = p.mode === "inside" ? 1 : 0.5;
    st.fun += dt * 0.03 * sw * social;
    if (sw === 1 && P.sweetDay !== P.day) {
      P.sweetDay = P.day;
      toast(s, "You've hit the après sweet spot: everything is hilarious and you can almost ski. Fun ×2 from here to about 75%.", "good");
    }
  }

  // DJ / bartender announcements in bars and clubs during après and at night
  const v = p.mode === "inside" ? venueOf(s, w) : undefined;
  if (v && (v.kind === "bar" || v.kind === "club")) {
    const h = hourOfDay(s);
    if ((h >= 15 && h < 18.5) || h >= 21 || h < 3) {
      P.djT -= dt;
      if (P.djT <= 0) {
        P.djT = 110 + rand(s) * 90;
        let sh = pick(s, DJ_SHOUTS);
        if (sh.text.startsWith('Bartender: "Happy') && !(h >= 15 && h < 18)) sh = DJ_SHOUTS[0];
        toast(s, sh.text, "drunk");
        if (sh.free) {
          st.intox = clamp(st.intox + 8, 0, 100);
          st.fun += 3;
          countDrink(s, true, null);
          noteHand(s, "drink", "shot");
        } else st.fun += sh.fun ?? 0;
      }
    }
  }

  // drinking contest
  const c = P.contest;
  if (c) {
    if (p.mode !== "inside" || p.venueId !== c.venue) {
      P.contest = null;
      toast(s, `You left the contest. ${c.opp} wins by forfeit and buys himself a celebratory shot with your €20.`, "bad");
      return;
    }
    c.t -= dt;
    if (c.t > 0) return;
    c.t = 3;
    c.round++;
    st.intox = clamp(st.intox + 8, 0, 100);
    c.oppIntox += 9 + rand(s) * 5;
    countDrink(s, true, null);
    noteHand(s, "drink", "shot");
    const youOut = st.intox >= 80 || (st.intox > 60 && rand(s) < (st.intox - 60) * 0.012);
    const oppOut = c.oppIntox >= c.oppTol;
    if (oppOut && !youOut) {
      P.contest = null;
      st.money += 40;
      st.fun += 15;
      toast(
        s,
        `Round ${c.round}: ${c.opp} slowly slides off the stool, still holding the glass upright. YOU WIN €40! The bar chants your name (badly).`,
        "good",
      );
      award(s, "contest", "Drank a Finn under the table. Officially an honorary local.", 10);
    } else if (youOut) {
      P.contest = null;
      st.fun += 6;
      toast(
        s,
        `Round ${c.round}: the bar starts rotating. You concede by face-planting gently onto the counter. ${c.opp} pockets the €40 and pats your head.`,
        "bad",
      );
    } else {
      const looks = c.oppIntox / c.oppTol;
      const tell =
        looks < 0.5
          ? "doesn't even blink"
          : looks < 0.75
            ? "blinks slowly"
            : looks < 0.9
              ? "is now speaking only in vowels"
              : "is holding the counter like a lifeboat";
      toast(
        s,
        `Round ${c.round}: you and ${c.opp} slam another kossu. ${c.opp} ${tell}. You: ${st.intox < 45 ? "fine" : st.intox < 65 ? "fine-ish" : "seeing two of them"}.`,
        "drunk",
      );
    }
  }
}
