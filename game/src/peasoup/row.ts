import { EVE_ROW, ROWS, SIDES, type SoupDay, soupQueue } from "./rules";

const TURN_S = 3.6;
const FIRST_S = 2.5;
const REST_S = 40;

interface Standing {
  soup?: true;
}

export interface RowRoom<T extends Standing> {
  /** everybody standing in the room now, in the order of its layout */
  people: () => readonly T[];
  say: (from: T, who: string, text: string) => void;
}

/** Two people in the lunch queue who do not agree about mustard. */
export class MustardRow<T extends Standing> {
  private room: string | null = null;
  private wait = 0;
  private turn = 0;
  private n = 0;

  constructor(private readonly o: RowRoom<T>) {}

  update(dt: number, room: string | null, day: SoupDay, hour: number): void {
    if (room !== this.room) {
      this.room = room;
      this.turn = 0;
      this.wait = FIRST_S;
    }
    if (!room || !soupQueue(day, hour)) return;
    this.wait -= dt;
    if (this.wait > 0) return;
    const people = this.o.people().filter((p) => p.soup);
    if (people.length < 2) {
      this.turn = 0;
      this.wait = FIRST_S;
      return;
    }
    const row = day.christmasEve ? EVE_ROW : ROWS[this.n % ROWS.length];
    const t = row[this.turn];
    this.o.say(people[t.side], SIDES[t.side], t.text);
    this.wait = TURN_S;
    if (++this.turn < row.length) return;
    this.turn = 0;
    this.n++;
    this.wait = REST_S;
  }
}
