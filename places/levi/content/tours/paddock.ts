export const PADDOCK_R = 12.5;

/** The way in is the open section of the fence just north of due east. */
const GATE = -Math.PI / 22;
const ROUND_R = PADDOCK_R + 2.5;
const BY_FENCE_R = PADDOCK_R + 7;
const ROUND_STEP = 0.4;
const LINED_UP = 0.07;

/** Where a reindeer outside the fence walks next to get in through the gate. All from the middle of the paddock. */
export function wayHome(x: number, z: number, out: { x: number; z: number }): void {
  const r = Math.hypot(x, z);
  const off = Math.atan2(z, x) - GATE;
  let to = GATE;
  let at = ROUND_R;
  if (r < BY_FENCE_R) {
    const round = Math.atan2(Math.sin(off), Math.cos(off));
    if (Math.abs(round) < LINED_UP) at = PADDOCK_R - 8;
    else to = GATE + Math.sign(round) * Math.max(0, Math.abs(round) - (r < ROUND_R - 1 ? 0 : ROUND_STEP));
  }
  out.x = Math.cos(to) * at;
  out.z = Math.sin(to) * at;
}
