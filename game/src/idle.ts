// Work that is not needed to start playing runs here, a few milliseconds at a time between frames, so the title
// screen comes up sooner and a late finish never shows as a hitch. Jobs run in the order they were added.

/** Milliseconds of one slice: well under a frame, so a slice that lands before a draw rarely costs a frame. */
const SLICE_MS = 3;

/** Returns true when the job is done; a job that returns false is called again in a later slice. */
type Job = () => boolean | void;

const jobs: Job[] = [];
let timer = 0;

function slice(): void {
  timer = 0;
  const end = performance.now() + SLICE_MS;
  while (jobs.length) {
    if (jobs[0]() === false) {
      if (performance.now() >= end) break;
      continue;
    }
    jobs.shift();
    if (performance.now() >= end) break;
  }
  if (jobs.length) timer = window.setTimeout(slice, 0);
}

export function runIdle(job: Job): void {
  jobs.push(job);
  if (!timer) timer = window.setTimeout(slice, 0);
}

/** Finishes everything still waiting, now: for tests and for anything that needs the whole world. */
export function flushIdle(): void {
  window.clearTimeout(timer);
  timer = 0;
  while (jobs.length) if (jobs[0]() !== false) jobs.shift();
}

export const idleWaiting = (): number => jobs.length;
