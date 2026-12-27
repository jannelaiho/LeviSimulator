import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `export * from "./src/season/sparklers.ts"; export { burnPoint, writeStreaks } from "./src/events/joinView.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const state = (money = 100) => ({ player: { mode: "walk" }, interior: null, stats: { money } });

const s = state(M.SPARKLER_PRICE);
ok(M.sparklerCount(s) === 0 && M.sparklerWheelSlots(s, null, () => {}).length === 0, "no pack, no slot in the equipment wheel");
ok(M.buySparklers(s).ok && s.stats.money === 0 && s.seasonSparklers === M.SPARKLER_PACK, "a pack costs its price and adds five sparklers");
const refused = M.buySparklers(s);
ok(
  !refused.ok && refused.short === M.SPARKLER_PRICE && s.seasonSparklers === M.SPARKLER_PACK && s.stats.money === 0,
  "without the money nothing is sold or charged",
);
const cents = state(M.SPARKLER_PRICE - 0.4);
ok(!M.buySparklers(cents).ok && cents.seasonSparklers === undefined, "a wallet a few cents short is refused");

for (const junk of [-1, 1.5, "3", null, Number.NaN]) {
  const j = state();
  j.seasonSparklers = junk;
  ok(M.sparklerCount(j) === 0 && M.sparklerFrom(j, false, 1) === null, `a broken saved count (${String(junk)}) is no sparklers`);
}

ok(M.sparklerFrom(s, false, 1) === "pack" && M.sparklerFrom(s, false, 0.5) === "pack", "after dark a sparkler comes from the pack");
ok(M.sparklerFrom(s, false, 0.49) === null && M.sparklerFrom(s, false, 0) === null, "in daylight the pack stays in the pocket");
ok(M.sparklerFrom(s, true, 0) === "show" && M.sparklerFrom(state(), true, 1) === "show", "at a fireworks show a sparkler is handed out, pack or no pack");
ok(M.sparklerFrom(state(), false, 1) === null, "no pack and no show: nothing to light");

ok(
  M.sparklerLabel(s, "pack") === "Light a sparkler (5 left)" && M.sparklerLabel(s, "show") === "Light a sparkler" && M.sparklerLabel(s, null) === null,
  "the prompt counts the pack only when it is used",
);

M.takeSparkler(s, "show");
ok(s.seasonSparklers === 5, "a sparkler at the show takes nothing from the pack");
M.takeSparkler(s, "pack");
ok(s.seasonSparklers === 4, "lighting one from the pack takes one");

let ran = 0;
const slot = M.sparklerWheelSlots(s, "pack", () => ran++)[0];
ok(slot.id === M.SPARKLER_ACTION && slot.label === "Light a sparkler" && slot.sub === "4 left" && slot.disabled === false, "the wheel slot shows what is left");
slot.run();
ok(ran === 1, "the wheel slot lights through the same action");
const day = M.sparklerWheelSlots(s, null, () => {})[0];
ok(day.disabled === true && day.showWhenDisabled === true, "by day the slot stays in the wheel, switched off");
s.seasonSparklers = 1;
M.takeSparkler(s, "pack");
ok(M.sparklerCount(s) === 0 && M.sparklerWheelSlots(s, null, () => {}).length === 0, "the last one empties the wheel");

ok(M.sparklersSold("nye") && !M.sparklersSold("xmas") && !M.sparklersSold("winter"), "the booth sells sparklers in the New Year season only");
const rich = state(100);
rich.seasonRockets = 3;
rich.seasonSparklers = 2;
const rows = M.boothChoices(rich, 15);
ok(
  rows.length === 2 &&
    rows[0].id === M.BOOTH_ROCKETS &&
    rows[0].price === 15 &&
    rows[0].sub === "€15 · you have 3" &&
    rows[1].id === M.BOOTH_SPARKLERS &&
    rows[1].label === "5 sparklers" &&
    rows[1].price === M.SPARKLER_PRICE &&
    rows[1].sub === `€${M.SPARKLER_PRICE} · you have 2` &&
    !rows[0].disabled &&
    !rows[1].disabled,
  "the booth offers rockets and sparklers with their prices and what the player has",
);
const poor = M.boothChoices(state(M.SPARKLER_PRICE), 15);
ok(poor[0].disabled === true && poor[1].disabled === false && poor[1].sub === `€${M.SPARKLER_PRICE}`, "a row the wallet cannot pay is switched off");

ok(
  M.burnPoint(1) > M.burnPoint(0.5) && M.burnPoint(0.5) > M.burnPoint(0) && M.burnPoint(0) > 0.05,
  "the burning point moves down the wire and stops above the fist",
);
ok(M.burnPoint(7) === M.burnPoint(1) && M.burnPoint(-3) === M.burnPoint(0), "a friend's sparkler that burns too long stays on the wire");
const buf = new Float32Array(600).fill(Number.NaN);
const end = M.writeStreaks(buf, 0, 10, 20, 30, 3, 5);
let far = 0;
for (let i = 0; i < end; i += 3) far = Math.max(far, Math.hypot(buf[i] - 10, buf[i + 1] - 20, buf[i + 2] - 30));
ok(
  end % 6 === 0 && end > 0 && end <= 600 && !buf.subarray(0, end).some(Number.isNaN) && Number.isNaN(buf[end] ?? Number.NaN),
  "one sparkler writes whole lines and nothing past its own share",
);
ok(far > 0.1 && far < 0.4, `sparks stay close to the burning point (${far.toFixed(2)} m)`);
const again = new Float32Array(600);
M.writeStreaks(again, 0, 10, 20, 30, 3, 5);
const later = new Float32Array(600);
M.writeStreaks(later, 0, 10, 20, 30, 4, 5);
ok(
  again.every((v, i) => v === buf[i] || i >= end) && later.some((v, i) => i < end && v !== buf[i]),
  "the sparks hold still within a moment and change with the next",
);

if (bad) {
  console.error(`SOME FAILED (${bad})`);
  process.exit(1);
}
