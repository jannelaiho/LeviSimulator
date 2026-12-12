/**
 * The holiday title on a nameplate. The title itself comes from Local Legend standing (src/legend/state.ts); this file
 * only carries its rung to other players inside the look they already receive, so no message, field or capability
 * bit is added and an older client or server just relays a hair colour a few counts off.
 *
 * Hair is a 24-bit colour on the wire. The two low bits of each channel are the carrier: red holds the marker 1 and
 * blue the marker 2, which no hair colour in the creator has, and green holds the rung. A look without the markers
 * is unranked, so old clients and picker colours never show a title by accident.
 */
import type { WireLook } from "../net/protocol";
import { TITLES, type TitleId } from "../legend/state";

/** Index is the rung sent on the wire; 0 is the first rung, which a nameplate does not announce. */
export const RUNGS: readonly TitleId[] = [
  "daytripper",
  "regular",
  "local",
  "legend",
];

const MARK_R = 1;
const MARK_B = 2;

/** The look with this title's rung hidden in its hair colour; a short look has no hair to carry it and is returned as is. */
export function withTitle(w: WireLook, id: TitleId): WireLook {
  const rung = RUNGS.indexOf(id);
  if (rung < 1 || w.length < 12) return w;
  const x = w.slice() as WireLook;
  const h = x[7]!;
  x[7] =
    (((h >> 16) & 0xfc) | MARK_R) * 65536 +
    ((((h >> 8) & 0xfc) | rung) << 8) +
    ((h & 0xfc) | MARK_B);
  return x;
}

/** The title a look announces, or null for an unranked player and for the first rung. */
export function titleOfLook(w: WireLook): string | null {
  if (w.length < 12) return null;
  const h = w[7]!;
  if (((h >> 16) & 3) !== MARK_R || (h & 3) !== MARK_B) return null;
  const id = RUNGS[(h >> 8) & 3];
  return id && id !== "daytripper" ? TITLES[id].name : null;
}
