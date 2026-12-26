// Started by unit.mjs with the names of the tests that call readVillage: runs them one after another on one village.
import { inspect } from "node:util";
import { pathToFileURL } from "node:url";
import { installBrowserStubs } from "./browser.mjs";
import { fingerprint } from "./fingerprint.mjs";
import { short } from "./shortStacks.mjs";
import { readVillage } from "./village.mjs";

const EXIT = new Error("process.exit");
const { exit } = process;
const nextTurn = setImmediate;

const tell = (message) => process.send(message);
installBrowserStubs();
const village = await readVillage();
// the village works these out when first asked and keeps them, which is no change to it
const { q } = village;
const shapes = [];
for (const { x, z } of [...q.obstacles, ...q.tops, ...q.buildings.map(({ points: [[x, z]] }) => ({ x, z }))]) q.climbShapes(x, z, 1, shapes);
for (const o of q.obstacles) q.obsBase(o);
village.props.takeables();
village.props.knockables();
q.onXc(0, 0);
const before = fingerprint(village);
// three.js leaves its mark here and warns when a test brings its own copy
delete globalThis.__THREE__;

const kept = [globalThis, console, Math, Date, performance, process.env].map((o) => [o, Object.getOwnPropertyDescriptors(o)]);
const listening = () => process.eventNames().reduce((n, event) => n + process.listenerCount(event), 0);
const running = () => process.getActiveResourcesInfo().length;
const restoreGlobals = () => {
  for (const [o, own] of kept) {
    // Reflect: Node adds a few of its own that cannot be deleted
    for (const key of Reflect.ownKeys(o)) if (!Object.hasOwn(own, key)) Reflect.deleteProperty(o, key);
    Object.defineProperties(o, own);
  }
};

for (const stream of [process.stdout, process.stderr])
  stream.write = (chunk) => {
    tell({ out: short(String(chunk)) });
    return true;
  };

let code;
let exited;
process.exit = (asked = process.exitCode ?? 0) => {
  code ??= asked;
  exited();
  throw EXIT;
};
const fail = (text) => {
  tell({ out: short(`FAIL ${text}\n`) });
  code ||= 1;
};

process.setUncaughtExceptionCaptureCallback((error) => {
  if (error === EXIT) return;
  fail(`crashed: ${inspect(error)}`);
  exit(1);
});

/** Ends when nothing is left to do, as a process of the test's own would. */
const quiet = async () => {
  do await new Promise((done) => process.once("beforeExit", () => nextTurn(done)));
  while (running() > idle);
};

tell({ built: true });
const listenersBefore = listening();
await new Promise(nextTurn);
const idle = running();
for (const file of process.argv.slice(2)) {
  code = undefined;
  process.exitCode = undefined;
  const exiting = new Promise((resolve) => {
    exited = resolve;
  });
  try {
    await Promise.race([exiting, import(pathToFileURL(file).href).then(quiet)]);
  } catch (error) {
    if (error !== EXIT) fail(`crashed: ${inspect(error)}`);
  }
  process.removeAllListeners("beforeExit");
  await new Promise(nextTurn);
  code ??= process.exitCode ?? 0;
  restoreGlobals();
  if (listening() !== listenersBefore) fail("this test listens to events of the process that it shares: give it its own village with buildWorld");
  const changed = fingerprint(village) !== before;
  if (changed) fail("this test changed the village that others read after it: give it its own with buildWorld");
  tell({ done: file, code });
  // what it left running could reach the next test, so unit.mjs starts a new process for the rest
  if (changed || running() > idle || listening() !== listenersBefore) break;
}
process.send({ ended: true }, () => exit(0));
