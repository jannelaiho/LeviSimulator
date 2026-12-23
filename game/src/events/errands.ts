export interface ErrandMark {
  x: number;
  z: number;
  label: string;
  icon: string;
  /** game time the thing it marks ends, shown on the map */
  end?: number;
}

/** Marks set by errands and surprises: one for each owner. */
export class Errands {
  private readonly marks = new Map<string, ErrandMark>();
  private readonly uninvited = new Set<string>();
  private readonly out: ErrandMark[] = [];

  set(owner: string, target: ErrandMark | null, uninvited: boolean): void {
    if (target) this.marks.set(owner, target);
    else this.marks.delete(owner);
    if (target && uninvited) this.uninvited.add(owner);
    else this.uninvited.delete(owner);
  }

  /** The list is reused by the next call. While surprises are held, only what the player takes part in is shown. */
  shown(hold: boolean): readonly ErrandMark[] {
    this.out.length = 0;
    for (const [owner, mark] of this.marks) if (!hold || !this.uninvited.has(owner)) this.out.push(mark);
    return this.out;
  }
}
