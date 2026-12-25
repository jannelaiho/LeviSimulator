// The stand-in world of helpers/world.mjs against the World interface of the game: a function it lacks
// crashes a test on code that is right in the game, or is silently skipped by `world.name?.()`.
import { installBrowserStubs } from "./helpers/browser.mjs";
import { bundleWorld, buildWorld, ROOT } from "./helpers/world.mjs";
import { readFileSync } from "node:fs";
import { parseSync } from "vite";

// Add a function to the stand-in rather than here, unless a test cannot use it.
const LEFT_OUT = {
  "lifts are not built": ["liftDeckAt", "liftPath", "setLiftClock", "stallLift", "liftStands", "hurryLift", "setRiddenChairs"],
  "no forest or snow banks": ["forestDensityAt", "snowBankAt"],
  "nothing is drawn": ["addLight", "pinLight", "setTimeOfDay", "update", "updateIndoors", "cullTerrain"],
  "no test has needed it": ["clearLogEnds", "clearEaves", "inEave", "slopeUnderCover", "shotBlocked", "venueNear", "liftNear"],
};

const source = readFileSync(`${ROOT}src/types.ts`, "utf8");
const declared = parseSync("types.ts", source)
  .program.body.map((node) => node.declaration ?? node)
  .find((node) => node.type === "TSInterfaceDeclaration" && node.id.name === "World");
const functions = (declared?.body.body ?? [])
  .filter((m) => m.type === "TSMethodSignature" || m.typeAnnotation?.typeAnnotation.type === "TSFunctionType")
  .map((m) => m.key.name);

installBrowserStubs();
const { world } = buildWorld(await bundleWorld());

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const leftOut = Object.values(LEFT_OUT).flat();
const lacking = functions.filter((name) => typeof world[name] !== "function" && !leftOut.includes(name));
const stale = leftOut.filter((name) => !functions.includes(name) || typeof world[name] === "function");

ok(functions.includes("collideBuildings"), `the functions of World are read from src/types.ts (${functions.length})`);
ok(!lacking.length, `the stand-in world has every function of World${lacking.length ? `, lacks: ${lacking.join(", ")}` : ""}`);
ok(!stale.length, `every name left out is a function the stand-in lacks${stale.length ? `, not so: ${stale.join(", ")}` : ""}`);
process.exit(bad ? 1 : 0);
