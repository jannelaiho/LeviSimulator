export const towLoad = { riders: 0 };

const SPEED_LOSS = 0.08;
const ACCEL_LOSS = 0.2;

export const towSpeedScale = (riders: number): number => Math.max(0.6, 1 - SPEED_LOSS * riders);
export const towAccelScale = (riders: number): number => Math.max(0.4, 1 - ACCEL_LOSS * riders);
