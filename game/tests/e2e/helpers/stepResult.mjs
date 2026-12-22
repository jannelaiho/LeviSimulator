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
 * Runs steps and reports each under its name. From here on an error that no one awaited fails the step it came from
 * (or is added to the last step's report when that has ended) and does not end the process.
 */
export function stepRunner(report) {
  let last = null;
  const late = (e) => {
    const text = `ERROR in the background: ${e?.stack ?? e}`;
    if (last?.fail) return last.fail(text);
    if (last) last.text = `${last.text}\n${text}`;
    report(last?.name ?? "background", last?.text ?? text);
  };
  for (const event of ["uncaughtException", "unhandledRejection"]) {
    process.removeAllListeners(event);
    process.on(event, late);
  }
  return async (name, work) => {
    const step = { name, text: "", fail: null };
    last = step;
    step.text = await new Promise((resolve) => {
      step.fail = resolve;
      Promise.resolve()
        .then(work)
        .then(
          (result) => resolve(formatResult(result)),
          (e) => resolve(`ERROR ${e?.stack ?? e}`),
        );
    });
    step.fail = null;
    report(name, step.text);
  };
}
