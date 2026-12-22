import { build } from "./helpers/build.mjs";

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

ok(thingsView(s).atm.bank === ATM.BANK_START && atmMenu(s).length >= 2 && vendMenu(s, "vend:1:1").length === 4, "menus read the starting values");
ok(s.things === undefined, "reading the menus leaves SimState untouched");
ok(atmCardIn(s) === false, "no card stuck in a machine at the start");

ok(applyThingsCommand(s, { a: "atm", id: "atm:withdraw", tag: 7 }) === null, "an ATM choice buys nothing");
ok(Math.round(s.stats.money) === 100 + ATM.WITHDRAW - ATM.FEE, `withdraw: wallet ${s.stats.money}`);
ok(s.things.atm.bank === ATM.BANK_START - ATM.WITHDRAW, "withdraw: the account goes down");
ok(s.things.res?.tag === 7, "the ATM choice reports its tag");
applyThingsCommand(s, { a: "atm", id: "atm:withdraw", tag: 8 });
ok(Math.round(s.stats.money) === 100 + ATM.WITHDRAW - ATM.FEE && s.things.res.tag === 8, "a second withdrawal the same day does nothing");

s.stats.money = 0;
s.things.atm = { bank: 0, debt: 0, wdDay: 0, parentsDay: 0, odDay: 0, eatenDay: 0 };
ok(
  atmMenu(s).some((e) => e.id === "atm:parents"),
  "the parents transfer is available to a player with no wallet or account",
);
ok(
  atmMenu(s).some((e) => e.id === "atm:overdraft"),
  "the emergency overdraft is available at a zero balance",
);
s.stats.money = 100;
s.things.atm = { bank: ATM.BANK_START, debt: 0, wdDay: 0, parentsDay: 0, odDay: 0, eatenDay: 0 };

{
  const g = newState(0, 0, 7);
  g.stats.money = 0;
  applyThingsCommand(g, { a: "atm", id: "atm:balance", tag: 1 });
  g.things.atm.bank = ATM.FEE;
  ok(!atmMenu(g).some((e) => e.id === "atm:withdraw"), "an account that only covers the fee offers no withdrawal");
  applyThingsCommand(g, { a: "atm", id: "atm:withdraw", tag: 2 });
  ok(g.stats.money === 0 && g.things.atm.bank === ATM.FEE, "and the machine takes nothing");
  g.things.atm.bank = ATM.FEE + 1;
  applyThingsCommand(g, { a: "atm", id: "atm:withdraw", tag: 3 });
  ok(g.stats.money === 1 && g.things.atm.bank === 0, "one euro over the fee comes out");
}

{
  const g = newState(0, 0, 7);
  g.stats.money = 0;
  applyThingsCommand(g, { a: "atm", id: "atm:overdraft", tag: 1 });
  ok(g.stats.money === ATM.OD_CASH && g.things.atm.debt === ATM.OD_DEBT, "the overdraft pays out and is owed");
  g.things.atm.bank = 200;
  const left = 200 - ATM.OD_DEBT;
  ok(
    atmMenu(g).some((e) => e.id === "atm:withdraw" && e.label.includes(`€${left} `)),
    "the machine offers what is left after the overdraft",
  );
  applyThingsCommand(g, { a: "atm", id: "atm:withdraw", tag: 2 });
  ok(g.things.atm.debt === 0 && g.things.atm.bank === 0 && g.stats.money === ATM.OD_CASH + left - ATM.FEE, "a withdrawal pays the overdraft back first");
  g.stats.money = 0;
  g.things.atm.wdDay = 0;
  g.things.atm.bank = g.things.atm.debt = 240;
  const offers = (id) => atmMenu(g).some((e) => e.id === id);
  ok(offers("atm:repay") && !offers("atm:withdraw") && !offers("atm:parents"), "an account that is all owed can pay the overdraft off");
  applyThingsCommand(g, { a: "atm", id: "atm:repay", tag: 3 });
  ok(g.things.atm.debt === 0 && g.things.atm.bank === 0 && offers("atm:parents") && !offers("atm:repay"), "and the parents can help again after it");
}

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

s.things.logs = 0;
applyThingsCommand(s, { a: "log" });
ok(s.things.logs === 1, "a log taken");
applyThingsCommand(s, { a: "log" });
ok(s.things.logs === 1, "still one log after a second try");
applyThingsCommand(s, { a: "feed", heat: "no-such-fire" });
ok(s.things.logs === 1, "feeding a fire that is not there keeps the log");

const n0 = s.things.mailN;
applyThingsCommand(s, { a: "mail", tag: 9 });
ok(s.things.mailN === n0 + 1 && s.things.res.tag === 9, "a mailbox peek reports its tag");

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
