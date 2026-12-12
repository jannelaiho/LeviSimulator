// Writes worker/ghost-pistes.json: the ids of the real downhill pistes a ghost can be uploaded for.
// The worker imports this short list instead of the whole world file, which is most of its size.
// Run it after anything rewrites public/world/features.json; tests/ghost-pistes-unit.mjs fails when it is stale.
import fs from "node:fs";

const ROOT = new URL("..", import.meta.url).pathname;

export function ghostPisteIds() {
  const f = JSON.parse(fs.readFileSync(`${ROOT}public/world/features.json`, "utf8"));
  return f.pistes.filter((p) => p.type === "downhill" && !p.area).map((p) => p.id);
}

export const OUT = `${ROOT}worker/ghost-pistes.json`;
export const render = () => `${JSON.stringify(ghostPisteIds())}\n`;

if (import.meta.url === `file://${process.argv[1]}`) {
  fs.writeFileSync(OUT, render());
  console.log(`ghost-pistes: ${ghostPisteIds().length} ids`);
}
