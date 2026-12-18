import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const placeId = process.env.PLACE ?? "levi";
const place = JSON.parse(fs.readFileSync(path.join(root, "places", placeId, "place.json"), "utf8"));
const define = place.id === "levi" ? [] : ["--define", `__PLACE__:${JSON.stringify(place)}`];

// only commands that bundle the Worker take --define (`wrangler preview` has none, so a preview always holds Levi)
const [cmd, sub] = process.argv.slice(2);
const bundles = cmd === "deploy" || cmd === "dev" || (cmd === "versions" && sub === "upload");
const run = spawnSync("npx", ["wrangler", ...process.argv.slice(2), ...(bundles ? define : [])], { stdio: "inherit" });
if (run.error) console.error(`wranglerPlace: ${run.error.message}`);
process.exit(run.status ?? 1);
