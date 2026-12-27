let now = 0;

/** Where the running code stands in the start order: the place of the feature that is mounting, else of the code between mounts. */
export const placeNow = (): number => now;

export function setPlace(place: number): void {
  now = place;
}

export interface Placed {
  readonly place: number;
}

/** Behind everything of the same or an earlier place, so that what registers later at one place stays later. */
export function insertByPlace<T extends Placed>(list: T[], item: T): void {
  let i = list.length;
  while (i > 0 && list[i - 1].place > item.place) i--;
  list.splice(i, 0, item);
}

/** An array whose `push` puts an item where its place in the start order is, not at the end. */
export function placedList<T extends object>(): T[] {
  const placeOf = new WeakMap<object, number>();
  const list: T[] = [];
  const push = (...items: T[]): number => {
    for (const item of items) {
      const place = placeNow();
      placeOf.set(item, place);
      let i = list.length;
      while (i > 0 && (placeOf.get(list[i - 1]) ?? 0) > place) i--;
      list.splice(i, 0, item);
    }
    return list.length;
  };
  Object.defineProperty(list, "push", { value: push });
  return list;
}

interface Layer<F> extends Placed {
  readonly turn: number;
  readonly fn: F;
}

interface Below<F> extends Placed {
  readonly turn: number;
  target: F | null;
  readonly call: F;
}

/**
 * A function that features wrap (`const before = x.pose; x.pose = (…) => before?.(…) ?? mine`), kept as layers in start order.
 * What a wrapper read as `before` calls the layers under its own place as they are at the call, so a feature that
 * mounts later with an earlier place lands under the wrappers it used to be under. `through` makes that caller:
 * it passes its arguments to `under()` and says what the answer is when there is no layer.
 */
export class Layered<F> {
  private readonly layers: Layer<F>[] = [];
  private readonly readers: Below<F>[] = [];
  private turn = 0;
  private last: Below<F> | null = null;

  constructor(private readonly through: (under: () => F | null) => F) {}

  get(): F {
    const place = placeNow();
    const last = this.last;
    if (last && last.place === place && last.turn === this.turn) return last.call;
    const reader: Below<F> = { place, turn: this.turn, target: this.under(place, this.turn), call: this.through(() => reader.target) };
    this.readers.push(reader);
    this.last = reader;
    return reader.call;
  }

  /** Giving back what was read takes away what the same place has set since; `null` takes everything away. */
  set(fn: F | null | undefined): void {
    const back = fn ? this.readers.find((r) => r.call === fn) : undefined;
    if (!fn) this.layers.length = 0;
    else if (back) {
      for (let i = this.layers.length - 1; i >= 0; i--) {
        const l = this.layers[i];
        if (l.place === back.place && l.turn >= back.turn) this.layers.splice(i, 1);
      }
    } else insertByPlace(this.layers, { place: placeNow(), turn: this.turn, fn });
    this.turn++;
    for (const r of this.readers) r.target = this.under(r.place, r.turn);
  }

  private under(place: number, turn: number): F | null {
    for (let i = this.layers.length - 1; i >= 0; i--) {
      const l = this.layers[i];
      if (l.place < place || (l.place === place && l.turn < turn)) return l.fn;
    }
    return null;
  }
}
