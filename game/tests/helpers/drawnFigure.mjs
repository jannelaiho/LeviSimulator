import assert from "node:assert/strict";

/** Add this to the bundle under test and hand the bundle to `drawFigure`. */
export const DRAWN_FIGURE = `
export { moved } from "./src/npc/body/motion.ts";
export { FARM, newArmFrame, newBodyFrame, placeArm, placeFigure } from "./src/npc/skeleton.ts";
export { Vector3 } from "three";
`;

/** A moment no run gets to: `drawnMotion` drops a motion older than now, and breath and sway must not depend on how long a test has run. */
const MOMENT = 100_000;

/**
 * Places a figure as `CharacterBatch.addBody` draws it, with the weight, breath and lifted shoulders that `moved` lays over the pose.
 * `placeFigure` alone leaves those out. `motions` keeps the springs of a figure that is followed from frame to frame. `time` is in seconds.
 */
export function drawFigure(M, pose, look, { x = 0, y = 0, z = 0, yaw = 0, time = MOMENT, motions = new WeakMap() } = {}) {
  const motion = M.moved(motions, pose, look, time);
  const body = M.newBodyFrame();
  assert.equal(M.placeFigure(body, x, y, z, yaw, pose, look), motion, "the figure is placed with the motion of this very moment");
  const arm = (left) => {
    const frame = M.newArmFrame();
    M.placeArm(frame, body.torso, motion.pose, left, look.bulk, motion);
    return frame;
  };
  return {
    body,
    motion,
    arm,
    /** Where something `past` metres beyond the wrist is, `ahead` of the palm. */
    hand: (left, past = 0, ahead = 0) => new M.Vector3(0, -M.FARM - past, -ahead).applyMatrix4(arm(left).fore),
  };
}
