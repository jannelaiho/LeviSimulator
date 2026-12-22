// Runs in the page before any game code. Playwright sends it as source, so it may use nothing from this module's scope.
/**
 * The page sees a pointer lock as usual, but the browser never takes one: a real lock in headless Chromium on software
 * WebGL sets off tens of thousands of raw pointer events a second, which bring the page down to about a frame a second.
 */
export function fakePointerLock() {
  let locked = null;
  const change = (to) => {
    if (locked === to) return;
    locked = to;
    queueMicrotask(() => document.dispatchEvent(new Event("pointerlockchange")));
  };
  Object.defineProperty(document, "pointerLockElement", { configurable: true, get: () => locked });
  Element.prototype.requestPointerLock = async function () {
    change(this);
  };
  document.exitPointerLock = () => change(null);
}
