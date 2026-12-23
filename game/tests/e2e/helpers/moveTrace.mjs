/**
 * Runs in the page after a frame. `bodies` are the people, animals and cars that others can bump into, as kind, x, y, z and
 * heading; skiers at speed are not among them, but like everybody drawn they are in `bones`, the sum of all numbers that people are drawn from.
 */
export function traceFrame({ npcs }) {
  const { body } = npcs.batch;
  const { data, width } = body.bones.value.image;
  let bones = 0;
  for (let i = 0; i < body.n * width * 4; i++) bones += data[i];
  if (!Number.isFinite(bones)) throw new Error("--trace: the bones are not where helpers/moveTrace.mjs looks for them");
  const bodies = npcs.collisionBodies.map((b) => ["honkT" in b ? "car" : (b.kind ?? "person"), b.x, b.y, b.z, b.yaw]);
  return { drawn: body.n, bones, bodies };
}

/** One frame a line, so that `diff` and `cmp` name the first frame that differs. */
export const traceText = (frames) => `[\n${frames.map((frame) => JSON.stringify(frame)).join(",\n")}\n]\n`;
