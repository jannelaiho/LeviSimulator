import { installStorageStub } from "./helpers/browser.mjs";
import { build } from "./helpers/build.mjs";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const root = new URL("..", import.meta.url).pathname;
const dir = mkdtempSync(join(tmpdir(), "levi-cabinsphone-"));
const outfile = join(dir, "bundle.mjs");
await build({
  stdin: {
    contents: [
      `import "./src/render/flagSim.ts";`,
      `export * from "./src/cabins/phoneModel.ts";`,
      `export * from "./src/cabins/catalogue.ts";`,
      `export { newState } from "./src/sim/state.ts";`,
    ].join("\n"),
    resolveDir: root,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  outfile,
  write: true,
  logLevel: "silent",
});
installStorageStub();
const g = await import(pathToFileURL(outfile).href);
rmSync(dir, { recursive: true, force: true });

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const at = (id) => ({ cabin1: { x: 100, z: 0 }, cabin2: { x: 0, z: -50 }, cabin3: { x: -30, z: 40 } })[id] ?? null;
const fresh = (money) => {
  const s = g.newState();
  s.stats.money = money;
  s.player.x = 0;
  s.player.z = 0;
  return s;
};

{
  const s = fresh(5000);
  const cards = g.cabinCards(s, at);
  ok(cards.length === 3 && !cards.some((c) => c.id === "cabin4"), "a cabin with no building is left out");
  ok(
    cards.every((c) => c.status === "free" && c.rent && c.buy && !c.rentShort && !c.buyShort),
    "a new character can rent or buy each one",
  );
  ok(cards[0].dist === 100 && cards[0].arrow === "→", "a cabin due east is 100 m and points right");
  ok(cards[1].dist === 50 && cards[1].arrow === "↑", "a cabin to the north (smaller z) points up");
  ok(cards[2].arrow === "↙", "a cabin to the south-west points down-left");
}
{
  const s = fresh(90);
  const c = g.cabinCards(s, at)[0];
  ok(c.rentShort && c.buyShort, "a short wallet is flagged on both buttons");
}
{
  const s = fresh(5000);
  g.rentCabin(s, "cabin1");
  const cards = g.cabinCards(s, at);
  ok(cards[0].status === "rented" && cards[0].rent === null && cards[0].buy !== null, "a rented cabin offers buying but not another rent");
  ok(cards[1].rent && /instead of Kelo cabin/.test(cards[1].rent.label), "renting another one says the running key goes back");
  s.time = s.cabins.rent.until - 60;
  ok(/^Stay 3 more nights/.test(g.cabinCards(s, at)[0].rent?.label) && !g.cabinCards(s, at)[0].rentShort, "on the last day it offers more nights");
  s.stats.money = 90;
  ok(g.cabinCards(s, at)[0].rentShort, "which a short wallet cannot press");
  s.stats.money = 5000;
  g.buyCabin(s, "cabin1");
  const c = g.cabinCards(s, at)[0];
  ok(c.status === "owned" && c.rent === null && c.buy === null && c.line === "Yours", "an owned cabin offers nothing to buy");
}

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
