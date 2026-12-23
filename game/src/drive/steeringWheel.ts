/** metres from the driver's seat (`seatY` and `seatZ` of a car's shape), so that one pose holds the wheel of every car */
export const STEERING_WHEEL = { x: -0.38, up: 0.19, ahead: 0.37, r: 0.16, tilt: 0.45 };

/** radians: as far as both hands stay where they hold the wheel */
const FULL_LOCK = 1.05;

/** How far the wheel is turned, seen from the driver: positive is to the left. */
export function wheelTurn(steer: number): number {
  return -Math.max(-1, Math.min(1, steer)) * FULL_LOCK;
}
