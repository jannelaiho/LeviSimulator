export const TAG_H = 30;

export interface TagSpot {
  x: number;
  y: number;
  /** where the label belongs, before it was moved */
  from: number;
  w: number;
}

/** Moves the labels of things in reach apart, and down out of the plates in the top left corner, so each can be read and tapped. */
export function spreadTags(tags: readonly TagSpot[], n: number, plates: { right: number; bottom: number }): void {
  const least = (t: TagSpot): number => (t.x - t.w / 2 < plates.right ? plates.bottom + TAG_H : 0);
  for (let i = 0; i < n; i++) tags[i].y = Math.max(tags[i].y, least(tags[i]));
  for (let i = 1; i < n; i++) {
    const t = tags[i];
    for (let tries = 0; tries < n; tries++) {
      let moved = false;
      for (let j = 0; j < i; j++) {
        const o = tags[j];
        if (Math.abs(t.x - o.x) >= (t.w + o.w) / 2 || Math.abs(t.y - o.y) >= TAG_H) continue;
        t.y = o.y + TAG_H;
        moved = true;
      }
      if (!moved) break;
    }
  }
}
