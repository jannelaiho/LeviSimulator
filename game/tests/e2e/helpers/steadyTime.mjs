// Work that three.js does once for every draw call.
const PER_DRAW = /^(bindVertexArray|getBindingState|needsUpdate|setMaterial|WebGLRenderer\.renderBufferDirect)$/;
const ENOUGH_CALLS = 100;

// The shadows have a `renderObject` too, which calls itself and walks objects that nobody draws.
export const isPerDraw = (functionName, caller) => PER_DRAW.test(functionName) || (functionName === "renderObject" && caller === "renderObjects");

/**
 * Script time measured against the machine's own speed in the same run, which raw milliseconds are not: they move by a
 * fifth between equal runs on a shared machine. `steady` is null where too few things are drawn to tell that speed (a room),
 * or where the build is minified, so that no name matches.
 */
export function steadyTime({ busyMs, perDrawMs, calls }) {
  if (calls < ENOUGH_CALLS || perDrawMs <= 0) return { usPerDraw: null, steady: null };
  const usPerDraw = (perDrawMs / calls) * 1000;
  return { usPerDraw: +usPerDraw.toFixed(2), steady: +(busyMs / usPerDraw).toFixed(2) };
}
