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
