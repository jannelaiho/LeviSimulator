import type { Season } from "../season/calendar";

type JumpDay = Pick<Season, "month" | "day">;
type Round = "newYear" | "final";

const roundOn = (day: JumpDay): Round | null => (day.month !== 1 ? null : day.day === 1 ? "newYear" : day.day === 6 ? "final" : null);

const LABELS: Record<Round, string> = {
  newYear: "Watch the New Year ski jumping",
  final: "Watch the ski jumping final",
};

const LINES: Record<Round, string[]> = {
  newYear: [
    "New Year's jump of the Four Fells Week: Tele Markkanen lands at 138 m. The bar cheers, then holds its head.",
    "The wind jury stops the contest again. Nobody in the bar moves. Nobody can.",
    '"He jumped better last year," says a man who slept through last year.',
  ],
  final: [
    "Four Fells Week, the final: the leader wobbles on landing. The whole bar leans left to help.",
    "The judges give 17.5 for style. The bar gives 20 and orders a round.",
    'Jorma Alastulo flies 141 m and sits down in the snow. "Still counts," says the man in the corner. It does not.',
  ],
};

/** What the bar television's prompt says on a contest day; null on any other day. */
export const tvLabelOfTheDay = (day: JumpDay): string | null => {
  const round = roundOn(day);
  return round && LABELS[round];
};

/** What is seen on the bar television on a contest day; null on any other day. */
export const tvLinesOfTheDay = (day: JumpDay): string[] | null => {
  const round = roundOn(day);
  return round && LINES[round];
};
