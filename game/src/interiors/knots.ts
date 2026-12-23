export const BENCH_BUILDER = "bench builder";
export const ADMIRE = "Admire the knots in the wood";
export const AGAIN = "Look at the dark spots again";
export const TRUTH = "You look at the dark spots once more. You decide to stand.";
export const STILL = ["Still knot-free.", "You count them. Nine. None of them is a knot.", "Now you know why everybody else brought a towel."];

/** x, z and radius in metres, each on the middle of a bench slat */
export const BENCH_KNOTS: readonly (readonly [number, number, number])[] = [
  [-0.02, 0.12, 0.03],
  [0.1, 0.2, 0.02],
  [-0.14, 0.26, 0.026],
  [0.22, 0.06, 0.018],
  [-0.26, 0.09, 0.016],
  [0.22, 0.24, 0.024],
  [-0.38, 0.17, 0.028],
  [-0.26, 0.29, 0.018],
  [0.1, -0.02, 0.02],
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
  builder: () => T | undefined;
  guests: () => readonly T[];
  say: (from: T, voice: Voice, text: string) => void;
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

  get talking(): boolean {
    return !!this.builder;
  }

  look(at: Bather): void {
    if (this.builder) {
      while (this.turn < TALK.length && !this.speaker(TALK[this.turn])) this.turn++;
      this.t = TALK[this.turn]?.at ?? TRUTH_AT;
      return;
    }
    if (this.seen) return this.o.tell(STILL[this.looks++ % STILL.length]);
    this.builder = this.o.builder() ?? null;
    if (!this.builder) return;
    this.seen = true;
    const far = (b: Bather) => Math.hypot(b.x - at.x, b.z - at.z);
    this.neighbour = [...this.o.guests()].sort((a, b) => far(a) - far(b))[0] ?? null;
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
    if (turn.voice === "builder") return this.o.builder() ?? null;
    return this.neighbour && this.o.guests().includes(this.neighbour) ? this.neighbour : null;
  }

  private speak(turn: Turn): void {
    const who = this.speaker(turn);
    if (!who) return;
    this.o.say(who, turn.voice, turn.text);
    if (turn.voice === "neighbour") this.o.leave(who);
  }
}
