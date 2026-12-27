// Opens the live game in a room of its own and runs step files on it, as tools/run-e2e.sh --players does on a local build.
// From game/: sh tests/e2e/gate.sh node tests/e2e/live.mjs DIR [--as phone+painted] [--engine webkit|firefox|chromium] [--query "&notices"] [--url URL]
import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import { liveSettings } from "./helpers/liveGuard.mjs";

const { url: LIVE } = JSON.parse(readFileSync(new URL("../../../places/levi/place.json", import.meta.url), "utf8"));
const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    as: { type: "string", default: "phone+painted" },
    engine: { type: "string", default: "webkit" },
    query: { type: "string", default: "" },
    url: { type: "string", default: LIVE },
  },
});
if (positionals.length !== 1) throw new Error("give one folder for the step files");
const dir = path.resolve(positionals[0]);
mkdirSync(dir, { recursive: true });
const settings = liveSettings({ ...values, dir }, `pt-${randomBytes(4).toString("hex")}`);
for (const left of ["E2E_VERSIONS", "E2E_PHONE", "E2E_TURN", "E2E_ROOM", "LEVI_CLOCK_FILE"]) delete process.env[left];
Object.assign(process.env, settings, { E2E_OUT: path.join(dir, "out") });
console.log(`live: ${settings.E2E_BASE} ${settings.E2E_QUERY}; step files in ${dir}`);
await import("./helpers/players.mjs");
