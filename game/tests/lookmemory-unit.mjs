import { browserMb, freeMb, watchRun } from "./e2e/look-memory.mjs";

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

ok(freeMb(() => "MemTotal: 16000000 kB\nMemAvailable:    2048000 kB\n") === 2000, "free memory is read from /proc/meminfo");
const noProc = () => {
  throw new Error("ENOENT");
};
ok(freeMb(noProc) === null && Object.keys(browserMb(1, { list: noProc })).length === 0, "a system without /proc reports nothing");

const files = {
  "/proc/10/status": "PPid:\t1\nVmRSS:\t1024 kB\n",
  "/proc/10/cmdline": "node\0look.mjs",
  "/proc/11/status": "PPid:\t10\nVmRSS:\t102400 kB\n",
  "/proc/11/cmdline": "chrome\0--headless",
  "/proc/12/status": "PPid:\t11\nVmRSS:\t5120000 kB\n",
  "/proc/12/cmdline": "chrome\0--type=renderer\0",
  "/proc/13/status": "PPid:\t1\nVmRSS:\t9999999 kB\n",
  "/proc/13/cmdline": "other\0--type=renderer\0",
};
const proc = {
  list: () => ["10", "11", "12", "13", "14", "self"],
  read: (f) => files[f] ?? noProc(),
};
ok(JSON.stringify(browserMb(10, proc)) === '{"browser":100,"renderer":5000}', "only the run's own browser counts, and a process that just ended is skipped");

function run(free) {
  const r = { said: [], low: [], clock: 0, left: free };
  r.watch = watchRun((m) => r.low.push(m), {
    free: () => r.left,
    used: () => ({ "gpu-process": 7168, renderer: 5632, browser: 100 }),
    say: (m) => r.said.push(m),
    every: (fn) => {
      r.fire = fn;
      return 0;
    },
    now: () => r.clock,
  });
  r.pass = (s) => {
    for (let i = 0; i < s; i++) {
      r.clock += 1000;
      r.fire();
    }
  };
  return r;
}

const slow = run(8192);
slow.watch.at("drawing picture noon");
slow.pass(59);
ok(slow.said.length === 0, "a step under a minute says nothing");
slow.pass(61);
ok(
  slow.said.length === 2 && slow.said[0] === "look: still drawing picture noon after 60 s, 8.0 GB of memory free (GPU process 7.0 GB, page 5.5 GB)",
  `then a line a minute (${slow.said[0]})`,
);
slow.watch.at("drawing picture night");
slow.pass(59);
ok(slow.said.length === 2 && slow.low.length === 0, "the next step starts from zero");
slow.left = 1400;
slow.pass(1);
ok(
  slow.low.length === 1 && /drawing picture night: only 1\.4 GB .*GPU process 7\.0 GB, page 5\.5 GB/.test(slow.low[0]),
  `low memory names the step (${slow.low[0]})`,
);

const mac = run(null);
mac.pass(60);
ok(mac.low.length === 0 && mac.said[0] === "look: still starting after 60 s", "without a memory reading only the step is told");

if (bad) process.exit(1);
