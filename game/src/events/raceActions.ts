import { type ContextAction, PRIORITY } from "../player/actions";
import type { Rules } from "./rules";

export const raceActions = (rules: Pick<Rules, "giveUpLabel" | "giveUp" | "sledding">): ContextAction[] => [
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
    id: "event:no-skis",
    key: "C",
    priority: PRIORITY.event,
    blocks: true,
    label: (s) => (rules.sledding(s) ? "" : null),
    run: () => false,
  },
];
