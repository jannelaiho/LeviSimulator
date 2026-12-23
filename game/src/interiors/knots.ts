export const BENCH_BUILDER = "bench builder";
export const ADMIRE = "Admire the knots in the wood";
export const AGAIN = "Look at the dark spots again";
export const TRUTH = "You look at the dark spots once more. You decide to stand.";
export const TOO_LATE = "You look at the dark spots once more. You are already sitting down.";
export const STILL = ["Still knot-free.", "You count them. Nine. None of them is a knot.", "You should have brought a towel."];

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

export type Voice = "builder" | "neighbour" | "bench";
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
export const CARVED: readonly Turn[] = [
  { at: 0, voice: "bench", text: 'Carved into the edge of the bench: "Oksatonta leppää."' },
  { at: 3.6, voice: "bench", text: '"Knot-free alder. Not one knot in the whole sauna."' },
];
export const CARVED_TRUTH_AT = 7.2;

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
  playerAt: (at: Bather) => "standing" | "sitting" | null;
}

export class KnotTalk<T extends Bather> {
  private room: string | null = null;
  private seen = false;
  private t = 0;
  private turn = 0;
  private script: readonly Turn[] | null = null;
  private neighbour: T | null = null;
  private looks = 0;
  private at: Bather = { x: 0, z: 0 };

  constructor(private readonly o: KnotRoom<T>) {}

  get label(): string {
    return this.seen && !this.script ? AGAIN : ADMIRE;
  }

  get fresh(): boolean {
    return !this.seen;
  }

  get talking(): boolean {
    return !!this.script;
  }

  look(at: Bather): void {
    if (this.script) {
      while (this.turn < this.script.length && !this.canSpeak(this.script[this.turn])) this.turn++;
      this.t = this.script[this.turn]?.at ?? this.truthAt;
      return;
    }
    if (this.seen) return this.o.tell(STILL[this.looks++ % STILL.length]);
    this.script = this.o.builder() ? TALK : CARVED;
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
      this.script = this.neighbour = null;
    }
    if (!this.script) return;
    for (; this.turn < this.script.length && this.t >= this.script[this.turn].at; this.turn++) this.speak(this.script[this.turn]);
    if (this.t >= this.truthAt) {
      this.script = this.neighbour = null;
      const player = this.o.playerAt(this.at);
      if (player) this.o.tell(player === "sitting" ? TOO_LATE : TRUTH);
    }
    this.t += dt;
  }

  private get truthAt(): number {
    return this.script === CARVED ? CARVED_TRUTH_AT : TRUTH_AT;
  }

  private canSpeak(turn: Turn): boolean {
    return turn.voice === "bench" || !!this.speaker(turn);
  }

  private speaker(turn: Turn): T | null {
    if (turn.voice === "builder") return this.o.builder() ?? null;
    return this.neighbour && this.o.guests().includes(this.neighbour) ? this.neighbour : null;
  }

  private speak(turn: Turn): void {
    if (turn.voice === "bench") return this.o.tell(turn.text);
    const who = this.speaker(turn);
    if (!who) return;
    this.o.say(who, turn.voice, turn.text);
    if (turn.voice === "neighbour") this.o.leave(who);
  }
}
