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
globalThis.window = new EventTarget();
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

const heard = [];
for (const type of ["keydown", "keyup"]) window.addEventListener(type, (e) => heard.push(e.type));
const key = (type, code = "Escape") => window.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { code }));
const esc = async () => {
  heard.length = 0;
  key("keydown");
  key("keyup");
  await new Promise((r) => setTimeout(r, 5));
  return heard.join();
};
await canvas.requestPointerLock();
await 0;
key("keydown", "KeyW");
ok(heard.join() === "keydown", "other keys reach the page under the lock");
ok((await esc()) === "" && document.pointerLockElement === null && changes === 4, "Esc frees the mouse and the page never gets the key");
ok((await esc()) === "keydown,keyup" && changes === 4, "with no lock held Esc reaches the page");
const refused = await canvas.requestPointerLock().catch((e) => e.name);
ok(refused === "SecurityError" && document.pointerLockElement === null, "the page cannot take the mouse again at once");
await new Promise((r) => setTimeout(r, 1150));
await canvas.requestPointerLock();
window.__e2eEscReachesPage = true;
ok((await esc()) === "keydown,keyup" && document.pointerLockElement === null, "or both, in a browser that sends the key as well");
ok(real.length === 0, "the browser is never asked for one");

if (bad) process.exit(1);
