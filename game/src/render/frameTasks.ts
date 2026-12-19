interface Task {
  everyMs: number;
  last: number;
  fn: () => void;
}

const tasks: Task[] = [];

export function addFrameTask(everyMs: number, fn: () => void): void {
  tasks.push({ everyMs, last: 0, fn });
}

export function runFrameTasks(now: number): void {
  for (let i = 0; i < tasks.length; i++) {
    const t = tasks[i];
    if (now - t.last < t.everyMs) continue;
    t.last = now;
    t.fn();
  }
}
