import type { Difficulty } from "../../types";
import type { MapLook, MapRun } from "../../maps/mapPaint";

/** The map in the picture's paints: lit snow, its blue-grey shade, spruce and log brown. Runs keep the colours of their signs. */
const RUN: Record<Difficulty, string> = {
  novice: "#3f7d4e",
  easy: "#2f69a3",
  intermediate: "#b23a2c",
  advanced: "#232b30",
  expert: "#232b30",
  freeride: "#b06a1f",
  unknown: "#5d6a70",
};

const DAY: Partial<MapLook["day"]> = {
  snow: "#e9e6da",
  void: "#c6cdce",
  forest: [84, 116, 92],
  shade: [52, 73, 90],
  lake: "#a9c1cc",
  lakeEdge: "#6f8f9f",
  road: "#fbf9f0",
  roadCase: "#8d9a9f",
  mainCase: "#66777f",
  path: "#7f8a8a",
  building: "#c2a688",
  buildingEdge: "#8b6b50",
  venue: "#e0bd80",
  venueEdge: "#94662f",
  home: "#eab84f",
  homeEdge: "#6f4a12",
  lift: "#16232c",
  station: "#16232c",
  stationEdge: "#fbf9f0",
  latu: "#3a6f9c",
  latuLit: "#2583b5",
  ink: "#16232c",
  text: "#16232c",
  halo: "rgba(251,249,240,0.92)",
  street: "#34434c",
  liftText: "#16232c",
  lakeText: "#30576b",
  area: "#2a3a43",
  me: "#c23f22",
  meGlow: "rgba(194,63,34,0.2)",
  frame: "#34495a",
};

const NIGHT: Partial<MapLook["night"]> = {
  snow: "#25343f",
  void: "#16232c",
  forest: [62, 98, 82],
  shade: [10, 18, 24],
  lake: "#2f5266",
  lakeEdge: "#5d8799",
  road: "#c9cfca",
  roadCase: "#121c23",
  mainCase: "#0c141a",
  path: "#8f9d9e",
  building: "#4b4a48",
  buildingEdge: "#75695c",
  venue: "#86663a",
  venueEdge: "#cfa160",
  home: "#e6b047",
  homeEdge: "#fbeabd",
  lift: "#ece9dc",
  station: "#ece9dc",
  stationEdge: "#121c23",
  latu: "#6ba6cf",
  latuLit: "#99cfe6",
  ink: "#16232c",
  text: "#f3f0e4",
  halo: "rgba(22,35,44,0.9)",
  street: "#dedfd6",
  liftText: "#f3f0e4",
  lakeText: "#a4c9d8",
  area: "#c8d1d0",
  me: "#ef6b42",
  meGlow: "rgba(239,107,66,0.2)",
  frame: "#34495a",
};

const run = (color: string): MapRun => ({ color, width: 1, dash: [], swatch: color });

export function paintedMap(today: MapLook): MapLook {
  return {
    ...today,
    day: { ...today.day, ...DAY },
    night: { ...today.night, ...NIGHT },
    runs: Object.fromEntries(Object.entries(RUN).map(([k, c]) => [k, run(c)])) as MapLook["runs"],
  };
}
