import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();
const { bundleWorld } = await import("./helpers/world.mjs");
const M = await bundleWorld(`
export { seasonAt } from "./src/season/calendar.ts";
export { tvLabelOfTheDay, tvLinesOfTheDay } from "./src/skijumptv/rules.ts";
export { iconFor } from "./src/ui/touchIcons.ts";
`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const MOST = 150;
const at = (mo, d, hourUtc = 10, y = 2027) => M.seasonAt(Date.UTC(y, mo - 1, d, hourUtc));
const shown = (day) => [M.tvLabelOfTheDay(day), M.tvLinesOfTheDay(day)];

for (const [name, day] of [
  ["1 January", at(1, 1)],
  ["6 January", at(1, 6)],
]) {
  const [label, lines] = shown(day);
  ok(typeof label === "string" && /ski jumping/.test(label), `${name}: the prompt names the ski jumping`);
  ok(M.iconFor(label) === "eye", `${name}: the touch button keeps the eye`);
  ok(lines?.length >= 2 && lines.every((l) => l.length <= MOST), `${name}: at least two lines, none over ${MOST} characters`);
}
ok(shown(at(1, 1))[0] !== shown(at(1, 6))[0] && shown(at(1, 1))[1] !== shown(at(1, 6))[1], "the two days show different rounds");

for (const [mo, d] of [
  [12, 31],
  [1, 2],
  [1, 5],
  [1, 7],
  [2, 1],
  [2, 6],
  [12, 1],
  [12, 6],
])
  ok(
    shown(at(mo, d)).every((v) => v === null),
    `${d}.${mo}.: the usual programme`,
  );

ok(shown(at(12, 31, 22, 2026))[0] !== null, "the day turns at midnight in Finland, not in Greenwich");
ok(shown(at(1, 6, 22))[0] === null, "and ends at midnight in Finland");

if (bad) process.exit(1);
console.log("ski jumping on tv: ok");
