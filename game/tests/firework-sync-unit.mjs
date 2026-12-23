import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `export { firePlan } from "./src/events/firePlan.ts"; export { villageShells } from "./src/season/villageShow.ts";`,
    resolveDir: process.cwd(),
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const m = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
let failures = 0;
const check = (c, name) => {
  console.log(`${c ? "PASS" : "FAIL"} ${name}`);
  if (!c) failures++;
};

let same = true;
for (let i = 0; i < 500; i++) same &&= JSON.stringify(m.firePlan(1000 + i)) === JSON.stringify(m.firePlan(1000 + i + 0.7));
check(same, "everyone in the same world minute gets the same burst");
let quiet = 0,
  triple = 0,
  countOk = true;
for (let i = 0; i < 2000; i++) {
  const p = m.firePlan(i);
  if (!p) quiet++;
  else {
    if (p.k === 3) triple++;
    countOk &&= p.k >= 1 && p.k <= 3;
  }
}
check(quiet > 300 && quiet < 500, "about a fifth of the minutes are quiet");
check(triple > 200 && triple < 600 && countOk, "some minutes send up three, never more");
check(new Set(Array.from({ length: 50 }, (_, i) => m.firePlan(i)?.seed)).size > 30, "different minutes seed different shells");

const seen = (minute) => JSON.stringify(m.villageShells(minute, sites).map(({ t, ...shell }) => shell));
const sites = {
  main: [
    [-2000, -1500],
    [-2050, -1450],
    [-2100, -1400],
    [-2150, -1350],
    [-2200, -1300],
    [-2250, -1250],
    [-2300, -1200],
  ],
};
let shells = 0,
  planned = 0,
  near = true;
for (let i = 0; i < 500; i++) {
  planned += m.firePlan(i)?.k ?? 0;
  for (const s of m.villageShells(i, sites)) {
    shells++;
    near &&= sites.main.some(([x, z]) => Math.hypot(s.x - x, s.z - z) < 45);
  }
}
check(shells === planned, "every planned shell of the village fireworks goes up");
check(near, "the village fireworks go up from the slope");
check(
  [76, 77, 78, 79].every((i) => seen(i) === seen(i + 1440 * 3)),
  "friends on different trip days see the same shells",
);
if (failures) process.exit(1);
