import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const placeId = process.env.PLACE ?? "levi";
const place = JSON.parse(fs.readFileSync(path.join(root, "places", placeId, "place.json"), "utf8"));
if (!/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(place.workerName ?? "")) {
  console.error(`wranglerPlace: places/${placeId}/place.json needs a workerName of lower-case letters, digits and dashes`);
  process.exit(2);
}
if (place.id !== "levi" && place.workerName === "levi-simulator") {
  console.error("wranglerPlace: only Levi may use the Worker name levi-simulator; give this place its own workerName");
  process.exit(2);
}
const webcams = path.join(root, "places", placeId, "webcams.json");
if (place.id !== "levi" && !fs.existsSync(webcams)) {
  console.error(`wranglerPlace: places/${placeId}/webcams.json is missing (the Worker's /cam link previews read it)`);
  process.exit(2);
}
const define = place.id === "levi" ? [] : ["--define", `__PLACE__:${JSON.stringify(place)}`, "--alias", `../../../places/levi/webcams.json:${webcams}`];

// every command but `preview` takes --name so none touches another place's Worker; only commands that bundle the Worker take --define (`wrangler preview` has none, so a preview always holds Levi)
const [cmd, sub] = process.argv.slice(2);
const bundles = cmd === "deploy" || cmd === "dev" || (cmd === "versions" && sub === "upload");
const name = cmd === "preview" ? [] : ["--name", place.workerName];
const run = spawnSync("npx", ["wrangler", ...process.argv.slice(2), ...name, ...(bundles ? define : [])], { stdio: "inherit" });
if (run.error) console.error(`wranglerPlace: ${run.error.message}`);
process.exit(run.status ?? 1);
