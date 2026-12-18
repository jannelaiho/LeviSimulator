import { SLED_TAG, SLED_TAG_MASK } from "../sledhill/wire";

export const TOW_TAG = 0x400000;
export const TOW_TAG_MASK = 0xf00000;

export const towToWire = (driver: number): number => TOW_TAG | ((driver & 0xfff) << 8);
export const towFromWire = (v: number): number => ((v & TOW_TAG_MASK) === TOW_TAG ? (v >> 8) & 0xfff : -1);

export const towerOf = (v: number): number => {
  const d = towFromWire(v);
  if (d >= 0) return d;
  return (v & SLED_TAG_MASK) === SLED_TAG && (v & 6) === 6 ? (v >> 8) & 0xfff : -1;
};

export const passengerHostOf = (v: number): number => ((v & SLED_TAG_MASK) === SLED_TAG && (v & 6) === 4 ? (v >> 8) & 0xfff : -1);
