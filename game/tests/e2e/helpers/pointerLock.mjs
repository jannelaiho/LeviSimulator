// Runs in the page before any game code. Playwright sends it as source, so it may use nothing from this module's scope.
/**
 * The page sees a pointer lock as usual, but the browser never takes one: a real lock in headless Chromium on software
 * WebGL sets off tens of thousands of raw pointer events a second, which bring the page down to about a frame a second.
 * Esc frees the mouse as in Chrome: the page gets the lock change and never the key, and cannot take the mouse
 * again for about a second. Set window.__e2eEscReachesPage for
 * a browser that sends the key as well, such as Safari.
 */
export function fakePointerLock() {
  let locked = null;
  const change = (to) => {
    if (locked === to) return;
    locked = to;
    queueMicrotask(() => document.dispatchEvent(new Event("pointerlockchange")));
  };
  Object.defineProperty(document, "pointerLockElement", { configurable: true, get: () => locked });
  let freedAt = -Infinity;
  Element.prototype.requestPointerLock = async function () {
    if (performance.now() - freedAt < 1100) throw new DOMException("The user has just freed the mouse", "SecurityError");
    change(this);
  };
  document.exitPointerLock = () => change(null);
  let spent = false;
  const spend = (e) => {
    e.stopImmediatePropagation();
    e.preventDefault();
  };
  window.addEventListener(
    "keydown",
    (e) => {
      if (e.code !== "Escape") return;
      if (spent && e.repeat) return spend(e);
      spent = !!locked && !window.__e2eEscReachesPage;
      if (locked) {
        freedAt = performance.now();
        setTimeout(change, 0, null);
      }
      if (spent) spend(e);
    },
    true,
  );
  window.addEventListener(
    "keyup",
    (e) => {
      if (e.code !== "Escape" || !spent) return;
      spent = false;
      spend(e);
    },
    true,
  );
}
