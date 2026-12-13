/**
 * What players tell each other about the bar games and karaoke, over the quest relay (old clients ignore unknown
 * quest ids, so no new message tag). Plain functions, no three.js, so a unit test can run them. Everything is
 * about the room the sender is in: a receiver shows it only when it stands in the same interior.
 *
 * Questid "bargame":
 *   mark  [0, uMm, vMm]       a dart landed on the board (board metres * 1000, origin at the bull, as the thrower sees it)
 *   leave [0]                 the thrower took the darts off the board
 *   done  [game, a, b]        a game ended. darts (0): a = 0 lost, 1 won, 2 practice; b = turns taken, or points in practice.
 *                             arm wrestling (1): a = 0 lost, 1 won; b = seconds wrestled. karaoke (2): a = score 0..1000.
 */
export { BARGAME_QID } from "../net/protocol";

export const GAME_DARTS = 0;
export const GAME_ARM = 1;
export const GAME_KARAOKE = 2;
/** darts on the board per thrower: a turn is three */
export const DARTS_SHOWN = 3;
/** a dart nobody took down stays this long on a friend's board */
export const DART_STAY_S = 12;
/** board offsets travel in whole millimetres and never beyond this (the board's radius is 225) */
export const BOARD_LIMIT_MM = 400;

export function boardMm(m: number): number {
  return Math.max(-BOARD_LIMIT_MM, Math.min(BOARD_LIMIT_MM, Math.round(m * 1000)));
}

/** the speech bubble for a result, or null when the message does not describe one */
export function resultLine(game: unknown, a: unknown, b: unknown): string | null {
  if (typeof a !== "number" || typeof b !== "number") return null;
  if (game === GAME_DARTS) {
    if (a === 1) return `Game shot! 301 checked out in ${Math.max(1, b)} turns.`;
    if (a === 0) return "Lost the dart game. The board leans to the left.";
    return a === 2 ? `Practice over: ${b} points.` : null;
  }
  if (game === GAME_ARM) {
    if (a === 1) return `Won the arm wrestle in ${Math.max(1, b)} s.`;
    return a === 0 ? "Lost the arm wrestle. Next." : null;
  }
  if (game === GAME_KARAOKE) return a >= 0 && a <= 1000 ? `Karaoke: ${Math.round(a)} points out of 1000.` : null;
  return null;
}
