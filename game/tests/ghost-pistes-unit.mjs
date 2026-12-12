// The worker's ghost piste list (worker/ghost-pistes.json) must match the world file it was cut from.
import fs from "node:fs";
import { OUT, render } from "../tools/ghost-pistes.mjs";

const have = fs.readFileSync(OUT, "utf8");
const ok = have === render();
console.log(`${ok ? "PASS" : "FAIL"} worker/ghost-pistes.json matches public/world/features.json${ok ? "" : " (run: node tools/ghost-pistes.mjs)"}`);
process.exit(ok ? 0 : 1);
