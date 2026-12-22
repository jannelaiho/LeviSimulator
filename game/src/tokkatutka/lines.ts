import { BUS, type Heard } from "./board";
import { doubted } from "./trust";

export const KNOWN = "The drivers already know about these reindeer.";

export const SAID = "You have told them about these. Nobody believes you.";

export function pressLine(real: boolean, before: number, after: number): string {
  if (real)
    return doubted(before) ? "There really are reindeer. Nobody believes you." : "Tokkatutka: reindeer here. Drivers coming this way hear a bell for an hour.";
  if (doubted(after)) return "No reindeer again. Nobody believes your bell any more.";
  return after > 1 ? "Still no reindeer. The drivers have started to talk." : "The warning goes out. There are no reindeer.";
}

/** `nick` is already safe to show as HTML. */
export function heardLine({ what, w, d }: Heard, nick: string): string {
  if (what === "nothing") return `No reindeer here. Thank you, ${nick}.`;
  if (w.doubted) return `${nick} says there are reindeer. ${nick} always says so.`;
  const far = Math.round(d / 50) * 50;
  const where = far < 100 ? "right here" : `in ${far} m`;
  return w.from === BUS ? `Tokkatutka: reindeer on the road ${where}, says ${nick}.` : `Tokkatutka: reindeer ${where}, says ${nick}.`;
}

export const thanksLine = (nick: string, disbelieved: boolean): string => (disbelieved ? `${nick} heard your bell and drove on.` : `${nick} heard your bell.`);
