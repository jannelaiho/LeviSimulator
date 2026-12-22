// tests/ghost-pistes-unit.mjs fails when worker/ghost-pistes.json is stale: rerun this after anything rewrites public/world/features.json.
import fs from "node:fs";
import { placeJson } from "../placeConfig.ts";

const ROOT = new URL("..", import.meta.url).pathname;

const metres = (points) => Math.round(points.slice(1).reduce((m, p, i) => m + Math.hypot(p[0] - points[i][0], p[1] - points[i][1]), 0));

export function ghostPistes() {
  const f = JSON.parse(fs.readFileSync(`${ROOT}public/${placeJson.world}/features.json`, "utf8"));
  return Object.fromEntries(f.pistes.filter((p) => p.type === "downhill" && !p.area).map((p) => [p.id, metres(p.points)]));
}

export const OUT = `${ROOT}worker/ghost-pistes.json`;
export const render = () => `${JSON.stringify(ghostPistes(), null, 2)}\n`;

if (import.meta.url === `file://${process.argv[1]}`) {
  fs.writeFileSync(OUT, render());
  console.log(`ghost-pistes: ${Object.keys(ghostPistes()).length} pistes`);
}
