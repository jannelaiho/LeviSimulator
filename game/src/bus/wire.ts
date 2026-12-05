/**
 * (join) One WireState.vcol tag for everything the (join) feature shows other players: JOIN_TAG = 0x100000
 * (bits 20..23 = 0001, never bit 23 = never an XC code, so today's server passes it through validState / xcSafe
 * unchanged: no worker change; reserved in src/net/protocol.ts next to MOUNT_TAG). Sent in mode "walk" or "ski",
 * outdoors, no vehicle, only when no other vcol code (XC / reindeer / climb / sled) is set.
 *
 *   bits 0..3   kind (JK): 1 ski-bus seat, 2 tour-coach seat, 3 lit torch, 4 lying in the snow, 5 sparkler
 *   bits 4..10  seat height above the ground in cm (kinds 1, 2: the coach floor + seat, 0..127)
 *
 * Old clients ignore it (they draw somebody sitting / standing on the road, or a skier without a torch).
 */
export const JOIN_TAG = 0x100000;
export const JOIN_TAG_MASK = 0xf00000;
export const JK = { bus: 1, coach: 2, torch: 3, lie: 4, sparkler: 5 } as const;

export const joinToWire = (kind: number, liftCm = 0): number => JOIN_TAG | (kind & 15) | ((Math.max(0, Math.min(127, Math.round(liftCm))) & 127) << 4);
export function joinFromWire(v: number): { kind: number; lift: number } | null {
  if ((v & JOIN_TAG_MASK) !== JOIN_TAG) return null;
  const kind = v & 15;
  if (kind < 1 || kind > 5) return null;
  return { kind, lift: ((v >> 4) & 127) / 100 };
}
