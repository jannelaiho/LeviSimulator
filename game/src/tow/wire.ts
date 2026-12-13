/**
 * Being towed on the wire. WireState.vcol is free in mode "ski" (unless XC skis, bit 23, or a seated sled). A skier
 * holding a snowmobile's tow rope sends TOW_TAG = 0x400000 (bits 20..23 = 0100: never an XC code, never a mount,
 * sled or climb code, so today's server passes it through and old clients ignore it and draw a plain skier) with the
 * driver's player id in bits 8..19. No worker change.
 */
export const TOW_TAG = 0x400000;
export const TOW_TAG_MASK = 0xf00000;

export const towToWire = (driver: number): number => TOW_TAG | ((driver & 0xfff) << 8);
/** the driver's player id when `v` is a tow code, else -1 */
export const towFromWire = (v: number): number => ((v & TOW_TAG_MASK) === TOW_TAG ? (v >> 8) & 0xfff : -1);
