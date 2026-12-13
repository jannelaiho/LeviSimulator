/**
 * Being towed on the wire. WireState.vcol is free in mode "ski" (unless XC skis, bit 23, or a seated sled). A skier
 * holding a snowmobile's tow rope sends TOW_TAG = 0x400000 (bits 20..23 = 0100: never an XC code, never a mount,
 * sled or climb code, so today's server passes it through and old clients ignore it and draw a plain skier) with the
 * driver's player id in bits 8..19. No worker change. A rider on a sled or tube keeps the sled code instead (see towerOf).
 */
import { SLED_TAG, SLED_TAG_MASK } from "../sledhill/wire";

export const TOW_TAG = 0x400000;
export const TOW_TAG_MASK = 0xf00000;

export const towToWire = (driver: number): number => TOW_TAG | ((driver & 0xfff) << 8);
/** the driver's player id when `v` is a tow code, else -1 */
export const towFromWire = (v: number): number => ((v & TOW_TAG_MASK) === TOW_TAG ? (v >> 8) & 0xfff : -1);

/**
 * The driver whose rope the sender holds, on foot or on a sled (sledhill/wire.ts: a sled code with bits 1 and 2 set),
 * else -1. Allocates nothing, for the per-frame rope drawing.
 */
export const towerOf = (v: number): number => {
  const d = towFromWire(v);
  if (d >= 0) return d;
  return (v & SLED_TAG_MASK) === SLED_TAG && (v & 6) === 6 ? (v >> 8) & 0xfff : -1;
};
