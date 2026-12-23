import { build } from "./helpers/build.mjs";
import { readFileSync } from "node:fs";

const root = new URL("..", import.meta.url).pathname;
const out = await build({
  stdin: { contents: `export * from "./src/jobs/rules.ts"; export * as L from "./src/jobs/lesson.ts";`, resolveDir: root, loader: "ts" },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const J = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
const { venues, lifts, pistes } = JSON.parse(readFileSync(new URL("../public/world/features.json", import.meta.url), "utf8"));

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

for (const b of J.JOB_BOARDS) {
  const from = venues.find((v) => v.id === b.venue);
  ok(!!from, `the ${b.what} board stands at venue ${b.venue}`);
  if (!from) continue;
  const seen = new Set();
  let inRange = true;
  let notSelf = true;
  for (let i = 0; i < 40; i++) {
    const r = J.pickRun(from, venues, i / 40);
    if (!r) {
      inRange = false;
      break;
    }
    seen.add(r.to);
    if (r.to === from.id) notSelf = false;
    if (r.dist < J.MIN_RUN_M || r.dist > J.MAX_RUN_M) inRange = false;
  }
  ok(inRange && notSelf, `${b.what}: every run goes to another venue ${J.MIN_RUN_M}-${J.MAX_RUN_M} m away`);
  ok(seen.size >= 5, `${b.what}: runs go to ${seen.size} different places (at least 5)`);
  const first = J.pickRun(from, venues, 0.5);
  let repeat = false;
  for (let i = 0; i < 40; i++) if (J.pickRun(from, venues, i / 40, first.to)?.to === first.to) repeat = true;
  ok(!repeat, `${b.what}: the next run never goes straight back to the last door`);
}

ok(
  J.pickRun({ id: "x", name: "x", kind: "hotel", door: [0, 0] }, [{ id: "y", name: "y", kind: "hotel", door: [50, 0] }], 0.5) === null,
  "no venue in range: no run",
);
ok(J.runPay(1500) > J.runPay(500) && J.runLimit(1500) > J.runLimit(500), "a longer run pays more and allows more time");

const run = (dist, t) => ({ board: "v17", to: "v1", toName: "Somewhere", x: 0, z: 0, dist, pay: J.runPay(dist), limit: J.runLimit(dist), t });
{
  const fast = J.settle(run(600, 10));
  const slow = J.settle(run(600, J.runLimit(600) - 5));
  const late = J.settle(run(600, J.runLimit(600) + 1));
  ok(!fast.late && fast.tip > slow.tip && slow.tip >= 0, "on time: a quicker hand-over earns a bigger tip");
  ok(late.late && late.tip === 0 && late.paid < fast.paid, "late: no tip and less pay");
  ok(J.timeLeft(run(600, J.runLimit(600) + 1)) === "late" && /^\d+:\d\d$/.test(J.timeLeft(run(600, 0))), "the clock reads m:ss, then late");
}

{
  const dist = 600;
  const there = dist / 5;
  const r = J.settle(run(dist, there));
  const perHour = (3600 / (there * 2 + 15)) * (r.paid + r.tip);
  ok(perHour > 600 && perHour < 1500, `an hour of runs on foot earns about €${Math.round(perHour)} (€600-1500: a cabin in an evening, not minutes)`);
}

const { L } = J;
const schools = L.findSchools(lifts, pistes);
ok(schools.length >= 2, `${schools.length} nursery slopes have a ski school`);
ok(new Set(schools.map((s) => s.lift)).size === schools.length, "each ski school has its own lift");
ok(L.findSchools([], pistes).length === 0 && L.findSchools(lifts, []).length === 0, "a place without nursery lifts or pistes has no ski school");
ok(
  L.lessonsOpen(10 * 60) && L.lessonsOpen(1440 + 10 * 60) && !L.lessonsOpen(3 * 60) && !L.lessonsOpen(L.CLOSES_H * 60),
  "lessons run in the daytime, on any day",
);

const DT = 1 / 60;
const pointAt = (pts, d) => {
  for (let i = 1; i < pts.length; i++) {
    const len = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    if (d <= len) return pts[i - 1].map((c, k) => c + ((pts[i][k] - c) * d) / len);
    d -= len;
  }
  return pts.at(-1);
};
const pisteOf = (s) => pistes.find((p) => p.points[0][0] === s.top[0] && p.points[0][1] === s.top[1] && p.points.at(-1)[0] === s.bottom[0]);
const teach = (school, speed, { help = false, waits = false, stopAt = Infinity, crashAt = -1, max = 600 } = {}) => {
  const cls = new L.SkiClass(school);
  const { points } = pisteOf(school);
  let [x, z] = school.top;
  cls.start(x, z);
  let d = 0;
  let fell = 0;
  while (cls.secs < max && !cls.arrived(x, z) && !cls.abandoned) {
    const moving = d < Math.min(school.length, stopAt) && !(waits && cls.pupils.some((p) => Math.hypot(p.x - x, p.z - z) > 60));
    d += moving ? speed * DT : 0;
    [x, z] = pointAt(points, d);
    const crashed = crashAt >= 0 && d >= crashAt && d < crashAt + 1;
    fell |= cls.step(DT, x, z, moving ? speed : 0, !crashed, crashed);
    if (help) cls.pupils.forEach((p, i) => p.down > 0 && cls.pullUp(i));
  }
  return { cls, fell, x, z, done: cls.arrived(x, z) };
};

for (const s of schools) {
  const calm = teach(s, 4.5);
  ok(calm.done && calm.cls.falls === 0, `${s.length} m slope: a calm lead brings the whole class down on its feet`);
  const pay = L.settleLesson(s.length, calm.cls.secs, 0);
  ok(!pay.late && pay.tip > 0, `${s.length} m slope: a calm lead is on time and tipped`);
  const type = lifts.find((l) => l.id === s.lift).type;
  const perHour = (3600 / (s.length / (type === "magic_carpet" ? 1.5 : 3) + calm.cls.secs + 40)) * (pay.paid + pay.tip);
  ok(
    perHour > 600 && perHour < 1500,
    `${s.length} m slope: an hour of clean lessons earns about €${Math.round(perHour)} (€600-1500, as delivery runs on foot)`,
  );
}

for (const s of schools)
  for (const mps of [7, 10, 14])
    ok(teach(s, mps, { waits: true }).done, `${s.length} m slope: led at ${mps} m/s, a leader who stops for the fallen keeps the class`);

const longest = schools.reduce((a, b) => (b.length > a.length ? b : a));
ok(teach(longest, 10).done, "racing ahead and waiting at the bottom keeps the class");
ok(!teach(longest, 10, { stopAt: 300, max: 120 }).cls.abandoned, "stopping halfway to wait keeps the class");

const school = schools[0];
{
  const fast = teach(school, 10);
  ok(fast.cls.falls >= 2, `leading at 36 km/h drops pupils (${fast.cls.falls} falls)`);
  ok(fast.done, "a pupil nobody helps gets up alone and still comes down");
  ok(teach(school, 10, { help: true }).cls.secs < fast.cls.secs, "pulling pupils up is quicker than waiting");
  ok(L.settleLesson(school.length, 60, 1).tip < L.settleLesson(school.length, 60, 0).tip, "a fall costs part of the tip");
  ok(L.settleLesson(school.length, 60, 9).tip === 0, "many falls never make the tip negative");
  const late = L.settleLesson(school.length, L.lessonLimit(school.length) + 1, 0);
  ok(late.late && late.tip === 0 && late.paid < L.lessonPay(school.length), "a late class pays less and no tip");
}
{
  const crash = teach(school, 4.5, { crashAt: 60 });
  ok(crash.fell === 0b111 && crash.cls.falls === L.PUPILS, "when the instructor crashes the whole class copies it, once");
}
{
  const cls = new L.SkiClass(school);
  const [x, z] = school.top;
  ok(cls.step(DT, x, z, 20, true, true) === 0 && !cls.arrived(...school.bottom), "a waiting class neither moves, falls nor arrives");
  cls.start(x, z);
  ok(!cls.arrived(...school.bottom), "the instructor alone at the bottom is not paid");
  const skiAway = (secs, at) => {
    for (let i = 0; i < secs * 60; i++) cls.step(DT, at, z, 5, true, false);
  };
  skiAway(L.LOST_AFTER_S - 5, x + 500);
  ok(!cls.abandoned, "there is time to turn back for a class left far behind");
  skiAway(1, x);
  skiAway(L.LOST_AFTER_S - 5, x + 500);
  ok(!cls.abandoned, "coming back to the class starts that time again");
  skiAway(10, x + 500);
  ok(cls.abandoned, "a class the instructor keeps skiing away from is lost");
  cls.pupils[1].down = 5;
  ok(cls.fallenNear(cls.pupils[1].x, cls.pupils[1].z, 3) === 1, "the fallen pupil at your feet is the one you pull up");
  cls.pullUp(1);
  ok(cls.fallenNear(x, z, 50) === -1, "a pupil pulled up is on their feet");
}
{
  const cls = new L.SkiClass({ ...school, top: [0, 0], down: [0, 1], bottom: [0, 1e6] });
  cls.start(0, 0);
  let z = 0;
  for (let i = 0; i < 700 * 60; i++) {
    z += 4.5 * DT;
    cls.step(DT, 0, z, 4.5, true, false);
  }
  ok(cls.falls === 0 && cls.pupils.every((p, i) => Math.abs(z - p.z - L.GAP_M * (i + 1)) < 8), "the class keeps up after its track has wrapped round");
}

if (bad) {
  console.error(`${bad} jobs check(s) failed`);
  process.exit(1);
}
console.log("jobs: all checks passed");
