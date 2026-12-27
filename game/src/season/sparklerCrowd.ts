import { FIZZ_S } from "../audio/sfx";

export const MAX_SPARKLERS = 8;
export const FIZZING = 2;
export const OWN_SPARKLER = -1;

export class Nearest {
  readonly ids: Int32Array;
  private readonly far: Float32Array;
  count = 0;

  constructor(readonly most: number) {
    this.ids = new Int32Array(most);
    this.far = new Float32Array(most);
  }

  clear(): void {
    this.count = 0;
  }

  offer(id: number, distance: number): void {
    let i = this.count;
    if (i === this.most) {
      if (distance >= this.far[i - 1]) return;
      i--;
    } else this.count++;
    for (; i > 0 && this.far[i - 1] > distance; i--) {
      this.ids[i] = this.ids[i - 1];
      this.far[i] = this.far[i - 1];
    }
    this.ids[i] = id;
    this.far[i] = distance;
  }
}

/** `own` is false for a friend's sparkler. False when the sound could not start, to be asked again. */
export type PlayFizz = (x: number, y: number, z: number, own: boolean) => boolean;

/** Keeps the nearest sparklers fizzing: one sound each, whatever the number of sparklers lit. */
export class Fizz {
  private readonly left = new Float32Array(FIZZING);
  private readonly at = new Float32Array(FIZZING * 3);
  private readonly own = new Uint8Array(FIZZING);
  private n = 0;

  constructor(private readonly play: PlayFizz) {
    for (let i = 0; i < FIZZING; i++) this.left[i] = (i * FIZZ_S) / FIZZING;
  }

  clear(): void {
    this.n = 0;
  }

  /** Call nearest first; those past the first `FIZZING` stay silent. */
  burning(x: number, y: number, z: number, own: boolean): void {
    const i = this.n++;
    if (i >= FIZZING) return;
    this.at[i * 3] = x;
    this.at[i * 3 + 1] = y;
    this.at[i * 3 + 2] = z;
    this.own[i] = own ? 1 : 0;
  }

  tick(dt: number): void {
    if (dt <= 0) return;
    for (let i = 0; i < FIZZING; i++) {
      this.left[i] = Math.max(0, this.left[i] - dt);
      if (i >= this.n || this.left[i] > 0) continue;
      if (this.play(this.at[i * 3], this.at[i * 3 + 1], this.at[i * 3 + 2], this.own[i] === 1)) this.left[i] = FIZZ_S;
    }
  }
}
