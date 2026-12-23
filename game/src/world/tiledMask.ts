const SIDE = 16;
const AREA = SIDE * SIDE;

/** A picture of four bytes a pixel that is mostly one colour, kept as squares: each square of a single colour is stored once. */
export class TiledMask {
  readonly res: number;
  private readonly across: number;
  private readonly at: Uint32Array;
  private readonly bytes: Uint8Array;

  constructor(data: Uint8Array, res: number) {
    this.res = res;
    const across = Math.ceil(res / SIDE);
    this.across = across;
    this.at = new Uint32Array(across * across);
    const px = new Uint32Array(data.buffer, data.byteOffset, res * res);
    const plain = new Map<number, number>();
    const from: number[] = [];
    for (let tz = 0; tz < across; tz++)
      for (let tx = 0; tx < across; tx++) {
        const first = tz * SIDE * res + tx * SIDE;
        const flat = isFlat(px, res, first);
        const known = flat ? plain.get(px[first]) : undefined;
        if (flat && known === undefined) plain.set(px[first], from.length);
        this.at[tz * across + tx] = known ?? from.length;
        if (known === undefined) from.push(first);
      }
    const kept = new Uint32Array(from.length * AREA);
    from.forEach((first, i) => {
      for (let z = 0; z < SIDE; z++) kept.set(px.subarray(first + z * res, first + z * res + SIDE), i * AREA + z * SIDE);
    });
    this.bytes = new Uint8Array(kept.buffer);
  }

  get byteLength(): number {
    return this.at.byteLength + this.bytes.byteLength;
  }

  get(x: number, z: number, channel: number): number {
    const tile = this.at[((z / SIDE) | 0) * this.across + ((x / SIDE) | 0)];
    return this.bytes[(tile * AREA + (z % SIDE) * SIDE + (x % SIDE)) * 4 + channel];
  }
}

function isFlat(px: Uint32Array, res: number, first: number): boolean {
  const colour = px[first];
  for (let z = 0; z < SIDE; z++) for (let i = first + z * res, end = i + SIDE; i < end; i++) if (px[i] !== colour) return false;
  return true;
}
