// Stand-ins for starting any feature: a page, the real map with its heights and roads but no houses, and scenes that put the player in different places.
import { readFileSync } from "node:fs";
import { installBeasts } from "./beasts.mjs";
import { installBody } from "./body.mjs";
import { installBrowserStubs, memStorage, noop } from "./browser.mjs";
import { build } from "./build.mjs";
import { anything, element, installPanelPage } from "./featureCtx.mjs";
import { globs } from "./globs.mjs";
import { ROOT, WORLD_DIR } from "./world.mjs";

const BUNDLE = "features-bundle.js";

const STAGE_EXPORTS = `
export * as THREE from "three";
export { FEATURES } from "./src/features/registry.ts";
export { LATE_FEATURES } from "./src/features/late.ts";
export { FeatureHost } from "./src/features/host.ts";
export { fileOrder } from "./src/features/pick.ts";
export { placeNow, setPlace } from "./src/features/place.ts";
export { groomedHook, setGroomedHook } from "./src/fx/snowDepth.ts";
export { counterExtras } from "./src/ui/counterExtras.ts";
export { Net } from "./src/net/index.ts";
export { Avatar } from "./src/player/avatar.ts";
export { Wheels } from "./src/player/wheels.ts";
export { QuestSystem } from "./src/quests/index.ts";
export { Scores } from "./src/scores/index.ts";
export { newState, TIME_SCALE } from "./src/sim/state.ts";
export { driveOf } from "./src/sim/vehicleBase.ts";
export { makeVehicle } from "./src/sim/vehicle.ts";
export { makeSimWorld } from "./src/player/worldAdapter.ts";
export { available, placeOfAction, registered } from "./src/player/actions.ts";
export { Heightfield } from "./src/world/terrain.ts";
export { WorldQueries } from "./src/world/queries.ts";
export { installBody } from "./src/npc/body/mesh.ts";
export { BEASTS } from "./src/npc/beast/list.ts";
export { installBeast } from "./src/npc/beast/data.ts";
`;

