// Prints how two builds compare, from the lines of their runs: the last step of tools/profile-frame.sh --against.
//   node tests/e2e/profile-against.mjs <lines of before> <lines of now> <name of before>
import { readFileSync } from "node:fs";
import { comparison } from "./helpers/profileRuns.mjs";

const [before, now, name] = process.argv.slice(2);
console.log(comparison(readFileSync(before, "utf8"), readFileSync(now, "utf8"), name));
