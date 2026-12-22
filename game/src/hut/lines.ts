export type LineKind = "proud" | "excuse" | "warden";

export interface BookLine {
  kind: LineKind;
  /** on the choice wheel, which shows the whole text in its middle */
  short: string;
  text: string;
}

const proud = (short: string, text: string): BookLine => ({ kind: "proud", short, text });
const excuse = (short: string, text: string): BookLine => ({ kind: "excuse", short, text });

/** The server stores a line's place in this list: append, never reorder or remove. */
export const BOOK_LINES: readonly BookLine[] = [
  { kind: "warden", short: "Checked", text: "Checked the stove, swept the floor, left dry wood. Your turn." },
  proud("You're welcome", "Dry wood is in the box. You're welcome."),
  proud("Ten fingers", "Chopped, then counted my fingers. Still ten."),
  proud("The mouse", "Slept nine hours. The mouse slept eight."),
  proud("Nobody came", "Nobody came. Best day of the holiday."),
  proud("The damper", "The stove works better with the damper open. I know that now."),
  proud("The silence", "Came for the silence. My skis squeaked all the way."),
  proud("Warmer", "Left it warmer than I found it."),
  proud("Northern lights", "Two hours of northern lights. No phone battery. Believe me."),
  excuse("Tired axe", "I would have chopped, but the axe looked tired."),
  excuse("It was like this", "The box was like this when I came."),
  excuse("Silence instead", "I left you the silence instead."),
  excuse("Tomorrow", "Will chop tomorrow. Definitely tomorrow."),
  excuse("A noise outside", "There was a noise outside. I am inside."),
  excuse("My friend", "My friend promised to do it. I came alone."),
  excuse("An understanding", "The log and I reached an understanding."),
  excuse("My mittens", "Sorry. My mittens are very expensive."),
];

export const NO_LINE = -1;

const SMUDGE = "(The pen froze here.)";

export const lineText = (line: number): string => BOOK_LINES[line]?.text ?? SMUDGE;

export function linesFor(leftWood: boolean): number[] {
  const kind: LineKind = leftWood ? "proud" : "excuse";
  return BOOK_LINES.flatMap((l, i) => (l.kind === kind ? [i] : []));
}

export const maySign = (line: unknown, leftWood: boolean): line is number =>
  typeof line === "number" && BOOK_LINES[line]?.kind === (leftWood ? "proud" : "excuse");
