// Preloaded by unit.mjs --random 0.999: shows what a test does when every random timer is at its shortest or longest.
const value = Number(process.env.UNIT_RANDOM);
const STEP = 1e-9;
const STEPS = 100_000;
let calls = 0;
// a billionth more each time, since ids made from equal numbers would be equal too
Math.random = () => Math.min(value + (calls++ % STEPS) * STEP, 1 - Number.EPSILON / 2);
