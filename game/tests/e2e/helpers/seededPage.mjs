/** Gives the ids of three.js objects random numbers of their own: how many objects a build makes must not decide the others. A worker has no `randomForIds`. */
export const separateIds = (script) =>
  script.replace(/\bMath\.random\(\)(?=\s*\*\s*(?:0xffffffff|4294967295)\s*\|\s*0)/g, 'Math[Math.randomForIds ? "randomForIds" : "random"]()');

// Runs in the page before any game code. Playwright sends it as source, so it may use nothing from this module's scope.
export function installSeed(win, { seed, stepMs, date, silent = false }) {
  const nativeRaf = win.requestAnimationFrame.bind(win);
  const realNow = win.performance.now.bind(win.performance);
  const NativeDate = win.Date;
  const epoch = new NativeDate(date).getTime();

  const stream = () => {
    let state = seed >>> 0;
    return {
      reseed() {
        state = seed >>> 0;
      },
      next() {
        state = (state + 0x6d2b79f5) | 0;
        let t = Math.imul(state ^ (state >>> 15), state | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
      },
    };
  };
  const { reseed, next } = stream();
  // audio starts on the first touch and draws many random numbers, before or after a click rolls the player's look
  win.addEventListener("click", reseed, true);
  win.Math.random = next;
  // never started again: two objects must not get the same id
  const ids = stream();
  let idsDrawn = false;
  win.Math.randomForIds = () => {
    idsDrawn = true;
    return ids.next();
  };

  // sounds load and end on the browser's own clock and draw from the same random numbers as smoke and sparks
  if (silent) {
    win.AudioContext = class {
      constructor() {
        throw new Error("a seeded picture has no sound");
      }
    };
  }

  // without this the game sends no backup of the save: each one fails in real time and then reads the characters again, which draws random numbers
  win.CompressionStream = undefined;

  let clock = 0;
  let dateFrom = null;
  const today = () => epoch + (dateFrom === null ? 0 : clock - dateFrom);
  win.performance.now = () => clock;
  win.Date = class extends NativeDate {
    constructor(...a) {
      if (a.length) super(...a);
      else super(today());
    }
    static now() {
      return today();
    }
  };

  let queue = new Map();
  let due = new Map();
  let id = 0;
  win.requestAnimationFrame = (fn) => {
    queue.set(++id, fn);
    return id;
  };
  win.cancelAnimationFrame = (n) => {
    queue.delete(n);
    due.delete(n);
  };

  // once the trip has begun timers follow the page clock too; the title screen needs the browser's own, as its frames are held
  const native = { setTimeout: win.setTimeout.bind(win), setInterval: win.setInterval.bind(win), clear: win.clearTimeout.bind(win) };
  const timers = new Map();
  const early = new Map();
  let timerId = 1e9;
  const timer = (nativeSet, repeat) => {
    return (fn, ms = 0, ...args) => {
      const n = ++timerId;
      const every = Math.max(0, Number(ms) || 0);
      const start = () => timers.set(n, { at: clock + every, every: repeat ? Math.max(1, every) : null, call: () => fn(...args) });
      if (dateFrom !== null) start();
      else {
        const call = () => {
          if (!repeat) early.delete(n);
          fn(...args);
        };
        early.set(n, { start, native: nativeSet(call, ms) });
      }
      return n;
    };
  };
  // one that was set before the trip and still waits begins its whole wait again: how much of it was over differs each run
  const takeOverTimers = () => {
    for (const { start, native: n } of early.values()) {
      native.clear(n);
      start();
    }
    early.clear();
  };
  win.setTimeout = timer(native.setTimeout, false);
  win.setInterval = timer(native.setInterval, true);
  win.clearTimeout = win.clearInterval = (n) => {
    if (timers.delete(n)) return;
    native.clear(early.get(n)?.native ?? n);
    early.delete(n);
  };
  const guarded = (fn) => {
    try {
      fn();
    } catch (e) {
      win.reportError(e);
    }
  };
  const fireTimers = () => {
    const ready = [...timers].filter(([, t]) => t.at <= clock).sort((a, b) => a[1].at - b[1].at || a[0] - b[0]);
    for (const [n, t] of ready) {
      if (!timers.has(n)) continue;
      if (t.every === null) timers.delete(n);
      else t.at += t.every;
      guarded(t.call);
    }
  };

  let running = false;
  let left = 0;
  let stopWhen = null;
  let stopped = null;
  let busyMs = 0;
  const pause = () => {
    running = false;
    stopped?.();
    stopped = null;
  };
  const run = (frames, until = null) => {
    left = frames;
    stopWhen = until;
    running = true;
    return new Promise((res) => {
      stopped = res;
    });
  };
  const frame = () => {
    nativeRaf(frame);
    if (!running) return;
    if (left <= 0 || stopWhen?.()) return pause();
    left--;
    clock += stepMs;
    const from = realNow();
    fireTimers();
    due = queue;
    queue = new Map();
    for (const [n, fn] of due) {
      due.delete(n);
      guarded(() => fn(clock));
    }
    busyMs += realNow() - from;
  };
  nativeRaf(frame);

  win.__seed = {
    // of its own: how much was drawn from Math.random before the skiers are made changes with the build
    skiers: seed >>> 0,
    realNow,
    /** the real time all frames run so far have spent in script */
    get busyMs() {
      return busyMs;
    },
    reseed,
    idsDrawn: () => idsDrawn,
    run,
    pause,
    standsStill: () => !running,
    // frames run only while the promise is pending
    async during(promise) {
      void run(Number.POSITIVE_INFINITY);
      try {
        return await promise;
      } finally {
        pause();
      }
    },
    // the intro takes a different number of frames each run, so everything starts again from a fixed point after it
    restart(atMs) {
      if (clock > atMs) throw new Error(`the page ran past ${atMs} ms before the seeded start`);
      clock = dateFrom = atMs;
      takeOverTimers();
      reseed();
    },
    // loading takes a different number of frames each run, and where the clock stands decides by rounding if the film gets one more
    setClock(atMs) {
      if (clock > atMs) throw new Error(`the page ran past ${atMs} ms before the film`);
      clock = atMs;
    },
    // toasts and CSS animations run on the browser's own clock
    settleHud() {
      const toasts = win.document.querySelector(".toasts");
      if (toasts) toasts.style.visibility = "hidden";
      for (const a of win.document.getAnimations()) {
        if (a.effect?.getComputedTiming().endTime === Number.POSITIVE_INFINITY) {
          a.pause();
          a.currentTime = 0;
        } else a.finish();
      }
    },
  };
  void run(Number.POSITIVE_INFINITY, () => !!win.__levi);
}
