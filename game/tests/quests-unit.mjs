import { installStorageStub } from "./helpers/browser.mjs";
import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `
      export { QUESTS, QUEST_BY_ID, wheelTitle } from "./src/quests/defs.ts";
      export { STEP_QUESTS } from "./src/legend/steps.ts";
      export { touchText } from "./src/ui/touchTexts.ts";
      export { FINALES } from "./src/legend/finales.ts";
      export { FINALES_MORE } from "./src/legend/finales-more.ts";
      export { applyCommand } from "./src/sim/commands.ts";
      export { newState } from "./src/sim/state.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
installStorageStub();
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
const { QUESTS, QUEST_BY_ID, wheelTitle, STEP_QUESTS, touchText, FINALES, FINALES_MORE, applyCommand, newState } = M;

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const def = (id) => QUEST_BY_ID.get(id) ?? [...FINALES, ...FINALES_MORE].find((d) => d.id === id);
const run = (over = {}) => ({ step: 0, n: 0, k: 0, t: 0, a: 0, b: 0, x: 40, z: 50, ...over });
const spot = { x: 0, z: 0 };
const ctx = (over = {}) => ({
  s: { time: 600, player: { x: 0, z: 0 }, carry: { hand: null } },
  places: { gondola: spot, village: spot, areena: spot, frontBase: spot },
  giver: () => spot,
  nearestBar: () => spot,
  toast() {},
  celebAt: null,
  celebPos: null,
  ...over,
});

for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
  const s = newState(0, 0, seed);
  s.player.mode = "inside";
  applyCommand(s, { type: "act", action: "avanto" }, {});
  ok(s.dips === 1, `seed ${seed}: an ice-hole dip is counted whatever line it shows ("${s.events.at(-1)?.text.slice(0, 40)}")`);
}

for (const [id, step, name] of [
  ["lost_tourist", 0, "Günther"],
  ["farewell_night", 0, "Günther"],
  ["reindeer", 2, "Rudolf-Pekka"],
  ["poro_parade", 0, "Rudolf-Pekka"],
  ["poro_parade", 1, "Rudolf-Pekka"],
]) {
  const near = def(id).target(run({ step }), ctx());
  const lost = def(id).target(run({ step, k: 1 }), ctx());
  ok(near.x === 0 && near.z === 0, `${id} step ${step + 1}: the arrow shows the way while they follow`);
  ok(lost.x === 40 && lost.z === 50 && lost.label.startsWith(name), `${id} step ${step + 1}: the arrow turns back to ${name} once lost`);
  ok(
    def(id)
      .progress(run({ step, k: 1 }), ctx())
      .includes("he lost you"),
    `${id} step ${step + 1}: the tracker says so`,
  );
}

const cut = [...QUESTS, ...STEP_QUESTS, ...FINALES, ...FINALES_MORE].map(wheelTitle).filter((t) => t.length > 22 || t.endsWith("…"));
ok(!cut.length, `no quest's name is cut on the wheel ${cut.join(", ")}`);

const NAMES_KEY = /(?<![\p{L}\p{N}.'’])(?:[B-HJ-Z]|Shift|Space)(?![\p{L}\p{N}'’])/u;
for (const q of [...QUESTS, ...STEP_QUESTS, ...FINALES, ...FINALES_MORE])
  for (const text of [q.pitch, ...q.steps])
    if (NAMES_KEY.test(text)) ok(!NAMES_KEY.test(touchText(text)), `${q.id} names no key on a phone: "${touchText(text)}"`);
for (const text of [def("butt_slide").pitch, ...def("butt_slide").steps])
  ok(
    text.includes("Shift+C") && touchText(text).includes("Butt-slide, under Gear and emotes in the menu"),
    "Bum boarding says how to sit down, with the keys and on a phone",
  );

const park = { x: 7, z: 9, label: "Junior Park (jumps)", icon: "🛹" };
ok(def("backflip").target(run(), ctx({ places: { funPark: park } })).x === 7, "Send it points to the jumps");
ok(def("backflip").target(run(), ctx({ places: { funPark: null } })) === null, "Send it points nowhere without a jump park");
ok(def("style_points").target(run({ n: 70 }), ctx({ places: { funPark: park } })) === null, "Style points stops pointing once a trick has scored");

const selfie = def("selfie");
ok(selfie.progress(run(), ctx({ celebAt: 1185 })) === "expected at 19:45", "Paparazzi tells when the celebrity comes");
ok(selfie.progress(run(), ctx({ celebAt: 590 })).startsWith("in town"), "Paparazzi tells when they are out of sight");
ok(selfie.progress(run(), ctx()).startsWith("gone for today"), "Paparazzi tells when it is too late today");

for (const [id, step] of [
  ["lonkero", 0],
  ["sauna_night", 1],
]) {
  const c = ctx();
  ok(def(id).progress(run({ step }), c) === "", `${id}: empty hands need no hint`);
  c.s.carry.hand = { item: "beer", sips: 2, total: 5 };
  ok(def(id).progress(run({ step }), c).includes("hands are full"), `${id}: a drink in hand is why the lonkero would not stay in it`);
  c.s.carry.hand.sips = 0;
  ok(def(id).progress(run({ step }), c) === "", `${id}: an empty glass is no obstacle`);
}

console.log(bad ? `SOME FAILED (${bad})` : "ALL OK");
if (bad) process.exit(1);
