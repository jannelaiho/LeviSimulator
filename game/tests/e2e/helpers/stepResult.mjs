import { AsyncLocalStorage } from "node:async_hooks";

/** A step's result as text. A picture, such as what lib.shot returns, becomes its size instead of a list of its bytes. */
export const formatResult = (result) =>
  JSON.stringify(
    result ?? "done",
    function (key, value) {
      const raw = this[key]; // a Buffer's toJSON has already run on `value`
      return ArrayBuffer.isView(raw) || raw instanceof ArrayBuffer ? `[picture, ${Math.round(raw.byteLength / 1024)} kB]` : value;
    },
    1,
  );

/**
 * Runs steps and reports each under its name. From here on an error that no one awaited goes into the report of the step
 * that caused it, also when that has ended, and does not end the process. `warn` gives a line to add after the step, or null.
 */
export function stepRunner(report) {
  const running = new AsyncLocalStorage();
  const latest = new Map();
  let last = null;
  const tell = ({ name, errors, result }) => report(name, [...errors, result].join("\n"));
  const late = (e) => {
    const cause = running.getStore();
    const known = cause && latest.get(cause.name) === cause;
    const step = known ? cause : last;
    const text = `ERROR in the background${known ? "" : " (perhaps of an earlier step)"}: ${e?.stack ?? e}`;
    if (!step) return report("background", text);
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
        return formatResult(await work());
      } catch (e) {
        return `ERROR ${e?.stack ?? e}`;
      }
    });
    const warning = await warn();
    if (warning) step.errors.push(warning);
    tell(step);
  };
}
