export const ADMIRE = "Admire the knots in the wood";
export const AGAIN = "Look at the dark spots again";
export const ALONE = "Lovely dark knots, all along the bench. Under the edge somebody has burned: OKSATONTA LEPPÄÄ (knot-free alder).";
export const TRUTH = "You look at the dark spots once more. You decide to stand.";
export const STILL = ["Still knot-free.", "You count them. Nine. None of them is a knot.", "Now you know why everybody else brought a towel."];

/** x, z and radius in metres, each on the middle of a bench slat */
export const BENCH_KNOTS: readonly (readonly [number, number, number])[] = [
  [-0.02, 0.12, 0.03],
  [0.1, 0.2, 0.02],
  [-0.14, 0.26, 0.026],
  [0.22, 0.06, 0.018],
  [-0.26, 0.09, 0.016],
  [0.34, 0.24, 0.024],
  [-1.22, 0.16, 0.028],
  [-1.34, 0.25, 0.018],
  [-1.1, 0.08, 0.02],
];

export type Voice = "builder" | "neighbour";
export interface Turn {
  at: number;
  voice: Voice;
  text: string;
}
export const TALK: readonly Turn[] = [
  { at: 0, voice: "builder", text: '"Knots? In MY benches?"' },
  { at: 3.2, voice: "builder", text: '"I built these myself. Oksatonta leppää."' },
  { at: 6.6, voice: "builder", text: '"Knot-free alder. Not one knot in the whole sauna."' },
  { at: 10.4, voice: "neighbour", text: '"...I just remembered the avanto."' },
];
export const TRUTH_AT = 13;

export interface Bather {
  x: number;
  z: number;
}

export interface KnotRoom<T extends Bather> {
  bathers: () => readonly T[];
  say: (from: T, text: string) => void;
  leave: (who: T) => void;
  tell: (text: string) => void;
  standingAt: (at: Bather) => boolean;
}

export class KnotTalk<T extends Bather> {
  private room: string | null = null;
  private seen = false;
  private t = 0;
  private turn = 0;
  private builder: T | null = null;
  private neighbour: T | null = null;
  private looks = 0;
  private at: Bather = { x: 0, z: 0 };

  constructor(private readonly o: KnotRoom<T>) {}

  get label(): string {
    return this.seen && !this.builder ? AGAIN : ADMIRE;
  }

  get fresh(): boolean {
    return !this.seen;
  }

  look(at: Bather): void {
    if (this.builder) {
      while (this.turn < TALK.length && !this.speaker(TALK[this.turn])) this.turn++;
      this.t = TALK[this.turn]?.at ?? TRUTH_AT;
      return;
    }
    if (this.seen) return this.o.tell(STILL[this.looks++ % STILL.length]);
    this.seen = true;
    const far = (b: Bather) => Math.hypot(b.x - at.x, b.z - at.z);
    const [builder, neighbour] = [...this.o.bathers()].sort((a, b) => far(a) - far(b));
    if (!builder) return this.o.tell(ALONE);
    this.builder = builder;
    this.neighbour = neighbour ?? null;
    this.at = at;
    this.t = 0;
    this.turn = 0;
  }

  update(dt: number, room: string | null): void {
    if (room !== this.room) {
      this.room = room;
      this.seen = false;
      this.builder = this.neighbour = null;
    }
    if (!this.builder) return;
    for (; this.turn < TALK.length && this.t >= TALK[this.turn].at; this.turn++) this.speak(TALK[this.turn]);
    if (this.t >= TRUTH_AT) {
      this.builder = this.neighbour = null;
      if (this.o.standingAt(this.at)) this.o.tell(TRUTH);
    }
    this.t += dt;
  }

  private speaker(turn: Turn): T | null {
    const who = turn.voice === "builder" ? this.builder : this.neighbour;
    return who && this.o.bathers().includes(who) ? who : null;
  }

  private speak(turn: Turn): void {
    const who = this.speaker(turn);
    if (!who) return;
    this.o.say(who, turn.text);
    if (turn.voice === "neighbour") this.o.leave(who);
  }
}
