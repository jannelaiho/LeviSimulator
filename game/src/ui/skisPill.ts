import type { ActionKind } from "../player/actionKind";

export function skisPillLabel(worn: boolean, label: string, lastOff: string): string {
  return (label || (worn ? lastOff || "Skis off" : "")).replace("Snowboard", "Board");
}

const PILL_LAYOUTS = new Set(["foot", "ski", "seated", "lift", "drive"]);

export function skisPillShown(mode: string, label: string, kind: ActionKind | null, sameAsE: boolean, layout = "foot"): boolean {
  if (!label || sameAsE || !PILL_LAYOUTS.has(layout)) return false;
  if (mode === "ski") return true;
  return mode === "walk" && kind === "skisOn";
}
