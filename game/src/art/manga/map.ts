import type { Difficulty } from "../../types";
import type { MapLook, MapRun } from "../../maps/mapPaint";

/** Black on white: `ui.css` turns the finished map into the page's ink and paper. */
const INK = "#000";
const PAPER = "#fff";

const inkAll = <T extends object>(today: T): T => Object.fromEntries(Object.keys(today).map((k) => [k, INK])) as T;

const line = (width: number, dash: readonly number[], swatch: string): MapRun => ({ color: INK, width, dash, swatch });
const bars = (on: number, off: number) => `repeating-linear-gradient(90deg,currentcolor 0 ${on}px,transparent ${on}px ${off}px)`;

/** The harder the run, the more ink. */
const EASY = line(0.8, [1.4, 1.7], bars(5, 8));
const HARD = line(1.25, [], "currentcolor");
const RUNS: Record<Difficulty, MapRun> = {
  novice: line(0.75, [0, 1.35], bars(2, 5)),
  easy: EASY,
  intermediate: line(0.5, [], "linear-gradient(transparent 33%,currentcolor 33% 67%,transparent 67%)"),
  advanced: HARD,
  expert: HARD,
  freeride: line(0.3, [2, 1.6], bars(2, 5)),
  unknown: EASY,
};

export function inkMap(today: MapLook): MapLook {
  const land: MapLook["day"] = {
    ...inkAll(today.day),
    snow: PAPER,
    void: PAPER,
    forest: [255, 255, 255],
    shade: [255, 255, 255],
    lake: PAPER,
    road: PAPER,
    building: PAPER,
    home: PAPER,
    stationEdge: PAPER,
    pisteCase: "",
    halo: PAPER,
    meGlow: PAPER,
  };
  return {
    day: land,
    night: land,
    places: { ...inkAll(today.places), home: PAPER, taxi: PAPER, atm: PAPER },
    targets: inkAll(today.targets),
    marks: { ...inkAll(today.marks), policeFlash: PAPER, north: PAPER },
    runs: RUNS,
    runGround: 0,
    liftSwatch:
      "linear-gradient(90deg,currentcolor 0 4px,transparent 4px 12px,currentcolor 12px),linear-gradient(transparent 40%,currentcolor 40% 60%,transparent 60%)",
    trackSwatch: "repeating-linear-gradient(90deg,currentcolor 0 4px,transparent 4px 7px) center/100% 1.5px no-repeat",
    players: INK,
  };
}
