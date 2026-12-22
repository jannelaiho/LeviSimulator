// Runs in the page before any game code. Playwright sends it as source, so it may use nothing from this module's scope.
export function installSeed(win, { seed, stepMs, date }) {
  const nativeRaf = win.requestAnimationFrame.bind(win);
  const realNow = win.performance.now.bind(win.performance);
  const NativeDate = win.Date;
  const epoch = new NativeDate(date).getTime();

  let state = 0;
  const reseed = () => {
    state = seed >>> 0;
  };
  reseed();
  // audio starts on the first touch and draws many random numbers, before or after a click rolls the player's look
  win.addEventListener("click", reseed, true);
  win.Math.random = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), state | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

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

  let running = false;
  let left = 0;
  let stopWhen = null;
  let stopped = null;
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
    due = queue;
    queue = new Map();
    for (const [n, fn] of due) {
      due.delete(n);
      try {
        fn(clock);
      } catch (e) {
        win.reportError(e);
      }
    }
  };
  nativeRaf(frame);

  win.__seed = {
    realNow,
    run,
    pause,
    // the intro takes a different number of frames each run, so everything starts again from a fixed point after it
    restart(atMs) {
      if (clock > atMs) throw new Error(`the page ran past ${atMs} ms before the seeded start`);
      clock = dateFrom = atMs;
      reseed();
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
