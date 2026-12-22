import { body, SLOT } from "../kit.mjs";

/** Paint for a coat with several soft markings on one ground colour: the strongest one shows. */
export function marks(ground, ...found) {
  let top = [ground, 0];
  for (const m of found) if (m[1] > top[1]) top = m;
  return [ground, top[0], Math.min(1, top[1])];
}

/** Presses a shape flat towards the plane z = `at`, so that a cone becomes an ear. */
export const flat = (f, at, k) => (x, y, z) => f(x, y, at + (z - at) / k) * k;

/** A lower jaw of its own, so that the mouth really opens: `shape` runs from inside the cheeks to the chin. */
export const jaw = (shape, lo, hi, chin = SLOT.pale) =>
  body({ solids: [["jaw", shape, 0.001]], lo, hi, cell: 0.004, tris: 70, err: 0.04, paint: (_p, n) => [chin, SLOT.dark, n[1] > 0.45 ? 1 : 0] });
