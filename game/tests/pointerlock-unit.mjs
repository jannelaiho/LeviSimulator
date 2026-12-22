import { fakePointerLock } from "./e2e/helpers/pointerLock.mjs";

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const real = [];
globalThis.document = Object.assign(new EventTarget(), { exitPointerLock: () => real.push("exit") });
globalThis.Element = class {
  requestPointerLock() {
    real.push("lock");
  }
};
let changes = 0;
document.addEventListener("pointerlockchange", () => changes++);
fakePointerLock();

const canvas = new Element();
await canvas.requestPointerLock();
await 0;
ok(document.pointerLockElement === canvas && changes === 1, "the page sees the lock it asked for");
await canvas.requestPointerLock();
await 0;
ok(changes === 1, "asking again changes nothing");
document.exitPointerLock();
await 0;
ok(document.pointerLockElement === null && changes === 2, "and sees it end");
ok(real.length === 0, "the browser is never asked for one");

if (bad) process.exit(1);
