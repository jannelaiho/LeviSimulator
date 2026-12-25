import { type ContextAction, PRIORITY } from "../player/actions";
import type { Rules } from "./rules";

export const raceActions = (rules: Pick<Rules, "giveUpLabel" | "giveUp" | "inSleigh">): ContextAction[] => [
  {
    id: "event:giveup",
    standing: true,
    priority: PRIORITY.event + 5,
    blocks: true,
    label: (s) => (rules.giveUpLabel(s) ? "" : null),
    run: () => false,
    holdLabel: (s) => rules.giveUpLabel(s),
    hold: (s) => void rules.giveUp(s),
  },
  {
    id: "event:in-sleigh",
    priority: PRIORITY.event + 4,
    blocks: true,
    label: (s) => (rules.inSleigh(s) ? "" : null),
    run: () => false,
  },
  {
    id: "event:no-skis",
    key: "C",
    priority: PRIORITY.event,
    blocks: true,
    label: (s) => (rules.inSleigh(s) ? "" : null),
    run: () => false,
  },
];
