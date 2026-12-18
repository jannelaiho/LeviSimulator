// SLED_TAG 0x600000 (bits 20..23 = 0110) is ignored by old clients and passed by old servers; bits 8..19 hold the driver id for passengers.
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
  towedBy: number;
}

const s6 = (v: number) => (v & 32 ? v - 64 : v);
const s4 = (v: number) => (v & 8 ? v - 16 : v);

export function sledToWire(w: Partial<SledWire> & { kind: 0 | 1 }): number {
  if (w.towedBy != null && w.towedBy >= 0) return SLED_TAG | (w.kind & 1) | 6 | (((w.color ?? 0) & 7) << 5) | ((w.towedBy & 0xfff) << 8);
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
  if ((v & 6) === 6) {
    return {
      kind: (v & 1) as 0 | 1,
      carry: false,
      passenger: false,
      driver: 0,
      brake: false,
      flat: false,
      color: (v >> 5) & 7,
      spinRate: 0,
      lean: 0,
      towedBy: (v >> 8) & 0xfff,
    };
  }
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
    towedBy: -1,
  };
}
