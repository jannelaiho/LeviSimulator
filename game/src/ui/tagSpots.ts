export const TAG_H = 30;

export interface TagSpot {
  x: number;
  y: number;
  /** where the label belongs, before it was moved */
  from: number;
  w: number;
}

export interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

export const emptyBox = (): Box => ({ left: 0, right: 0, top: 0, bottom: 0 });

const over = (x: number, y: number, w: number, box: Box): boolean => x + w / 2 > box.left && x - w / 2 < box.right && y > box.top && y - TAG_H < box.bottom;

export function overAny(x: number, y: number, w: number, boxes: readonly Box[]): boolean {
  for (const box of boxes) if (over(x, y, w, box)) return true;
  return false;
}

/** Moves the labels of things in reach apart, and down out of the plates in the top left corner and out of `boxes`, so each can be read and tapped. */
export function spreadTags(tags: readonly TagSpot[], n: number, plates: { right: number; bottom: number }, boxes: readonly Box[] = []): void {
  const least = (t: TagSpot): number => (t.x - t.w / 2 < plates.right ? plates.bottom + TAG_H : 0);
  for (let i = 0; i < n; i++) {
    const t = tags[i];
    t.y = Math.max(t.y, least(t));
    for (let tries = i + boxes.length; tries >= 0; tries--) {
      const was = t.y;
      for (const box of boxes) if (over(t.x, t.y, t.w, box)) t.y = box.bottom + TAG_H;
      for (let j = 0; j < i; j++) {
        const o = tags[j];
        if (Math.abs(t.x - o.x) < (t.w + o.w) / 2 && Math.abs(t.y - o.y) < TAG_H) t.y = o.y + TAG_H;
      }
      if (t.y === was) break;
    }
  }
}
