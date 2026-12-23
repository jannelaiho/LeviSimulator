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

  /** From 0 to 1 at a place in a world that reaches `half` metres each way, blended between the four nearest pixels as the graphics card does. */
  smooth(x: number, z: number, half: number, channel: number): number {
    const last = this.res - 1.001;
    const gx = Math.min(last, Math.max(0, ((x + half) / (2 * half)) * this.res - 0.5));
    const gz = Math.min(last, Math.max(0, ((z + half) / (2 * half)) * this.res - 0.5));
    const ix = gx | 0,
      iz = gz | 0,
      fx = gx - ix;
    const near = this.get(ix, iz, channel),
      far = this.get(ix, iz + 1, channel);
    const a = near + (this.get(ix + 1, iz, channel) - near) * fx;
    const b = far + (this.get(ix + 1, iz + 1, channel) - far) * fx;
    return (a + (b - a) * (gz - iz)) / 255;
  }
}

function isFlat(px: Uint32Array, res: number, first: number): boolean {
  const colour = px[first];
  for (let z = 0; z < SIDE; z++) for (let i = first + z * res, end = i + SIDE; i < end; i++) if (px[i] !== colour) return false;
  return true;
}
