import type { DriveSystem } from "../drive";
import type { SimState } from "../sim";
import { TOUCH } from "../ui/device";
import { type ContextAction, registerAction } from "./actions";

const LABEL = "Take a photo";

export interface PhotoAction {
  id: string;
  priority: number;
  /** Above `PRIORITY.seat`, or the driver is never offered the photo. */
  wheelPriority: number;
  offered(s: SimState): boolean;
  take(s: SimState): void;
  at: NonNullable<ContextAction["at"]>;
}

/** A sight to photograph with E. In a vehicle a tap stays the way out and the photo is held, except at speed, where a tap must not bail out. */
export function registerPhoto(o: PhotoAction, drive: Pick<DriveSystem, "eLabel" | "eKind">): void {
  const seated = (s: SimState) => s.player.mode === "drive";
  const fast = (s: SimState) => drive.eKind(s) === "bail";
  const take = (s: SimState): boolean => {
    if (!o.offered(s)) return false;
    o.take(s);
    return true;
  };
  registerAction({
    id: o.id,
    priority: o.priority,
    label: (s) => (!seated(s) && o.offered(s) ? LABEL : null),
    run: take,
    at: o.at,
  });
  registerAction({
    id: `${o.id}.drive`,
    priority: o.wheelPriority,
    label: (s) => {
      if (!seated(s) || !o.offered(s)) return null;
      if (fast(s)) return LABEL;
      return TOUCH ? (drive.eLabel(s) ?? "") : "";
    },
    kind: (s) => (fast(s) ? null : drive.eKind(s)),
    holdLabel: (s) => (seated(s) && !fast(s) && o.offered(s) ? LABEL : null),
    run: (s) => fast(s) && take(s),
    hold: (s) => void take(s),
    at: o.at,
  });
}
