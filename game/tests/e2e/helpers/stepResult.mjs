import { AsyncLocalStorage } from "node:async_hooks";
import { writeFileSync } from "node:fs";
import path from "node:path";

const PICTURES = [
  ["png", [0x89, 0x50, 0x4e, 0x47]],
  ["jpg", [0xff, 0xd8, 0xff]],
];

/** A step's result as text. A picture, such as what lib.shot returns, goes to `save(bytes, extension)`, which answers with its file; other bytes become their size. */
export const formatResult = (result, save) =>
  JSON.stringify(
    result ?? "done",
    function (key, value) {
      const raw = this[key]; // a Buffer's toJSON has already run on `value`
      if (!ArrayBuffer.isView(raw) && !(raw instanceof ArrayBuffer)) return value;
      const bytes = ArrayBuffer.isView(raw) ? Buffer.from(raw.buffer, raw.byteOffset, raw.byteLength) : Buffer.from(raw);
      const size = `${Math.round(bytes.length / 1024)} kB`;
      const kind = PICTURES.find(([, magic]) => magic.every((b, i) => bytes[i] === b))?.[0];
      return kind ? `[picture, ${size}: ${save(bytes, kind)}]` : `[bytes, ${size}]`;
    },
    1,
  );

const PRINT_LIMIT = 100_000;
const PRINT_HEAD = 2000;

const cutLong = (text, file) => {
  if (text.length <= PRINT_LIMIT) return text;
  writeFileSync(file, text);
  return `${text.slice(0, PRINT_HEAD)}\nCUT: ${Math.round(text.length / 1000)} kB in all, the first ${PRINT_HEAD / 1000} kB shown, the rest is in ${file}. Return pictures as fields of an object, never as text.`;
};

/** Saves the pictures of one step as `<name>-<n>.<extension>` in `dir`. */
export function pictureSaver(dir, name) {
  let n = 0;
  return (bytes, extension) => {
    const file = path.join(dir, `${name}-${++n}.${extension}`);
    writeFileSync(file, bytes);
    return file;
  };
}

/** The console warnings and errors of the pages that carry an Error, each text once, since the last `take`. */
export function pageFaults() {
  const seen = new Set();
  return {
    add(who, type, text) {
      if ((type === "warning" || type === "error" || type === "pageerror") && (type === "pageerror" || /Error\b/.test(text)))
        seen.add(`PAGE ${who}: ${text.split("\n")[0]}`);
    },
    take() {
      const lines = [...seen].join("\n");
      seen.clear();
      return lines || null;
    },
  };
}

/** A step that takes too long fails, but cannot be stopped: `line` names those still running. */
export function stepLimit(ms) {
  const running = new Set();
  return {
    run(name, work) {
      let timer;
      const entry = { name }; // a rerun of a step still running has the same name
      running.add(entry);
      const done = Promise.resolve(work).finally(() => running.delete(entry));
      const late = new Promise((_, no) => {
        timer = setTimeout(() => no(new Error(`the step took more than ${Math.round(ms / 60_000)} minutes`)), ms);
      });
      return Promise.race([done, late]).finally(() => clearTimeout(timer));
    },
    line: () =>
      running.size
        ? `WARNING still running after its time limit: ${[...running].map((r) => r.name).join(", ")}. Its key presses land in later steps too.`
        : null,
  };
}

export class RunStopped extends Error {
  constructor() {
    super("CUT OFF: the run was stopped before this ended");
  }
}

/** Looks for a stop all the time, also during work that never ends: `race(work)` then throws RunStopped and `signal` aborts. */
export function stopWatch(asked, everyMs = 300) {
  const stop = new AbortController();
  const stopped = new Promise((_, no) => {
    const timer = setInterval(() => {
      if (!asked()) return;
      clearInterval(timer);
      no(new RunStopped());
      stop.abort();
    }, everyMs);
    timer.unref();
  });
  stopped.catch(() => {});
  return { signal: stop.signal, race: (work) => Promise.race([work, stopped]) };
}

/**
 * Runs steps and reports each under its name. From here on an error that no one awaited goes into the report of the step
 * that caused it, also when that has ended, and does not end the process. `warn` gives a line to add after the step, or null.
 * The pictures a step returns are saved in `dir`.
 */
export function stepRunner(report, dir) {
  const running = new AsyncLocalStorage();
  const latest = new Map();
  let last = null;
  let cutOff = false; // what fails after that fails because the browser closes
  const cut = (text, name) => cutLong(text, path.join(dir, `${name}-full.txt`));
  const tell = ({ name, errors, result }) => report(name, cut([...errors, result].join("\n"), name));
  const late = (e) => {
    if (cutOff) return;
    const cause = running.getStore();
    const known = cause && latest.get(cause.name) === cause;
    const step = known ? cause : last;
    const text = `ERROR in the background${known ? "" : " (perhaps of an earlier step)"}: ${e?.stack ?? e}`;
    if (!step) return report("background", cut(text, "background"));
    step.errors.push(text);
    if (step.result !== null) tell(step);
  };
  for (const event of ["uncaughtException", "unhandledRejection"]) {
    process.removeAllListeners(event);
    process.on(event, late);
  }
  return async (name, work, warn = async () => null) => {
    const step = { name, errors: [], result: null };
    last = step;
    latest.set(name, step);
    step.result = await running.run(step, async () => {
      try {
        return formatResult(await work(), pictureSaver(dir, name));
      } catch (e) {
        if (e instanceof RunStopped) {
          cutOff = true;
          return e.message;
        }
        return `ERROR ${e?.stack ?? e}`;
      }
    });
    const warning = await warn();
    if (warning) step.errors.push(warning);
    tell(step);
  };
}
