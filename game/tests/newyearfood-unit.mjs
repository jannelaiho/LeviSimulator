import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();
const { bundleWorld } = await import("./helpers/world.mjs");
const M = await bundleWorld(`
export { seasonAt } from "./src/season/calendar.ts";
export { linesOfTheDay } from "./src/mammi/rules.ts";
export { nakitServed, servesNakit, COUNTER_LINES } from "./src/newyearfood/rules.ts";
export { wx } from "./src/weather/state.ts";
export { wxPanelLines } from "./src/weather/runtime.ts";
export { styleMenu, ITEMS } from "./src/sim/items.ts";
export { tuikkuMenu } from "./src/interiors/tuikku.ts";
export { lineFor } from "./src/npc/talk.ts";
export { counterChoices, COUNTER_GROUPS, COUNTER_REST } from "./src/ui/counterChoices.ts";
export { layoutChoices } from "./src/ui/choiceLayout.ts";
export { newState } from "./src/sim/state.ts";
export { applyCommand } from "./src/sim/commands.ts";
`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const helsinki = (y, mo, d, h, mi = 0) => M.seasonAt(Date.UTC(y, mo - 1, d, h - 2, mi));
const EVE = helsinki(2026, 12, 31, 12);
const FIRST = helsinki(2027, 1, 1, 12);
ok(!M.nakitServed(helsinki(2026, 12, 30, 23, 59)) && M.nakitServed(helsinki(2026, 12, 31, 0)), "it starts at midnight in Finland on 31 December");
ok(M.nakitServed(helsinki(2027, 1, 1, 0)) && M.nakitServed(helsinki(2027, 1, 1, 23, 59)), "it is served through the change of year and all of 1 January");
ok(!M.nakitServed(helsinki(2027, 1, 2, 0)) && !M.nakitServed(helsinki(2027, 1, 31, 12)) && !M.nakitServed(helsinki(2027, 12, 1, 12)), "and on no other day");

const menuOn = (style, day, hour) => {
  M.wx.season = day;
  return M.styleMenu(style, hour);
};
const PLACES = ["lappish", "restaurant", "cafe", "kiosk", "bar", "apres", "pub"];
const extras = ["hunt:sell", "crime:shift"].map((id) => ({ kind: "action", id, label: id }));
for (const style of PLACES) {
  ok(
    [EVE, FIRST].every((day) => [2, 12, 23.5, undefined].every((h) => menuOn(style, day, h)[0].id === "nakit")),
    `${style}: first on the list on both days, at any hour`,
  );
  const menu = menuOn(style, FIRST, 20);
  ok(menu.filter((e) => e.id === "nakit").length === 1, `${style}: and there once`);
  ok(
    menuOn(style, helsinki(2026, 12, 30, 12), 12).every((e) => e.id !== "nakit") && menuOn(style, helsinki(2027, 1, 2, 12), 12).every((e) => e.id !== "nakit"),
    `${style}: not the day before or the day after`,
  );
  const choices = M.counterChoices([...menu, ...extras], 100, () => 1);
  const top = M.layoutChoices(choices, M.COUNTER_GROUPS, M.COUNTER_REST)?.[0];
  ok(top?.kind === "item" && choices[top.item].id === "nakit", `${style}: it is the first choice at the counter`);
  ok(M.linesOfTheDay(FIRST, 20, style) === M.COUNTER_LINES, `${style}: the staff say so`);
}
ok(
  ["asian", "seafood", "club:disco", "shop", "sauna"].every((q) => !M.servesNakit(q) && menuOn(q, EVE, 22).every((e) => e.id !== "nakit")),
  "the ramen place, the fish place, the club, the shop and the sauna keep to their own",
);

const thursday = menuOn("cafe", EVE, 12);
ok(
  EVE.soupDay && thursday[0].id === "nakit" && thursday[1].id === "hernekeitto",
  "31 December 2026 is a Thursday: the café has the sausages and then the pea soup",
);
ok(
  menuOn("pub", EVE, 12).every((e) => e.id !== "hernekeitto"),
  "the pub gets the sausages and no soup",
);
ok(
  M.linesOfTheDay(EVE, 12) === M.COUNTER_LINES && M.linesOfTheDay(EVE, 12, "asian") === null,
  "the sausages are what the lunch counter talks about that Thursday",
);
ok(
  M.linesOfTheDay(helsinki(2027, 1, 7, 12), 12, "pub") === null && M.linesOfTheDay(helsinki(2027, 1, 7, 12), 12, "cafe") !== null,
  "an ordinary Thursday: soup talk at the café, none at the pub",
);

M.wx.season = FIRST;
const tuikku = M.tuikkuMenu("counter", () => 0, 12);
ok(tuikku.items[0].id === "nakit" && /potato salad/.test(tuikku.line), "the fell-top self-service has it, and says so");
ok(
  M.wxPanelLines().some((l) => /sausages and potato salad/.test(l)),
  "the day's outlook names it",
);
M.wx.season = helsinki(2027, 1, 2, 12);
ok(!M.wxPanelLines().some((l) => /sausages/.test(l)) && M.tuikkuMenu("counter", () => 0, 12).items[0].id !== "nakit", "and on 2 January neither does");

const rngOf = (values) => {
  let i = 0;
  return { next: () => values[i++ % values.length], int: (n) => 0, pick: (a) => a[0] };
};
M.wx.season = FIRST;
const said = new Set();
for (const role of ["local", "tourist", "skier", "kid"]) said.add(M.lineFor(role, rngOf([0.1, 0]), 12));
ok([...said].every((l) => /sausage|potato salad/i.test(l)) && said.size === 4, "villagers remark on it now and then");

const diner = M.newState(0, 0, 5);
diner.player.mode = "inside";
M.applyCommand(diner, { type: "buy", item: "nakit" }, { interior: () => null, features: { venues: [] }, heightAt: () => 0 });
ok(diner.stats.money === 2500 - M.ITEMS.nakit.price && M.ITEMS.nakit.price === 9, "a plate costs €9");
ok(
  [M.ITEMS.nakit.name, ...M.ITEMS.nakit.lines, ...M.COUNTER_LINES].every((t) => t.length <= 150),
  "no text is longer than a message may be",
);

if (bad) {
  console.error(`${bad} FAILED`);
  process.exit(1);
}
console.log("newyearfood-unit: all passed");
