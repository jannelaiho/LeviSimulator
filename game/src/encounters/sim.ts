/**
 * Sim side of street encounters: a passer-by in the village comes up to the player with a small ask (src/encounters/
 * glue.ts picks who and when). The player's answer is the "encounter" command; its outcome is rolled here from the sim
 * RNG, so it is deterministic per state, and only the money, intox and fun it changes live in the sim. The answer the
 * person gives back goes out as a line the glue shows as their speech bubble (seq counts answers). No three.js.
 */
import { clamp, pick, rand } from "../sim/state";
import type { SimState } from "../sim/types";

export type EncounterKind = "photo" | "directions" | "coin" | "flask" | "survey";
export const ENCOUNTER_KINDS: EncounterKind[] = ["photo", "directions", "coin", "flask", "survey"];

export type EncounterCommand = { a: "answer"; kind: EncounterKind; yes: boolean };

export interface EncounterState {
  seq: number;
  line: string;
  /** answers given (yes or no), for the record */
  n: number;
}

export const COIN_BET = 5;
export const FLASK_INTOX = 6;
/** above this intox the player points the wrong way and shoots wobbly photos */
export const TIPSY = 45;

const PHOTO = [
  '"Perfect! You got the whole fell in. And most of us."',
  "\"Oh, that's lovely. Kiitos! We'll send it to the whole family chat.\"",
  "\"Wonderful. Did you… did you take a video by accident? It's fine. It's art.\"",
];
const PHOTO_TIPSY = ['"That\'s… mostly sky. And your thumb. Kiitos anyway."', '"You cut off everyone\'s head. But the reindeer sign looks great."'];
const DIRECTIONS = ['"That way? Kiitos! You\'re a lifesaver."', '"Ah, past the shop and left. Thank you so much!"'];
const DIRECTIONS_TIP = ['"Thank you! Here, two euros. For the karma."', '"Kiitos! Have a coin, buy yourself a coffee."'];
const DIRECTIONS_TIPSY = [
  '"That way. Into the forest. Are you sure?" You are very sure. They leave, less sure.',
  '"Up the fell? It\'s a bar, not a lift." They go the way you pointed anyway.',
];
const COIN_WIN = ['"Kruuna! Ugh. Fine, here\'s your fiver."', '"Klaava again?! You\'re a witch. Take it."'];
const COIN_LOSE = ['"Kruuna! Your fiver, my friend. Lapland giveth, Lapland taketh."', '"Ha! Klaava. Pay up." You pay up.'];
const COIN_BROKE = ['"No fiver? Then no bet. I respect that. Principles and no money."', '"Broke? Same. We\'re both broke."'];
const FLASK = [
  "Salmiakki kossu. It tastes like a liquorice tyre on fire. It's wonderful.",
  '"Good, eh? My uncle makes it." You can feel your eyebrows.',
  '"That\'s the Lapland handshake." It warms you from the inside out. Mostly inside.',
];
const SURVEY = [
  '"From one to ten, how is your stay?" You say nine. "And the missing point?" You point at the wind.',
  '"How did you hear about Levi?" You say a reindeer told you. They write it down.',
  '"Would you recommend Lapland to a friend?" You say yes, but not the frozen part. "There is only the frozen part."',
];
const NO: Record<EncounterKind, string[]> = {
  photo: ['"Oh. No worries, we\'ll ask the reindeer."', '"Ok! Selfie stick it is."'],
  directions: ["\"No problem, I'll ask the map app. The map app also doesn't know.\"", '"Ok, thanks anyway."'],
  coin: ['"Coward. Respect, though."', '"Smart. I cheat."'],
  flask: ['"More for me." A long sip. Then another.', '"Suit yourself. It was going to be a beautiful friendship."'],
  survey: ['"Of course. Have a lovely day!" They go and ask a reindeer.', '"No problem!" They tick "unfriendly" anyway.'],
};

export function encountersOf(s: SimState): EncounterState {
  return (s.encounters ??= { seq: 0, line: "", n: 0 });
}

function answer(s: SimState, line: string): void {
  const e = encountersOf(s);
  e.seq++;
  e.n++;
  e.line = line;
}

export function applyEncounterCommand(s: SimState, cmd: EncounterCommand): void {
  if (cmd.a !== "answer") return;
  const st = s.stats;
  if (!cmd.yes) return answer(s, pick(s, NO[cmd.kind] ?? NO.photo));
  const tipsy = st.intox > TIPSY;
  switch (cmd.kind) {
    case "photo":
      st.fun += 2;
      return answer(s, pick(s, tipsy ? PHOTO_TIPSY : PHOTO));
    case "directions":
      st.fun += 2;
      if (tipsy) return answer(s, pick(s, DIRECTIONS_TIPSY));
      if (rand(s) < 0.35) {
        st.money += 2;
        return answer(s, pick(s, DIRECTIONS_TIP));
      }
      return answer(s, pick(s, DIRECTIONS));
    case "coin":
      if (st.money < COIN_BET) return answer(s, pick(s, COIN_BROKE));
      st.fun += 4;
      if (rand(s) < 0.5) {
        st.money += COIN_BET;
        return answer(s, pick(s, COIN_WIN));
      }
      st.money -= COIN_BET;
      return answer(s, pick(s, COIN_LOSE));
    case "flask":
      st.fun += 3;
      st.intox = clamp(st.intox + FLASK_INTOX, 0, 100);
      return answer(s, pick(s, FLASK));
    case "survey":
      st.fun += 1;
      return answer(s, pick(s, SURVEY));
  }
}
