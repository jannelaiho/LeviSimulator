import type { WireLook } from "../net/protocol";
import { TITLES, type TitleId } from "../legend/state";

export const RUNGS: readonly TitleId[] = ["daytripper", "regular", "local", "legend"];

const MARK_R = 1;
const MARK_B = 2;

export function withTitle(w: WireLook, id: TitleId): WireLook {
  const rung = RUNGS.indexOf(id);
  if (rung < 1 || w.length < 12) return w;
  const x = w.slice() as WireLook;
  const h = x[7]!;
  x[7] = (((h >> 16) & 0xfc) | MARK_R) * 65536 + ((((h >> 8) & 0xfc) | rung) << 8) + ((h & 0xfc) | MARK_B);
  return x;
}

export function titleOfLook(w: WireLook): string | null {
  if (w.length < 12) return null;
  const h = w[7]!;
  if (((h >> 16) & 3) !== MARK_R || (h & 3) !== MARK_B) return null;
  const id = RUNGS[(h >> 8) & 3];
  return id && id !== "daytripper" ? TITLES[id].name : null;
}
