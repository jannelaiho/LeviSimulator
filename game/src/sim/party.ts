import { HAPPY, happyHour, ITEMS } from "./items";
import { noteHand, SIPS } from "./carry";
import { venueStyle } from "./venueStyle";
import { clamp, day, hourOfDay, pick, rand, toast } from "./state";
import type { ItemId, SimState, SimWorld, Toast } from "./types";
import { staffPriceIn } from "../legend/staff";
import type { PartyAction, PartyState } from "./partyTypes";
export type { PartyAction, PartyState } from "./partyTypes";

export const ROUND_PRICE = 40;
export const SONG_TIP = 20;

export function partyOf(s: SimState): PartyState {
  if (!s.party) s.party = { day: day(s), today: 0, shotsToday: 0, regular: {}, ach: [], contest: null, djT: 90, sweetDay: 0, surfSeq: 0, cheerSeq: 0 };
  const P = s.party;
  if (P.day !== day(s)) {
    P.day = day(s);
    P.today = 0;
    P.shotsToday = 0;
    delete P.armWon;
  }
  return P;
}

const ARM_BETS_A_DAY = 3;
export const armBetsLeft = (s: SimState): number => Math.max(0, ARM_BETS_A_DAY - (partyOf(s).armWon ?? 0));

const venueOf = (s: SimState, w: SimWorld) => (s.player.venueId ? w.features.venues.find((v) => v.id === s.player.venueId) : undefined);

export function priceOf(s: SimState, id: ItemId, w: SimWorld): number {
  const def = ITEMS[id];
  if ((def.intox ?? 0) <= 0) return def.price;
  const v = venueOf(s, w);
  let k = 1;
  if (happyHour(v ? venueStyle(v.kind, v.name) : undefined, hourOfDay(s))) k *= HAPPY;
  const n = v ? (s.party?.regular[v.id] ?? 0) : 0;
  if (n >= 12) k *= 0.8;
  else if (n >= 5) k *= 0.9;
  k *= staffPriceIn(s, v?.id);
  return Math.max(1, Math.round(def.price * k));
}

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

function contestToast(s: SimState, text: string, kind: Toast["kind"]): void {
  s.events.push({ text, kind, series: "contest" });
}

export function countDrink(s: SimState, shot: boolean, venueId: string | null, venueName?: string): void {
  const P = partyOf(s);
  P.today++;
  if (shot) P.shotsToday++;
  const d = P.day;
  if (venueId) {
    const n = (P.regular[venueId] = (P.regular[venueId] ?? 0) + 1);
    const nm = venueName ?? "this place";
    if (n === 5) award(s, "reg5:" + venueId, `Regular at ${nm}: 10% off from now on.`, 3);
    if (n === 12) award(s, "reg12:" + venueId, `Part of the furniture at ${nm}: they named a stool after you. 20% off.`, 6);
  }
  award(s, "first", "Kippis! First drink of the trip.", 2);
  if (P.today === 5) award(s, "d5:" + d, "Après Pro: 5 drinks today.");
  if (P.today === 10) award(s, "d10:" + d, "Certified Lapland Legend: 10 drinks in one day!", 20);
  if (P.today === 15) award(s, "d15:" + d, "Liver of Steel (pending review): 15 drinks today. Tomorrow-you has questions.", 10);
  if (P.shotsToday === 5) award(s, "s5:" + d, "Shot o'Clock: 5 shots today.", 6);
}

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

