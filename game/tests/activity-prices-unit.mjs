// Node unit checks for what it costs a new player to take part: a day on the slopes (rental + lift pass), one tour
// and a cabin rent each stay within what a first hour of play earns, and the long-term money sinks stay well above them.
import { build } from "esbuild";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const root = new URL("..", import.meta.url).pathname;
const dir = mkdtempSync(join(tmpdir(), "levi-prices-"));
const outfile = join(dir, "bundle.mjs");
await build({
  stdin: {
    contents: [
      `export { ITEMS } from "./src/sim/items.ts";`,
      `export { TOURS, TOUR_IDS, AURORA_SLED_EXTRA } from "./src/tours/defs.ts";`,
      `export { RENT_PRICE, BUY_PRICE } from "./src/cabins/catalogue.ts";`,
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
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
const g = await import(pathToFileURL(outfile).href);
rmSync(dir, { recursive: true, force: true });

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const slopes = g.ITEMS.rental.price + g.ITEMS.liftpass.price;
ok(slopes <= 70, `a first day on the slopes (skis + lift pass) is €${slopes}, at most €70`);
ok(g.ITEMS.xcclassic.price <= g.ITEMS.rental.price && g.ITEMS.xcskate.price <= g.ITEMS.rental.price, "cross-country skis cost no more than downhill rental");
ok(
  g.TOUR_IDS.every((id) => g.TOURS[id].price <= 40),
  "every tour costs at most €40",
);
ok(g.TOURS.aurora.price + g.AURORA_SLED_EXTRA <= 40, "the aurora hunt with the sled stays within €40");
ok(g.RENT_PRICE <= 100, "renting a cabin for the stay is at most €100");
ok(g.BUY_PRICE >= 3000 && g.BUY_PRICE >= g.RENT_PRICE * 20, "buying a cabin stays the big money sink");

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
