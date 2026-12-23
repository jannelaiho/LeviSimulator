const LONG_WORK = /^(brush off|dig out)/i;
const WORK_MS = 12_000;
// longer than a frame at the lowest frame cap, or the game may never see the press
const MIN_MS = 100;
const MIN_FRAMES = 3;

export interface TimedHold {
  label: string;
  currentLabel(): string;
  taken: boolean;
  interrupted(): boolean;
  release(): void;
}

export function runTimedHold(h: TimedHold, frame: (next: () => void) => void, now: () => number): void {
  const start = now();
  let frames = 0;
  const wait = (): void => {
    const ms = now() - start;
    const goesOn = h.taken && ms < WORK_MS && LONG_WORK.test(h.label) && h.currentLabel() === h.label && !h.interrupted();
    if (++frames >= MIN_FRAMES && ms > MIN_MS && !goesOn) h.release();
    else frame(wait);
  };
  frame(wait);
}