const LOCALS = ["Jussi (reindeer herder)", "Pirkko (retired ski instructor)", "Big Pekka", "Tuomas from the lift crew", "Silent Esa", "Hannele from Rovaniemi"];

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
      if (st.money < ROUND_PRICE) return say(`A round is €${ROUND_PRICE}. Your wallet reaches for the exit.`, "bad");
      st.money -= ROUND_PRICE;
      st.intox = clamp(st.intox + 6, 0, 100);
      st.fun += 12 + 6 * sweet(st.intox);
      noteHand(s, "drink", "beer");
      P.cheerSeq++;
      countDrink(s, true, v?.id ?? null, v?.name);
      return say(
        pick(s, [
          "The whole bar shouts KIPPIS! You have 14 new best friends.",
          "A Finn smiles. Visibly. Historians will write about this.",
          "KIPPIS! Someone starts a conga line. It's you.",
        ]),
        "good",
      );
    }
    case "slots": {
      if (st.money < 1) return say("No euro. The slot machine waits. It has all night.", "bad");
      st.money -= 1;
      st.fun += 1;
      const r = rand(s);
      if (r < 0.04) {
        st.money += 10;
        st.fun += 4;
        return say("Reindeer, reindeer, REINDEER! €10. Everyone in the bar now knows you have €10.", "good");
      }
      if (r < 0.2) {
        st.money += 1;
        return say(pick(s, ["Three lemons: a euro. Net result: you are older.", "Cherry, cherry, reindeer. You get your euro back out of pity."]));
      }
      return say(
        pick(s, ["You won €0. The fanfare was free.", "Lemon, bell, moose. The machine thanks you for your donation.", "Nothing. The machine glows smugly."]),
      );
    }
    case "roulette": {
      if (st.money < 12) return say("Shot roulette costs €12. Your wallet lands on 'no'.", "bad");
      st.money -= 12;
      st.intox = clamp(st.intox + 10, 0, 100);
      countDrink(s, true, v?.id ?? null, v?.name);
      noteHand(s, "drink", "shot");
      const r = rand(s);
      if (r < 1 / 6) {
        st.fun += 12;
        return say("The evil one: chilli-salmiakki-fisu. The bar applauds your suffering.", "drunk");
      }
      st.fun += 4 + 3 * sweet(st.intox);
      return say(pick(s, ["Safe! Just kossu.", "Safe! It was salmari.", "Safe. The guy next to you is making a noise like a kettle."]), "drunk");
    }
    case "contest": {
      if (P.contest) return say("You're already in a drinking contest. Focus.", "bad");
      if (st.money < 20) return say("The stake is €20.", "bad");
      st.money -= 20;
      const opp = pick(s, LOCALS);
      P.contest = { t: 1.5, round: 0, opp, oppIntox: 10 + rand(s) * 25, oppTol: 65 + rand(s) * 45, venue: s.player.venueId ?? "" };
      return say(`You vs. ${opp}, €20 each. Last one on the stool wins. Leaving = forfeit.`, "drunk");
    }
    case "mosh": {
      st.fun += 6 + 8 * sweet(st.intox);
      return say(
        pick(s, [
          "200 strangers jump in ski boots. The floor jumps back.",
          "Someone's elbow, someone's beer, someone's grandma. Pure joy.",
          "You headbang so hard your beanie achieves orbit.",
        ]),
        "good",
      );
    }
    case "surf": {
      if (st.intox < 50) return say("You're too sober to trust 200 strangers with your body.", "bad");
      P.surfSeq++;
      const drop = rand(s) < 0.25 + st.intox * 0.003;
      if (drop) {
        st.fun += 12;
        return say("Three majestic metres. Then the crowd parts like the Red Sea.", "bad");
      }
      st.fun += 20;
      award(s, "surf", "Crowd Surfer of the Fells", 8);
      return say("All the way to the stage! The singer high-fives you.", "good");
    }
    case "request": {
      if (st.money < SONG_TIP) return say("A song request is a €20 tip. The band declines your lint ball.", "bad");
      st.money -= SONG_TIP;
      st.fun += 4;
      return say('The singer winks: "This one\'s next!" (It was next anyway.)', "good");
    }
  }
}

const DJ_SHOUTS: { text: string; free?: boolean; fun?: number }[] = [
  { text: 'DJ: "SHOTS FOR EVERYONE WEARING SKI BOOTS!" You are wearing ski boots.', free: true },
  { text: 'Bartender: "Kossu is on the birthday boy!" Nobody knows the birthday boy.', free: true },
  { text: 'DJ: "Hands UP if you fell on the slopes today!" You raise two.', fun: 3 },
  { text: 'DJ: "Make some noise for the people from Helsinki!" Polite silence.', fun: 2 },
  { text: 'DJ: "This one goes out to the reindeer!" Someone moos.', fun: 2 },
  { text: 'Bartender: "Happy hour! 30% cheaper, 100% louder!"', fun: 1 },
];

export function tickParty(s: SimState, w: SimWorld, dt: number): void {
  const P = s.party;
  const p = s.player;
  const st = s.stats;
  if (!P) return;
  const sw = sweet(st.intox);
  if (sw > 0) {
    const social = p.mode === "inside" ? 1 : 0.5;
    st.fun += dt * 0.03 * sw * social;
    if (sw === 1 && P.sweetDay !== P.day) {
      P.sweetDay = P.day;
      toast(s, "The après sweet spot: fun ×2 until about 75%.", "good");
    }
  }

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

  const c = P.contest;
  if (c) {
    if (p.mode !== "inside" || p.venueId !== c.venue) {
      P.contest = null;
      contestToast(s, `You left the contest. ${c.opp} keeps your €20.`, "bad");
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
      contestToast(s, `Round ${c.round}: ${c.opp} slides off the stool, still holding the glass upright. YOU WIN €40!`, "good");
      award(s, "contest", "Drank a Finn under the table", 10);
    } else if (youOut) {
      P.contest = null;
      st.fun += 6;
      contestToast(s, `Round ${c.round}: the bar starts rotating. ${c.opp} pockets the €40 and pats your head.`, "bad");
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
      contestToast(s, `Round ${c.round}: ${c.opp} ${tell}. You: ${st.intox < 45 ? "fine" : st.intox < 65 ? "fine-ish" : "seeing two of them"}.`, "drunk");
    }
  }
}
