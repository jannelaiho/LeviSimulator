import { clamp } from "../npc/rng";

/** Pi times 3: a car on tired dampers dips and rises about one and a half times a second. */
const STIFFNESS = (Math.PI * 3) ** 2;
const DAMPING = 2 * 0.35 * Math.PI * 3;
/** Radians for each m/s². */
const DIVE = 0.0075;
const LEAN = 0.012;
const MOST_DIVE = 0.05;
const MOST_LEAN = 0.065;
const HARDEST = 12;
/** Speeds change 60 times a second, which a faster screen sees as jolts with nothing between them. */
const SMOOTH_S = 0.05;
const SPRING_STEP = 1 / 60;
const STEER_EASE = 8;
const MOST_STEER = 0.55;
const STEER_FROM_MS = 1.5;

/** How a vehicle's body moves on its springs and how far its wheels have turned. Angles have the signs of a vehicle's own "YXZ" rotation. */
export interface BodyMotion {
  /** Nose up is positive. */
  dive: number;
  diveV: number;
  /** Right side up is positive. */
  lean: number;
  leanV: number;
  spin: number;
  steer: number;
  speed: number;
  yaw: number;
  /** Smoothed: m/s² ahead, and radians per second to the left. */
  faster: number;
  turning: number;
}

export const newMotion = (speed: number, yaw: number): BodyMotion => ({
  dive: 0,
  diveV: 0,
  lean: 0,
  leanV: 0,
  spin: 0,
  steer: 0,
  speed,
  yaw,
  faster: 0,
  turning: 0,
});

/** `softness` 1 is a family car. */
export function stepMotion(m: BodyMotion, speed: number, yaw: number, dt: number, wheelR: number, wheelbase: number, softness = 1): void {
  if (dt <= 0) return;
  const turned = Math.atan2(Math.sin(yaw - m.yaw), Math.cos(yaw - m.yaw)) / dt;
  const fresh = 1 - Math.exp(-dt / SMOOTH_S);
  m.faster += ((speed - m.speed) / dt - m.faster) * fresh;
  m.turning += (turned - m.turning) * fresh;
  const faster = clamp(m.faster, -HARDEST, HARDEST);
  const outwards = clamp(-m.turning * speed, -HARDEST, HARDEST);
  m.speed = speed;
  m.yaw = yaw;
  const dive = clamp(faster * DIVE * softness, -MOST_DIVE, MOST_DIVE);
  const lean = clamp(outwards * LEAN * softness, -MOST_LEAN, MOST_LEAN);
  for (let left = dt; left > 1e-6; left -= SPRING_STEP) {
    const h = Math.min(left, SPRING_STEP);
    m.diveV += ((dive - m.dive) * STIFFNESS - m.diveV * DAMPING) * h;
    m.dive += m.diveV * h;
    m.leanV += ((lean - m.lean) * STIFFNESS - m.leanV * DAMPING) * h;
    m.lean += m.leanV * h;
  }
  if (wheelR > 0) m.spin = (m.spin - (speed / wheelR) * dt) % (Math.PI * 2);
  const steer = Math.abs(speed) < 0.3 ? m.steer : Math.atan((m.turning * wheelbase) / (Math.sign(speed) * Math.max(STEER_FROM_MS, Math.abs(speed))));
  m.steer += (clamp(steer, -MOST_STEER, MOST_STEER) - m.steer) * (1 - Math.exp(-STEER_EASE * dt));
}
