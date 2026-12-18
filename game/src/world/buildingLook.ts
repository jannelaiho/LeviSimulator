import type { BuildingKind, RoofShape } from "../types";
import { hashStr } from "../seeded";

const FALU = ["#9a3b2a", "#843022", "#a8452f"];
const OCHRE = ["#c79a44", "#d4a84f", "#b98a3c"];
const PALE = ["#dcd6c8", "#e3dcc9", "#d2c9b4"];
const YELLOW = ["#d9c27c", "#e0cd8c"];
const SAGE = ["#7d8a6a", "#6f8070"];
const SLATE = ["#5f7186", "#6a7a8c", "#4f6174"];
const TERRACOTTA = ["#a0583a", "#b0643f"];
const LOG = ["#5b3a24", "#6e4529", "#4a2f1d", "#7a5233"];

const WALL_MIX: Partial<Record<BuildingKind, string[][]>> = {
  house: [FALU, FALU, FALU, OCHRE, OCHRE, PALE, PALE, YELLOW, SAGE, SLATE, LOG],
  cabin: [LOG, LOG, LOG, LOG, FALU, FALU, OCHRE, SLATE],
  apartments: [OCHRE, OCHRE, PALE, PALE, YELLOW, TERRACOTTA, FALU, SLATE, LOG],
  hotel: [PALE, OCHRE, TERRACOTTA, LOG, SLATE],
  commercial: [PALE, OCHRE, SLATE, TERRACOTTA, YELLOW],
};

const ROOFS = ["#2b2d30", "#3a3d42", "#4a3328", "#6a2f26", "#7a3a2c", "#2f4a3a", "#3c5a48", "#5a6878", "#6a7684", "#8a8f94", "#5a3a2a"];

const pick = <T>(list: T[], h: number): T => list[h % list.length];

export function wallColorFor(id: string, kind: BuildingKind, logs = false): string | undefined {
  const mix = logs ? WALL_MIX.cabin : WALL_MIX[kind];
  if (!mix) return undefined;
  const family = pick(mix, hashStr(id, 31));
  return pick(family, hashStr(id, 32) >>> 3);
}

export function roofColorFor(id: string, kind: BuildingKind): string | undefined {
  if (kind === "industrial" || kind === "other") return undefined;
  return pick(ROOFS, hashStr(id, 33));
}

export function roofShapeFor(id: string, kind: BuildingKind, shape: RoofShape | undefined, area: number): RoofShape | undefined {
  if ((shape ?? "gabled") !== "gabled") return shape;
  if (kind !== "house" && kind !== "cabin" && kind !== "apartments") return shape;
  if (area > 220) return shape;
  return hashStr(id, 34) % 100 < 20 ? "hipped" : shape;
}
