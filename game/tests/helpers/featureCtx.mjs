import { build } from "./build.mjs";
import { ctx2d, installBrowserStubs, memStorage } from "./browser.mjs";

/** A value that answers every call and property, for the parts of the game a test does not look at. */
export const anything = (own = {}) =>
  new Proxy(() => {}, {
    get: (_t, k) =>
      k in own
        ? own[k]
        : k === Symbol.iterator
          ? () => [anything(), anything(), anything(), anything()][Symbol.iterator]()
          : k === Symbol.toPrimitive
            ? () => 0
            : k === "then"
              ? undefined
              : anything(),
    apply: () => anything(),
    set: (_t, k, v) => ((own[k] = v), true),
  });

/** An element or canvas that takes whatever a card or panel does to it and holds nothing. */
export const element = (tag) =>
  anything({
    tagName: tag.toUpperCase(),
    children: [],
    childNodes: [],
    textContent: "",
    innerHTML: "",
    className: "",
    value: "",
    width: 1,
    height: 1,
    querySelectorAll: () => [],
    contains: () => false,
    getContext: () => ctx2d(),
    toDataURL: () => "",
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }),
  });

/** Gives the stand-in browser a page that cards and panels can be mounted on. `loadFeature` does this itself. */
export function installPanelPage() {
  Object.assign(document, {
    createElement: element,
    createElementNS: (_ns, tag) => element(tag),
    createTextNode: () => element("text"),
    head: element("head"),
    body: element("body"),
  });
}

/** A context made of `own` alone, where any other `on…` hook does nothing: a new hook in the game needs no test edits. */
export const fakeContext = (own) => new Proxy(own, { get: (t, k) => (k in t || !/^on[A-Z]/.test(String(k)) ? t[k] : () => {}) });

/** Bundles modules (paths from `game/`), with a stand-in browser. Returns their exports and the storage. */
export async function loadFeature(contents, options = {}) {
  const storage = memStorage();
  installBrowserStubs({ storage });
  installPanelPage();
  const out = await build({
    stdin: { contents, resolveDir: new URL("../..", import.meta.url).pathname, loader: "ts" },
    bundle: true,
    format: "esm",
    platform: "neutral",
    mainFields: ["module", "main"],
    loader: { ".glsl": "text", ".css": "text" },
    write: false,
    logLevel: "silent",
    ...options,
  });
  const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
  return { M, storage };
}

/** Mounts a feature on stand-ins (which answer every question with yes: pass what the test depends on); `own` replaces parts of the context and `handles` what `get` returns. */
export function mountFeature(feature, state, { own = {}, handles = {} } = {}) {
  const frames = [];
  const toasts = [];
  const debug = {};
  const ctx = anything({
    state: () => state,
    playing: () => true,
    get: (name) => handles[name] ?? anything(),
    maybe: (name) => handles[name],
    onFrame: (_phase, fn) => frames.push(fn),
    toast: (text) => toasts.push(text),
    debug: (name, value) => (debug[name] = value),
    ...own,
  });
  const handle = feature.mount(ctx);
  let clock = 0;
  const run = (seconds, dt = 0.1, over = {}) => {
    for (let t = 0; t < seconds; t += dt) {
      clock += dt;
      for (const fn of frames) fn({ dt, clock, state, playing: true, paused: false, active: true, bg: false, ...over });
    }
  };
  return { handle, run, toasts, debug };
}
