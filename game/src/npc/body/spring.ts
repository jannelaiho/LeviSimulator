export interface Spring {
  x: number;
  v: number;
}

export function spring(s: Spring, target: number, stiffness: number, damping: number, dt: number): void {
  const steps = Math.max(1, Math.ceil(dt / 0.017));
  const h = dt / steps;
  for (let i = 0; i < steps; i++) {
    s.v += (stiffness * stiffness * (target - s.x) - 2 * damping * stiffness * s.v) * h;
    s.x += s.v * h;
  }
}
