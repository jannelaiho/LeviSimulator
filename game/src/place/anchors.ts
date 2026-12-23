import buildings from "../../../places/levi/anchors/buildings.json" with { type: "json" };
import slopes from "../../../places/levi/anchors/slopes.json" with { type: "json" };
import transport from "../../../places/levi/anchors/transport.json" with { type: "json" };
import spots from "../../../places/levi/anchors/spots.json" with { type: "json" };
import webcams from "../../../places/levi/anchors/webcams.json" with { type: "json" };
import vehicles from "../../../places/levi/anchors/vehicles.json" with { type: "json" };
import roofs from "../../../places/levi/anchors/roofs.json" with { type: "json" };
import walkways from "../../../places/levi/anchors/walkways.json" with { type: "json" };

export interface AnchorFile {
  features?: Record<string, string>;
  points?: Record<string, readonly number[]>;
  lines?: Record<string, readonly (readonly number[])[]>;
}

export const anchorFiles: Record<string, AnchorFile> = { buildings, slopes, spots, transport, vehicles, webcams, roofs, walkways };

const features = new Map<string, string>();
const points = new Map<string, { x: number; z: number }>();
for (const file of Object.values(anchorFiles)) {
  for (const [name, id] of Object.entries(file.features ?? {})) features.set(name, id);
  for (const [name, xz] of Object.entries(file.points ?? {})) points.set(name, { x: xz[0], z: xz[1] });
}

export function featureAnchor(name: string): string {
  const id = features.get(name);
  if (id === undefined) throw new Error(`place has no feature anchor "${name}"`);
  return id;
}

export function pointAnchor(name: string): { x: number; z: number } {
  const at = points.get(name);
  if (!at) throw new Error(`place has no point anchor "${name}"`);
  return at;
}
