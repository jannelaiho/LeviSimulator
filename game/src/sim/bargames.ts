import { clamp, pick, toast, skipTime } from "./state";
import { partyOf } from "./party";
import type { SimState } from "./types";
import type { BarGameCommand } from "./bargamesTypes";
export type { BarGameCommand } from "./bargamesTypes";

const DARTS_WIN = [
  "{vs} shakes your hand without a word. In Finland that's a standing ovation.",
  '{vs} pays up. "Beginner\'s luck." That is the third time tonight.',
  "Game shot! {vs} stares at the board as if it owed somebody money. It does: you.",
];
const DARTS_LOSE = [
  '{vs} checks out and pockets the bet. "Again?" It is not a question, it\'s a business plan.',
  '{vs} wins. "The board leans a bit to the left." Kindly meant. It doesn\'t.',
  "Game to {vs}, who has been practising since the Winter War.",
];
const DARTS_QUIT = ["You hand the darts back mid-game. {vs} nods. Respect for knowing your limits, or something."];
const DARTS_PRACTICE = ["{n} points of practice. The wall around the board has been practising too.", "Practice over: {n} points. The board survived. Mostly."];
const ARM_WIN = [
  'His hand hits the table. {vs} flexes his fingers: "Hm." That\'s a whole compliment.',
  "You win! {vs} orders you a beer with his other, still-working arm.",
  'Down he goes. {vs}: "I let you win." He did not let you win.',
];
const ARM_LOSE = [
  'Your knuckles kiss the table. {vs}: "Good try. For a tourist."',
  "{vs} wins without spilling his beer. He was holding it in the other hand the whole time.",
  'Slam. {vs} wipes the table where your hand was. "Next."',
];
const ARM_SPRAIN = ['Slam! Something in your wrist goes "pling". {vs}: "Snow on it. Snow fixes everything."'];
const ARM_QUIT = ['You let go. {vs} shrugs: "Smart. My cousin tried to finish once. He writes left-handed now."'];
const FRIEND_WIN = [
  "{vs}'s knuckles hit the wood. The local nods once. In here that is a trophy.",
  "You put {vs} down. The referee checks the table for cracks first, then {vs}.",
];
const FRIEND_LOSE = ["{vs} puts your hand on the table. You were just resting it there. Sure.", "Down you go. {vs} is already telling the whole bar."];
const FRIEND_QUIT = ['You let go. {vs} wins. The referee: "Wise. You need that hand for the ski poles."'];

function line(s: SimState, arr: string[], c: BarGameCommand): string {
  return pick(s, arr)
    .replace(/\{vs\}/g, c.vs || "The local")
    .replace(/\{n\}/g, String(Math.round(c.n ?? 0)));
}

export function applyBarGameCommand(s: SimState, c: BarGameCommand): void {
  if (!c.friend && (s.player.mode !== "inside" || !s.interior)) return;
  const st = s.stats;
  const bet = clamp(Math.round(c.bet || 0), 0, Math.min(20, Math.max(0, Math.floor(st.money))));
  if (c.game === "darts") {
    skipTime(s, c.outcome === "practice" ? 4 : 8);
    st.energy = clamp(st.energy - 2, 0, 100);
    if (c.outcome === "practice") {
      st.fun += clamp((c.n ?? 0) / 60, 0, 4);
      return say(s, line(s, DARTS_PRACTICE, c), "info");
    }
    if (c.outcome === "win") {
      st.money += bet;
      st.fun += 10 + bet * 0.3;
      return say(s, line(s, DARTS_WIN, c) + (bet ? ` (+€${bet})` : ""), "good");
    }
    st.money -= bet;
    if (c.outcome === "quit") return say(s, line(s, DARTS_QUIT, c) + (bet ? ` (−€${bet})` : ""), "bad");
    st.fun += 3;
    return say(s, line(s, DARTS_LOSE, c) + (bet ? ` (−€${bet})` : ""), "bad");
  }
  skipTime(s, 3);
  const secs = clamp(c.n ?? 0, 0, 60);
  st.energy = clamp(st.energy - 3 - secs * 0.3, 0, 100);
  if (c.outcome === "win") {
    if (bet && !c.friend) {
      const P = partyOf(s);
      P.armWon = (P.armWon ?? 0) + 1;
    }
    st.money += bet;
    st.fun += 12 + bet * 0.3;
    return say(s, line(s, c.friend ? FRIEND_WIN : ARM_WIN, c) + (bet ? ` (+€${bet})` : ""), "good");
  }
  st.money -= bet;
  if (c.outcome === "quit") return say(s, line(s, c.friend ? FRIEND_QUIT : ARM_QUIT, c) + (bet ? ` (−€${bet})` : ""), "bad");
  st.fun += 2;
  if (c.badly) {
    st.energy = clamp(st.energy - 15, 0, 100);
    return say(s, line(s, ARM_SPRAIN, c) + (bet ? ` (−€${bet})` : ""), "bad");
  }
  return say(s, line(s, c.friend ? FRIEND_LOSE : ARM_LOSE, c) + (bet ? ` (−€${bet})` : ""), "bad");
}

function say(s: SimState, text: string, kind: "info" | "good" | "bad"): void {
  s.venueLine = text;
  toast(s, text, kind);
}
