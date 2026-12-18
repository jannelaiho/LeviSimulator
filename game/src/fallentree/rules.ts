export const WORK = 18;
export const REACH = 5;
export const TRUNK = 10;
export const PRESS_GAP = 0.3;
export const HELPED = 3;
export const SEND_GAP = 0.6;
export const RETRY_GAP = 1;
export const CLEAR_REPEAT = 20;

export function trunkDistance(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax,
    dz = bz - az;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}

export function trunkEnds(x: number, z: number, tx: number, tz: number): [number, number, number, number] {
  const h = TRUNK / 2;
  return [x - tz * h, z + tx * h, x + tz * h, z - tx * h];
}

export function blockers(x: number, z: number, tx: number, tz: number, out: number[]): void {
  const [ax, az, bx, bz] = trunkEnds(x, z, tx, tz);
  for (let i = 0; i <= 6; i++) out.push(ax + ((bx - ax) * i) / 6, az + ((bz - az) * i) / 6);
}

export const fee = (r: number): number => 25 + Math.floor(r * 4) * 5;
