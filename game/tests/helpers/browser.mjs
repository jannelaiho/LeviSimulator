export const noop = () => {};

/** A canvas 2D context that records nothing. `noisyPixels` makes getImageData return random bytes, as fingerprint-resistant browsers do. */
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
      if (k === "createImageData") return (w, h) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h });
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

export const memStorage = () => {
  const mem = new Map();
  return {
    getItem: (k) => mem.get(k) ?? null,
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: (k) => mem.delete(k),
    clear: () => mem.clear(),
  };
};

export const installBrowserStubs = ({ noisyPixels = false, storage = { getItem: () => null, setItem: noop } } = {}) => {
  globalThis.document = {
    createElement: (n) =>
      n === "canvas"
        ? { width: 1, height: 1, style: {}, getContext: () => ctx2d({ noisyPixels }), toDataURL: () => "", addEventListener: noop }
        : { style: {}, appendChild: noop, addEventListener: noop },
    querySelector: () => null,
    head: { append: noop, appendChild: noop },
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
  globalThis.Path2D = class {};
};

export const installStorageStub = () => {
  globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
};
