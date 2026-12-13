// Browser stand-ins for unit tests that import feature files, which read document, window, localStorage and
// friends when loaded. Call installBrowserStubs() before the bundle is imported; each call replaces the globals.
export const noop = () => {};

/** A canvas 2D context that records nothing and answers every call. `noisyPixels` makes getImageData return random
 * bytes, as browsers that resist fingerprinting do. */
export const ctx2d = ({ noisyPixels = false } = {}) => {
  const target = {};
  return new Proxy(target, {
    get(t, k) {
      if (k in t) return t[k];
      if (k === "getImageData")
        return (_x, _y, w, h) => {
          const data = new Uint8ClampedArray(w * h * 4);
          if (noisyPixels) for (let i = 0; i < data.length; i++) data[i] = Math.random() * 256;
          return { data, width: w, height: h };
        };
      if (k === "measureText") return (s) => ({ width: String(s).length * 10, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 });
      if (k === "createLinearGradient" || k === "createRadialGradient" || k === "createPattern") return () => ({ addColorStop() {} });
      return () => {};
    },
    set(t, k, v) {
      t[k] = v;
      return true;
    },
  });
};

/** A localStorage that keeps its values in memory, so a test can read back what the code saved. */
export const memStorage = () => {
  const mem = new Map();
  return {
    getItem: (k) => mem.get(k) ?? null,
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: (k) => mem.delete(k),
  };
};

/** Installs document, window, navigator, location, screen, localStorage, matchMedia and Image on globalThis. */
export const installBrowserStubs = ({ noisyPixels = false, storage = { getItem: () => null, setItem: noop } } = {}) => {
  globalThis.document = {
    createElement: (n) =>
      n === "canvas"
        ? { width: 1, height: 1, style: {}, getContext: () => ctx2d({ noisyPixels }), toDataURL: () => "", addEventListener: noop }
        : { style: {}, appendChild: noop, addEventListener: noop },
    querySelector: () => null,
    body: { appendChild: noop },
    addEventListener: noop,
  };
  globalThis.window = globalThis;
  globalThis.addEventListener = noop;
  globalThis.removeEventListener = noop;
  globalThis.requestAnimationFrame = () => 0;
  Object.defineProperty(globalThis, "navigator", { value: { userAgent: "node", maxTouchPoints: 0 }, configurable: true });
  globalThis.location = { search: "", href: "http://localhost/" };
  globalThis.screen = { width: 1920, height: 1080 };
  globalThis.localStorage = storage;
  globalThis.matchMedia = () => ({ matches: false });
  globalThis.Image = class {};
};

/** For tests that only need importing a feature file not to throw on localStorage: an empty store, kept if one exists. */
export const installStorageStub = () => {
  globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
};
