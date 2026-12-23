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
village.props.takeables();
village.props.knockables();
q.onXc(0, 0);
const before = fingerprint(village);
// three.js leaves its mark here and warns when a test brings its own copy
delete globalThis.__THREE__;

const timers = new Set();
for (const [start, stop] of [
  ["setTimeout", clearTimeout],
  ["setInterval", clearInterval],
  ["setImmediate", clearImmediate],
]) {
  const real = globalThis[start];
  globalThis[start] = Object.assign((...args) => {
    const timer = real(...args);
    timers.add(() => stop(timer));
    return timer;
  }, real);
}
const stopTimers = () => {
  for (const stop of timers) stop();
  timers.clear();
};

const kept = [globalThis, console, Math, Date, performance, process.env].map((o) => [o, Object.getOwnPropertyDescriptors(o)]);
const listeners = ["exit", "beforeExit"].map((event) => [event, process.listeners(event)]);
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

tell({ built: true });
for (const file of process.argv.slice(2)) {
  code = undefined;
  const exiting = new Promise((resolve) => {
    exited = resolve;
  });
  process.exitCode = undefined;
  try {
    await import(pathToFileURL(file).href);
    // as when run alone, what the test left running may still fail it
    await Promise.race([exiting, new Promise((quiet) => process.once("beforeExit", () => nextTurn(quiet)))]);
  } catch (error) {
    if (error !== EXIT) fail(`crashed: ${inspect(error)}`);
  }
  stopTimers();
  code ??= process.exitCode ?? 0;
  for (const [event, own] of listeners)
    for (const listener of process.listeners(event)) {
      if (own.includes(listener)) continue;
      process.off(event, listener);
      if (event !== "exit") continue;
      process.exitCode = code;
      code = undefined;
      try {
        listener(process.exitCode);
      } catch (error) {
        if (error !== EXIT) fail(`crashed: ${inspect(error)}`);
      }
      code ??= process.exitCode;
    }
  restoreGlobals();
  const changed = fingerprint(village) !== before;
  if (changed) fail("this test changed the village that others read after it: give it its own with buildWorld");
  tell({ done: file, code });
  if (changed) break;
}
// a timer that a test left running must not keep this process alive
process.send({}, () => exit(0));
