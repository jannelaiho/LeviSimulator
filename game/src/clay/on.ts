export const CLAY = typeof location === "undefined" || new URLSearchParams(location.search).get("style") !== "today";
export const CLAY_FPS = 12;
export const CLAY_STEP = { value: new Float32Array(4) };
export function clayTick(): number {
  const step = Math.floor((performance.now() / 1000) * CLAY_FPS);
  CLAY_STEP.value[0] = step % 1000;
  return step;
}
