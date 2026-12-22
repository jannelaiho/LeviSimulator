/** A name plate on the screen; lengths are in halves of the screen's height or width (-1..1). */
export interface NameBox {
  x: number;
  y: number;
  halfW: number;
  halfH: number;
  /** the lowest is shown first */
  rank: number;
  /** shown even where it covers another name */
  keep: boolean;
  shown: boolean;
}

export const newNameBox = (): NameBox => ({ x: 0, y: 0, halfW: 0, halfH: 0, rank: 0, keep: false, shown: true });

const OVERLAP_OK = 0.9;
const KEEP_SHOWN = 0.85;
const TALKING_FIRST = 1e6;

export const nameRank = (dist: number, shown: boolean, talking: boolean): number => dist * (shown ? KEEP_SHOWN : 1) - (talking ? TALKING_FIRST : 0);

const hides = (a: NameBox, b: NameBox): boolean =>
  Math.abs(a.x - b.x) < (a.halfW + b.halfW) * OVERLAP_OK && Math.abs(a.y - b.y) < (a.halfH + b.halfH) * OVERLAP_OK;

/** Sorts the first `count` of `boxes` by rank and hides each one that would cover a name shown before it. */
export function thinNames(boxes: NameBox[], count = boxes.length): void {
  for (let i = 1; i < count; i++) {
    const b = boxes[i];
    let j = i - 1;
    for (; j >= 0 && boxes[j].rank > b.rank; j--) boxes[j + 1] = boxes[j];
    boxes[j + 1] = b;
  }
  for (let i = 0; i < count; i++) {
    const b = boxes[i];
    b.shown = true;
    for (let j = 0; j < i && b.shown && !b.keep; j++) if (boxes[j].shown && hides(boxes[j], b)) b.shown = false;
  }
}
