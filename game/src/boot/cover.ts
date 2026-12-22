export interface CoverParts {
  /** Puts the loading screen up and returns what takes it down. */
  show(message: string): () => void;
  /** Steps the game before the next frame ends, so that a queued command has run. */
  stepNow(): void;
  /** Builds the shaders the new place needs, away from the main thread. */
  warm(): Promise<void>;
  playing(): boolean;
}

/** Frames until the browser has painted the loading screen. */
const PAINT_FRAMES = 2;
/** Longer than the check for a newer backup may take before a trip goes on. */
const WAIT_MAX_MS = 14_000;
const WARM_MAX_MS = 5000;
const SETTLE_MAX_MS = 4000;
const SMOOTH_MS = 120;
const SMOOTH_FRAMES = 3;

type Phase = "off" | "wait" | "paint" | "land" | "warm" | "settle";

/** Keeps a loading screen up while the game jumps somewhere new, until the new place draws smoothly. */
export class Cover {
  private phase: Phase = "off";
  private frames = 0;
  private since = 0;
  private last = 0;
  private go: (() => void) | null = null;
  private hide: (() => void) | null = null;
  private run = 0;

  constructor(private parts: CoverParts) {}

  get active(): boolean {
    return this.phase !== "off";
  }

  /** The game waits: nothing moves and nothing is drawn. */
  get holds(): boolean {
    return this.phase === "wait" || this.phase === "paint" || this.phase === "warm";
  }

  /** The game moves but is not drawn: its first picture would freeze the loading screen. */
  get blind(): boolean {
    return this.phase === "land";
  }

  jump(message: string, go: () => void): void {
    if (this.active) return go();
    this.hide = this.parts.show(message);
    this.go = go;
    this.enter("paint", 0);
  }

  /** The page's own loading screen is up and the trip is about to go on. */
  arrive(hide: () => void): void {
    this.hide = hide;
    this.enter("wait", performance.now());
  }

  /** Something else takes the screen, such as the arrival film. */
  drop(): void {
    if (this.active) this.end();
  }

  /** Call once at the start of every drawn frame. */
  frame(now: number): void {
    if (this.phase === "off") return;
    const took = now - this.last;
    this.last = now;
    if (this.phase === "wait") {
      if (this.parts.playing()) this.enter("land", now);
      else if (now - this.since > WAIT_MAX_MS) this.end();
    } else if (this.phase === "paint") {
      if (++this.frames < PAINT_FRAMES) return;
      this.enter("land", now);
      const go = this.go;
      this.go = null;
      try {
        go?.();
      } catch (e) {
        this.end();
        throw e;
      }
      this.parts.stepNow();
    } else if (this.phase === "land") {
      if (this.frames++ === 0) return;
      this.enter("warm", now);
      const run = ++this.run;
      const done = () => {
        if (run === this.run && this.phase === "warm") this.enter("settle", performance.now());
      };
      this.parts.warm().then(done, done);
    } else if (this.phase === "warm") {
      if (now - this.since > WARM_MAX_MS) this.enter("settle", now);
    } else {
      this.frames = took < SMOOTH_MS ? this.frames + 1 : 0;
      if (this.frames > SMOOTH_FRAMES || now - this.since > SETTLE_MAX_MS) this.end();
    }
  }

  private enter(phase: Phase, now: number): void {
    this.phase = phase;
    this.since = now;
    this.frames = 0;
  }

  private end(): void {
    this.phase = "off";
    this.hide?.();
    this.hide = null;
  }
}
