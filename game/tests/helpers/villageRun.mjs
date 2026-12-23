// Started by unit.mjs with the names of the tests that call readVillage: runs them one after another on one village.
import { inspect } from "node:util";
import { pathToFileURL } from "node:url";
import { installBrowserStubs } from "./browser.mjs";
import { fingerprint } from "./fingerprint.mjs";
import { short } from "./shortStacks.mjs";
import { readVillage } from "./village.mjs";

const EXIT = Symbol("process.exit");

const tell = (message) => process.send(message);
installBrowserStubs();
const village = await readVillage();
// the village works these out when first asked and keeps them, which is no change to it
const { q } = village;
const shapes = [];
for (const { x, z } of [...q.obstacles, ...q.tops, ...q.buildings.map(({ points: [[x, z]] }) => ({ x, z }))]) q.climbShapes(x, z, 1, shapes);
village.props.takeables();
const before = fingerprint(village);
// three.js leaves its mark here and warns when a test brings its own copy
delete globalThis.__THREE__;
const globals = Object.getOwnPropertyDescriptors(globalThis);
const log = { ...console };

const restoreGlobals = () => {
  // Reflect: Node adds a few of its own that cannot be deleted
  for (const key of Reflect.ownKeys(globalThis)) if (!Object.hasOwn(globals, key)) Reflect.deleteProperty(globalThis, key);
  Object.defineProperties(globalThis, globals);
  Object.assign(console, log);
};

for (const stream of [process.stdout, process.stderr])
  stream.write = (chunk) => {
    tell({ out: short(String(chunk)) });
    return true;
  };

let code;
const { exit } = process;
process.prependListener("uncaughtException", () => {
  process.exit = exit;
});
process.exit = (asked = process.exitCode ?? 0) => {
  code ??= asked;
  throw EXIT;
};
const fail = (text) => {
  console.log(`FAIL ${text}`);
  code ||= 1;
};

for (const file of process.argv.slice(2)) {
  code = undefined;
  process.exitCode = undefined;
  try {
    await import(pathToFileURL(file).href);
  } catch (error) {
    if (error !== EXIT) fail(`crashed: ${inspect(error)}`);
  }
  code ??= process.exitCode ?? 0;
  restoreGlobals();
  const changed = fingerprint(village) !== before;
  if (changed) fail("this test changed the village that others read after it: give it its own with buildWorld");
  tell({ done: file, code });
  if (changed) break;
}
// a timer that a test left running must not keep this process alive
process.send({}, () => exit(0));
