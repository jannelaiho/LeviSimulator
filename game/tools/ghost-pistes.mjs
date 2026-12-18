// tests/ghost-pistes-unit.mjs fails when worker/ghost-pistes.json is stale: rerun this after anything rewrites public/world/features.json.
import fs from "node:fs";
import { placeJson } from "../placeConfig.ts";

const ROOT = new URL("..", import.meta.url).pathname;

export function ghostPisteIds() {
  const f = JSON.parse(fs.readFileSync(`${ROOT}public/${placeJson.world}/features.json`, "utf8"));
  return f.pistes.filter((p) => p.type === "downhill" && !p.area).map((p) => p.id);
}

export const OUT = `${ROOT}worker/ghost-pistes.json`;
export const render = () => `${JSON.stringify(ghostPisteIds(), null, 2)}\n`;

if (import.meta.url === `file://${process.argv[1]}`) {
  fs.writeFileSync(OUT, render());
  console.log(`ghost-pistes: ${ghostPisteIds().length} ids`);
}
