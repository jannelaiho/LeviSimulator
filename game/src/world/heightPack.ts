export class WrongSize extends Error {}

/**
 * The height map as it is sent: each 16-bit value as the difference from what its left, upper and upper-left
 * neighbours predict, all low bytes first and all high bytes after them. Smaller only once compressed, and exact.
 */
export function packHeights(raw: Uint8Array, n: number): Uint8Array<ArrayBuffer> {
  const count = n * n;
  if (raw.length !== count * 2) throw new Error(`height map: ${raw.length} bytes for ${n} x ${n} values`);
  const at = (x: number, z: number): number => (x < 0 || z < 0 ? 0 : raw[(z * n + x) * 2] | (raw[(z * n + x) * 2 + 1] << 8));
  const packed = new Uint8Array(raw.length);
  for (let z = 0, i = 0; z < n; z++)
    for (let x = 0; x < n; x++, i++) {
      const off = ((at(x, z) - at(x - 1, z) - at(x, z - 1) + at(x - 1, z - 1)) << 16) >> 16;
      const zigzag = (off << 1) ^ (off >> 15);
      packed[i] = zigzag;
      packed[count + i] = zigzag >> 8;
    }
  return packed;
}

export function unpackHeights(packed: Uint8Array, n: number): ArrayBuffer {
  const count = n * n;
  if (packed.length !== count * 2) throw new WrongSize(`packed height map: ${packed.length} bytes for ${n} x ${n} values`);
  const raw = new Uint8Array(count * 2);
  const above = new Uint16Array(n);
  for (let z = 0, i = 0; z < n; z++) {
    let left = 0;
    let upLeft = 0;
    for (let x = 0; x < n; x++, i++) {
      const zigzag = packed[i] | (packed[count + i] << 8);
      const up = above[x];
      left = (left + up - upLeft + ((zigzag >> 1) ^ -(zigzag & 1))) & 0xffff;
      upLeft = up;
      above[x] = left;
      raw[i * 2] = left;
      raw[i * 2 + 1] = left >> 8;
    }
  }
  return raw.buffer;
}
