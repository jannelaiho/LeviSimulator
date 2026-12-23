// Work that three.js does for every draw call and that no change to the game's own code touches.
const PER_DRAW = /^(bindVertexArray|getBindingState|needsUpdate|renderObject|setMaterial|WebGLRenderer\.renderBufferDirect)$/;
const ENOUGH_CALLS = 100;

export const isPerDraw = (functionName) => PER_DRAW.test(functionName);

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
