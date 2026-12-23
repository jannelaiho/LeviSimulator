const EVEN = 0xff00ff;

/** The same picture, or strip of one, at half the width and height: each pixel is the average of four. A pixel is one number, four channels of a byte each. */
export function halved(from: Uint32Array, width: number): Uint32Array<ArrayBuffer> {
  const to = new Uint32Array(from.length / 4);
  let o = 0;
  for (let row = 0; row < from.length; row += 2 * width)
    for (let i = row; i < row + width; i += 2) {
      const a = from[i],
        b = from[i + 1],
        c = from[i + width],
        d = from[i + width + 1];
      const even = (((a & EVEN) + (b & EVEN) + (c & EVEN) + (d & EVEN) + 0x20002) >>> 2) & EVEN;
      const odd = ((((a >>> 8) & EVEN) + ((b >>> 8) & EVEN) + ((c >>> 8) & EVEN) + ((d >>> 8) & EVEN) + 0x20002) >>> 2) & EVEN;
      to[o++] = even | (odd << 8);
    }
  return to;
}