/** `style` is the folder of an art style, which has to be in place before the game's modules load. */
export async function bundleFeatures(style) {
  const first = `import { useArtStyle } from "./src/art/hooks.ts"; import style from "./src/art/${style}/index.ts"; useArtStyle(style);`;
  const out = await build({
    stdin: { contents: `import "first";${STAGE_EXPORTS}`, resolveDir: ROOT, loader: "ts" },
    bundle: true,
    format: "esm",
    platform: "node",
    write: false,
    logLevel: "silent",
    loader: { ".css": "text", ".glsl": "text", ".svg": "text" },
    plugins: [
      globs,
      {
        name: "style-first",
        setup(b) {
          b.onResolve({ filter: /^first$/ }, () => ({ path: "first", namespace: "stage" }));
          const showList = (filter, line) => b.onLoad({ filter }, ({ path }) => ({ contents: `${readFileSync(path, "utf8")}\n${line}`, loader: "ts" }));
          showList(/\/src\/player\/actions\.ts$/, "export const registered = actions; export const placeOfAction = placed;");
          showList(/\/src\/fx\/snowDepth\.ts$/, "export const groomedHook = () => groomedAt;");
          showList(/\/src\/ui\/counterExtras\.ts$/, "export const counterExtras = extras;");
          b.onLoad({ filter: /.*/, namespace: "stage" }, () => ({ contents: first, resolveDir: ROOT, loader: "ts" }));
        },
      },
    ],
    define: { "import.meta.env": '{"DEV":false}', "import.meta.url": '"http://localhost/"' },
  });
  // the name keeps the whole bundle out of every line of an error's stack
  const code = `${out.outputFiles[0].text}\n//# sourceURL=${BUNDLE}`;
  const sourceOf = sourceFinder(code.split("\n"));
  const M = await import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`).catch((e) => {
    throw new Error(`the features did not load: ${e.message} (${sourceOf(e)})`);
  });
  installBody(M);
  installBeasts(M);
  return { M, sourceOf };
}

/** The source file and line of code where an error was thrown, read from the file names that the bundler leaves in the bundle. */
const sourceFinder = (lines) => (error) => {
  const at = new RegExp(`${BUNDLE}:(\\d+)`).exec(error?.stack ?? "");
  if (!at) return "";
  let i = Number(at[1]) - 1;
  const code = lines[i].trim().slice(0, 120);
  while (i > 0 && !/^\/\/ (src|\.\.|node_modules)\//.test(lines[i])) i--;
  return `${lines[i].slice(3)}: ${code}`;
};

/** A page whose clock and timers move only with `pass`. As in a browser, only an animation frame's callback gets the clock. The network never answers. */
export function installPage() {
  installBrowserStubs({ storage: memStorage() });
  installPanelPage();
  Object.assign(document, {
    getElementById: () => element("div"),
    querySelector: () => element("div"),
    querySelectorAll: () => [],
    createTreeWalker: () => ({ nextNode: () => null }),
    hasFocus: () => true,
    removeEventListener: noop,
    documentElement: element("html"),
  });
  const observer = class {
    observe() {}
    disconnect() {}
  };
  Object.assign(globalThis, {
    getComputedStyle: () => ({ getPropertyValue: () => "" }),
    Node: { TEXT_NODE: 3, ELEMENT_NODE: 1 },
    NodeFilter: { SHOW_TEXT: 4 },
    Option: class {},
    Worker: class {
      postMessage() {}
      addEventListener() {}
      terminate() {}
    },
    MutationObserver: observer,
    ResizeObserver: observer,
    innerWidth: 1200,
    innerHeight: 800,
    devicePixelRatio: 1,
    fetch: () => new Promise(noop),
  });

  let now = 1000;
  let made = 0;
  const timers = new Map();
  performance.now = () => now;
  const start =
    (every, frame = false) =>
    (fn, ms) => {
      timers.set(++made, { fn, frame, at: now + (ms || 0), every: every ? Math.max(1, ms || 0) : 0 });
      return made;
    };
  globalThis.setTimeout = start(false);
  globalThis.setInterval = start(true);
  globalThis.clearTimeout = globalThis.clearInterval = (id) => timers.delete(id);
  const nextFrame = start(false, true);
  globalThis.requestAnimationFrame = (fn) => nextFrame(fn, 16);
  globalThis.cancelAnimationFrame = globalThis.clearTimeout;
  let seed = 1;
  Math.random = () => ((seed = (seed * 48271) % 2147483647) - 1) / 2147483646;
  return {
    /** Runs what falls due, earliest first, through `attempt`; one callback at most `most` times, so that a long jump stays cheap. */
    pass(ms, attempt, most = Infinity) {
      const end = now + ms;
      const runs = new Map();
      for (;;) {
        let id = 0;
        for (const [k, t] of timers) if (t.at <= end && (!id || t.at < timers.get(id).at)) id = k;
        if (!id) break;
        const t = timers.get(id);
        const n = (runs.get(t.fn) ?? 0) + 1;
        runs.set(t.fn, n);
        now = Math.max(now, t.at);
        if (t.every && n < most) t.at += t.every;
        else timers.delete(id);
        if (n <= most) attempt(t.fn, t.frame ? now : undefined);
      }
      now = end;
    },
    clear: () => timers.clear(),
  };
}

export function buildStage(M) {
  const { THREE } = M;
  const read = (file) => readFileSync(WORLD_DIR + file);
  const meta = JSON.parse(read("meta.json"));
  const features = JSON.parse(read("features.json"));
  const heights = read(meta.heightFile);
  const hf = new M.Heightfield(meta, heights.buffer.slice(heights.byteOffset, heights.byteOffset + heights.byteLength));
  const q = new M.WorldQueries(features, meta.size / 2);
  const world = anything({
    meta,
    features,
    heightAt: (x, z) => hf.heightAt(x, z),
    normalAt: (x, z, out = new THREE.Vector3()) => hf.normalAt(x, z, out),
    pisteAt: (x, z) => q.pisteAt(x, z),
    isOnRoad: (x, z) => q.isOnRoad(x, z),
    isOnPath: (x, z) => q.isOnPath(x, z),
    collide: () => false,
    climbShapes: (_x, _z, _r, out) => out,
    stats: anything({ square: [0, 0] }),
    roofs: new Map(),
    windows: new Map(),
    doors: [],
    fanCannons: [],
    root: new THREE.Group(),
    roofMaterial: new THREE.MeshLambertMaterial(),
  });
  const venue = features.venues[0];
  const [x, z] = venue.door;

  /** A fresh player with everything a feature asks for; `scenes` are run in this order, each on the state the one before left. */
  return () => {
    const state = M.newState(x, z, 1);
    const p = state.player;
    p.y = hf.heightAt(x, z);
    const simWorld = M.makeSimWorld(world);
    let happening = true;
    let playing = false;
    const active = (now, kind = "market") =>
      happening
        ? { id: `1:${kind}:0`, kind, icon: "", title: "Happening", place: venue.name, blurb: "", x, z, start: now - 5, end: now + 60, announce: now - 30 }
        : null;
    const all = (now) => (happening ? [active(now)] : []);
    const handles = {
      net: anything({
        selfId: 1,
        remotes: anything({ map: new Map(), serverNow: () => Date.now() }),
        listenQuest: () => noop,
      }),
      events: anything({ rules: anything({ active, around: all, plan: () => all(state.time) }) }),
    };
    const handle = (name) => (handles[name] ??= anything());
    const own = {
      world,
      simWorld,
      scene: new THREE.Scene(),
      camera: new THREE.PerspectiveCamera(),
      app: document.body,
      commands: [],
      npcs: anything({ extras: [] }),
      playing: () => playing,
      active: () => playing,
      get: handle,
      maybe: handle,
    };
    const onFoot = () => Object.assign(p, { mode: "walk", venueId: null });
    const scenes = {
      "on the title screen": () => ({ playing: false, paused: true, active: false }),
      "on foot"() {
        playing = true;
      },
      inside() {
        Object.assign(p, { mode: "inside", venueId: venue.id });
        state.interior = { id: venue.id, x: 0, y: 0, z: 0, yaw: 0, seat: -1 };
      },
      driving() {
        onFoot().mode = "drive";
        state.interior = null;
        const drive = M.driveOf(state);
        const car = M.makeVehicle(state, "car", p.x, p.z, 0, "#ffffff", simWorld);
        if (!drive.vehicles.includes(car)) drive.vehicles.push(car);
        drive.current = car.id;
      },
      "on foot with nothing happening"() {
        onFoot();
        M.driveOf(state).current = -1;
        happening = false;
      },
    };
    return { state, own, scenes, pos: new THREE.Vector3(p.x, p.y, p.z) };
  };
}
