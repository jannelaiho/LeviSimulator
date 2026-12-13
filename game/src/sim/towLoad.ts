/**
 * Riders hanging on the player's snowmobile tow rope (src/tow counts them from the other players' wire states). The
 * snowmobile's step reads it, so the sim does not need to import the tow feature or the net.
 */
export const towLoad = { riders: 0 };

/** each towed rider takes this much off the snowmobile's top speed and acceleration */
const SPEED_LOSS = 0.08;
const ACCEL_LOSS = 0.2;

export const towSpeedScale = (riders: number): number => Math.max(0.6, 1 - SPEED_LOSS * riders);
export const towAccelScale = (riders: number): number => Math.max(0.4, 1 - ACCEL_LOSS * riders);
