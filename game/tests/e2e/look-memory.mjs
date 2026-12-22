import fs from "node:fs";

const LOW_MB = 1500;
const LOOK_EVERY_MS = 1000;
const STILL_EVERY_S = 60;

const gb = (mb) => `${(mb / 1024).toFixed(1)} GB`;

/** null where the system has no /proc (macOS) */
export function freeMb(read = fs.readFileSync) {
  try {
    const m = /^MemAvailable:\s+(\d+) kB/m.exec(read("/proc/meminfo", "utf8"));
    return m ? Number(m[1]) / 1024 : null;
  } catch {
    return null;
  }
}

/** The memory of the browser started by process `root`, by the kind of its processes, such as { renderer: 1800, "gpu-process": 800 }. */
export function browserMb(root = process.pid, { list = fs.readdirSync, read = fs.readFileSync } = {}) {
  const all = new Map();
  let pids = [];
  try {
    pids = list("/proc").filter((p) => /^\d+$/.test(p));
  } catch {}
  for (const pid of pids) {
    try {
      const status = read(`/proc/${pid}/status`, "utf8");
      all.set(Number(pid), {
        parent: Number(/^PPid:\s+(\d+)/m.exec(status)[1]),
        mb: Number(/^VmRSS:\s+(\d+)/m.exec(status)?.[1] ?? 0) / 1024,
        kind: /--type=([\w-]+)/.exec(read(`/proc/${pid}/cmdline`, "utf8"))?.[1] ?? "browser",
      });
    } catch {} // the process ended while it was being read
  }
  const under = (pid) => {
    for (let p = all.get(pid)?.parent, n = 0; p && n < 50; p = all.get(p)?.parent, n++) if (p === root) return true;
    return false;
  };
  const sums = {};
  for (const [pid, { mb, kind }] of all) if (under(pid)) sums[kind] = (sums[kind] ?? 0) + mb;
  return sums;
}

const describe = (sums) =>
  Object.entries(sums)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2)
    .map(([kind, mb]) => `${{ renderer: "page", "gpu-process": "GPU process" }[kind] ?? kind} ${gb(mb)}`)
    .join(", ");

/**
 * Tells on stderr every minute which step a slow run is in, and calls `onLow` once, before the system kills something,
 * when the machine is about to run out of memory. `at(step)` names the step that starts.
 */
export function watchRun(onLow, { free = freeMb, used = browserMb, say = console.error, every = setInterval, now = Date.now } = {}) {
  let step = "starting";
  let since = now();
  let told = 0;
  const timer = every(() => {
    const left = free();
    if (left !== null && left < LOW_MB) {
      clearInterval(timer);
      onLow(
        `stopped while ${step}: only ${gb(left)} of memory left on this machine (${describe(used())}). Close other browsers, or try a smaller --size, fewer --shot or --low`,
      );
      return;
    }
    const s = Math.floor((now() - since) / 1000);
    if (s < told + STILL_EVERY_S) return;
    told = s;
    const memory = left === null ? "" : `, ${gb(left)} of memory free (${describe(used())})`;
    say(`look: still ${step} after ${s} s${memory}`);
  }, LOOK_EVERY_MS);
  timer.unref?.();
  return {
    at(next) {
      step = next;
      since = now();
      told = 0;
    },
    stop: () => clearInterval(timer),
  };
}
