import { build } from "./helpers/build.mjs";
import { readFileSync } from "node:fs";

const out = await build({
  stdin: {
    contents: [
      `export { newState, day, hourOfDay } from "./src/sim/state.ts";`,
      `export { applyCommand } from "./src/sim/commands.ts";`,
      `export { sleep } from "./src/sim/stats.ts";`,
      `export { styleMenu, venueMenu } from "./src/sim/items.ts";`,
      `export { priceOf } from "./src/sim/party.ts";`,
      `export { venueStyle } from "./src/sim/venueStyle.ts";`,
      `export { counterChoices } from "./src/ui/counterChoices.ts";`,
    ].join("\n"),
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
const { newState, day, hourOfDay, applyCommand, sleep, styleMenu, venueMenu, priceOf, venueStyle, counterChoices } = M;

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const features = JSON.parse(readFileSync(new URL("../public/world/features.json", import.meta.url), "utf8"));
const w = { features, heightAt: () => 0, interior: () => null, collide: () => false };
const HAPPY_HOUR = 16;

{
  const seen = new Set();
  const wrong = [];
  let tried = 0;
  for (const v of features.venues)
    for (const hour of [11, HAPPY_HOUR, 22])
      for (const visits of [0, 6, 15]) {
        const style = venueStyle(v.kind, v.name);
        const key = `${style}:${v.kind}:${hour}:${visits}`;
        if (seen.has(key)) continue;
        seen.add(key);
        const s = newState(0, 0, 1);
        s.time = hour * 60;
        s.player.mode = "inside";
        s.player.venueId = v.id;
        s.party = { day: 1, today: 0, shotsToday: 0, regular: { [v.id]: visits }, ach: [], contest: null, djT: 90, sweetDay: 0, surfSeq: 0, cheerSeq: 0 };
        for (const c of counterChoices([...styleMenu(style, hour), ...venueMenu(v.kind, hour)], 1e4, (id) => priceOf(s, id, w))) {
          if (c.price === undefined) continue;
          const command = c.entry.kind === "item" ? { type: "buy", item: c.id } : { type: "act", action: c.id };
          for (const [money, left] of [
            [c.price, 0],
            [c.price - 1, c.price - 1],
          ]) {
            const t = structuredClone(s);
            t.stats.money = money;
            applyCommand(t, command, w);
            tried++;
            if (Math.abs(t.stats.money - left) > 1e-9 || !t.venueLine) wrong.push(`${v.name} ${c.id} €${c.price}: had ${money}, left ${t.stats.money}`);
          }
        }
      }
  ok(
    tried > 1000 && !wrong.length,
    `${tried} counter purchases: exactly enough buys at the shown price, a euro less is refused with a line ${wrong.slice(0, 5).join("; ")}`,
  );
}

for (const item of ["rental", "boardrental", "xcclassic", "xcskate"])
  for (const board of [false, true]) {
    const s = newState(0, 0, 1);
    s.stats.money = 500;
    applyCommand(s, { type: "drive", cmd: { a: "stealSkis", itemId: 5, board, x: 0, z: 0 } }, w);
    const stolen = s.drive.skis;
    applyCommand(s, { type: "buy", item }, w);
    ok(
      stolen && s.stats.money === 500 && s.drive.skis === stolen && s.venueLine.includes(stolen.label),
      `${item} with the stolen ${stolen?.label} is refused, unpaid`,
    );
  }

{
  const s = newState(0, 0, 1);
  s.stats.money = 500;
  const held = ["beer", "pulla", "lonkero"].map((item) => {
    s.carry = undefined;
    const before = s.record.drinks;
    applyCommand(s, { type: "buy", item }, w);
    return [!!s.carry?.hand, s.record.drinks - before].join();
  });
  ok(held.join(" ") === "true,1 false,0 true,1", `a drink bought to go counts as a drink (${held.join(" ")})`);
}

for (const [h, days, name] of [
  [23, 1, "an evening"],
  [3, 0, "the small hours"],
  [5, 0, "after the clubs close"],
  [6, 1, "the morning"],
  [10, 1, "a day in bed"],
]) {
  const s = newState(0, 0, 1);
  s.time = 1440 + h * 60;
  const d = day(s);
  sleep(s);
  ok(hourOfDay(s) === 9 && day(s) === d + days, `bed at ${h}:00 (${name}): up at 09:00, ${days} day(s) on`);
}

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
