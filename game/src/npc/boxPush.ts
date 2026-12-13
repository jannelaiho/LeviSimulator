/**
 * Pushes the point out of an oriented box (footprint [half width, front, back] from the box's centre) and takes its
 * speed into the box away; `v` > 0.2 also slides it sideways off the nose. A point farther than `reach` is skipped
 * without work.
 */
export function boxPush(
  p: { x: number; z: number; vx?: number; vz?: number },
  x: number,
  z: number,
  yaw: number,
  f: [number, number, number],
  r: number,
  v = 0,
  reach = 9,
): boolean {
  const dx = p.x - x,
    dz = p.z - z;
  if (Math.abs(dx) > reach || Math.abs(dz) > reach) return false;
  const fx = -Math.sin(yaw),
    fz = -Math.cos(yaw),
    rx = Math.cos(yaw),
    rz = -Math.sin(yaw);
  const off = (f[1] - f[2]) / 2;
  const lf = dx * fx + dz * fz - off,
    lr = dx * rx + dz * rz;
  const hl = (f[1] + f[2]) / 2 + r,
    hw = f[0] + r;
  if (Math.abs(lf) >= hl || Math.abs(lr) >= hw) return false;
  let nx: number, nz: number, k: number;
  if (hl - Math.abs(lf) < hw - Math.abs(lr)) {
    k = (hl - Math.abs(lf)) * Math.sign(lf || 1);
    nx = fx;
    nz = fz;
    if (v > 0.2 && lf > 0) {
      const side = Math.sign(lr || 1) * Math.min(Math.abs(k) * 0.8, hw - Math.abs(lr));
      p.x += rx * side;
      p.z += rz * side;
    }
  } else {
    k = (hw - Math.abs(lr)) * Math.sign(lr || 1);
    nx = rx;
    nz = rz;
  }
  p.x += nx * k;
  p.z += nz * k;
  if (p.vx !== undefined && p.vz !== undefined) {
    const sx = nx * Math.sign(k),
      sz = nz * Math.sign(k);
    const vn = p.vx * sx + p.vz * sz;
    if (vn < 0) {
      p.vx -= sx * vn;
      p.vz -= sz * vn;
    }
  }
  return true;
}
