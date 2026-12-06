// Node unit checks for the things commands (src/things/sim.ts): the ATM, the vending machine, the woodpile and the
// mailbox change SimState only through applyThingsCommand, report back by tag, and reading creates nothing.
//   node tests/things-unit.mjs     Ends with "ALL OK" (exit 0) or "SOME FAILED" (exit 1).
// The modules import without extensions, so they are bundled in memory with esbuild (a vite dependency).
import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: [`export * from "./src/things/sim.ts";`, `export { newState } from "./src/sim/state.ts";`].join("\n"),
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
const { applyThingsCommand, thingsView, atmMenu, vendMenu, atmCardIn, ATM, WARMER_PRICE, newState } = M;

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const s = newState(0, 0, 12345);
s.stats.money = 100;
s.stats.intox = 0;

// reading creates nothing
ok(thingsView(s).atm.bank === ATM.BANK_START && atmMenu(s).length >= 2 && vendMenu(s, "vend:1:1").length === 4, "menus read the starting values");
ok(s.things === undefined, "reading the menus leaves SimState untouched");
ok(atmCardIn(s) === false, "no card stuck in a machine at the start");

// ATM: one withdrawal a day, reported back by tag
ok(applyThingsCommand(s, { a: "atm", id: "atm:withdraw", tag: 7 }) === null, "an ATM choice buys nothing");
ok(Math.round(s.stats.money) === 100 + ATM.WITHDRAW - ATM.FEE, `withdraw: wallet ${s.stats.money}`);
ok(s.things.atm.bank === ATM.BANK_START - ATM.WITHDRAW, "withdraw: the account goes down");
ok(s.things.res?.tag === 7 && s.things.res.pack === false, "the ATM choice reports its tag");
applyThingsCommand(s, { a: "atm", id: "atm:withdraw", tag: 8 });
ok(Math.round(s.stats.money) === 100 + ATM.WITHDRAW - ATM.FEE && s.things.res.tag === 8, "a second withdrawal the same day does nothing");

// vending: an item goes through the buy path (returned), hand warmers are handled here
const m0 = s.stats.money;
let got = null;
for (let i = 0; i < 20 && !got; i++) {
  s.things.jam = null;
  got = applyThingsCommand(s, { a: "vend", machine: "vend:1:1", id: "vend:water" });
}
ok(got === "water", `bottled water comes back as an item to buy (${got})`);
s.things.jam = null;
s.stats.money = 50;
let warm = false;
for (let i = 0; i < 20 && !warm; i++) {
  s.things.jam = null;
  s.stats.money = 50;
  applyThingsCommand(s, { a: "vend", machine: "vend:1:1", id: "vend:warmers" });
  warm = s.things.warmers > 0 && s.stats.money === 50 - WARMER_PRICE;
}
ok(warm, "hand warmers are paid and handed out by the command");
ok(m0 > 0 && applyThingsCommand(s, { a: "vend", machine: "vend:1:1", id: "vend:nope" }) === null, "an unknown vending choice does nothing");

// woodpile: one log at a time
s.things.logs = 0;
applyThingsCommand(s, { a: "log" });
ok(s.things.logs === 1, "a log taken");
applyThingsCommand(s, { a: "log" });
ok(s.things.logs === 1, "still one log after a second try");
applyThingsCommand(s, { a: "feed", heat: "no-such-fire" });
ok(s.things.logs === 1, "feeding a fire that is not there keeps the log");

// mailbox: reported back by tag
const n0 = s.things.mailN;
applyThingsCommand(s, { a: "mail", cards: false, tag: 9 });
ok(s.things.mailN === n0 + 1 && s.things.res.tag === 9 && s.things.res.pack === false, "a mailbox peek reports its tag (no pack without cards)");

// a snack stuck in a machine that is not placed any more: the price comes back, once, and only for that machine
{
  const g = newState(0, 0, 7);
  g.stats.money = 10;
  g.things = undefined;
  applyThingsCommand(g, { a: "unjam", machine: "vend:1:1" });
  ok(g.stats.money === 10, "no jam: handing one back changes nothing");
  g.things.jam = { id: "vend:5:5", item: "water", price: 3 };
  applyThingsCommand(g, { a: "unjam", machine: "vend:1:1" });
  ok(g.things.jam?.id === "vend:5:5" && g.stats.money === 10, "another machine's jam stays");
  applyThingsCommand(g, { a: "unjam", machine: "vend:5:5" });
  ok(g.things.jam === null && g.stats.money === 13, "the gone machine's jam is cleared and its price given back");
  applyThingsCommand(g, { a: "unjam", machine: "vend:5:5" });
  ok(g.stats.money === 13, "and only once");
}

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
