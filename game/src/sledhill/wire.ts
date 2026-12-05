/**
 * (sled) Sleds on the wire. WireState.vcol is free in mode "ski" (unless an XC code, bit 23) and in mode "walk"
 * (unless a reindeer, MOUNT_TAG 0x500000). Sledding sends SLED_TAG = 0x600000 (bits 20..23 = 0110: never an XC code,
 * never a mount code, so today's server passes it through unchanged and old clients ignore it):
 *
 *   bit 0      kind (0 toboggan, 1 snow tube)
 *   bit 1      carried (mode "walk": towing / holding it)
 *   bit 2      passenger (sitting behind someone; bits 8..19 = the driver's player id)
 *   bit 3      heels in (braking)
 *   bit 4      lying flat
 *   bits 5..7  colour index
 *   bits 8..13 tube spin rate, 6-bit two's complement x 0.25 rad/s (not a passenger)
 *   bits 14..17 lean, 4-bit two's complement / 7 (not a passenger)
 *
 * Riding is mode "ski" + F.seated (old clients: a butt-slide). No worker change.
 */
export const SLED_TAG = 0x600000;
export const SLED_TAG_MASK = 0xf00000;

export interface SledWire {
  kind: 0 | 1;
  carry: boolean;
  passenger: boolean;
  driver: number;
  brake: boolean;
  flat: boolean;
  color: number;
  spinRate: number;
  lean: number;
}

const s6 = (v: number) => (v & 32 ? v - 64 : v);
const s4 = (v: number) => (v & 8 ? v - 16 : v);

export function sledToWire(w: Partial<SledWire> & { kind: 0 | 1 }): number {
  let v = SLED_TAG | (w.kind & 1) | (w.carry ? 2 : 0) | (w.passenger ? 4 : 0) | (w.brake ? 8 : 0) | (w.flat ? 16 : 0) | (((w.color ?? 0) & 7) << 5);
  if (w.passenger) v |= ((w.driver ?? 0) & 0xfff) << 8;
  else {
    const sp = Math.max(-31, Math.min(31, Math.round((w.spinRate ?? 0) / 0.25)));
    const ln = Math.max(-7, Math.min(7, Math.round((w.lean ?? 0) * 7)));
    v |= (sp & 63) << 8;
    v |= (ln & 15) << 14;
  }
  return v;
}

export function sledFromWire(v: number): SledWire | null {
  if ((v & SLED_TAG_MASK) !== SLED_TAG) return null;
  const passenger = (v & 4) !== 0;
  return {
    kind: (v & 1) as 0 | 1,
    carry: (v & 2) !== 0,
    passenger,
    driver: passenger ? (v >> 8) & 0xfff : 0,
    brake: (v & 8) !== 0,
    flat: (v & 16) !== 0,
    color: (v >> 5) & 7,
    spinRate: passenger ? 0 : s6((v >> 8) & 63) * 0.25,
    lean: passenger ? 0 : s4((v >> 14) & 15) / 7,
  };
}
