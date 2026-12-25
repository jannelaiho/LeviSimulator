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

const PLATE_TOP = 10 / 64;
export const PLATE_ROWS = 44 / 64;

const NAME_MAX_OF_DIST = 0.075;

/** The height in metres of a name sprite `dist` from the camera. Close by it shrinks with the distance, so on the screen it has a largest size. */
export const nameHeight = (dist: number, least: number, perM: number, most: number): number =>
  Math.min(dist * NAME_MAX_OF_DIST, Math.max(least, Math.min(most, dist * perM)));

type Matrix = { elements: ArrayLike<number> };

/** Puts `b` over the plate of a name sprite that stands on its bottom edge; false when it is behind the camera. */
export function placeName(
  b: NameBox,
  at: { x: number; y: number; z: number },
  width: number,
  height: number,
  plate: number,
  rows: number,
  view: Matrix,
  projection: Matrix,
): boolean {
  const v = view.elements;
  const depth = -(v[2] * at.x + v[6] * at.y + v[10] * at.z + v[14]);
  if (depth < 0.1) return false;
  const px = projection.elements[0] / depth;
  const py = projection.elements[5] / depth;
  b.halfW = (width * plate * px) / 2;
  b.halfH = (height * rows * py) / 2;
  b.x = (v[0] * at.x + v[4] * at.y + v[8] * at.z + v[12]) * px;
  b.y = (v[1] * at.x + v[5] * at.y + v[9] * at.z + v[13] + height * PLATE_TOP) * py + b.halfH;
  return true;
}

export const NAME_FADE = 10;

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
