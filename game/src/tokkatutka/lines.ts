import { BUS, type Heard } from "./board";

export const WARNED = "Reindeer! Drivers coming here are warned for an hour.";

/** `nick` is already safe to show as HTML. */
export function heardLine({ what, w, d }: Heard, nick: string): string {
  if (what === "nothing") return `No reindeer here. Thank you, ${nick}.`;
  if (w.doubted) return `${nick} says there are reindeer. ${nick} always says so.`;
  const far = Math.round(d / 50) * 50;
  const where = far < 100 ? "right here" : `in ${far} m`;
  return w.from === BUS ? `Tokkatutka: reindeer on the road ${where}, says ${nick}.` : `Tokkatutka: reindeer ${where}, says ${nick}.`;
}

export const thanksLine = (nick: string): string => `${nick} heard your warning.`;
