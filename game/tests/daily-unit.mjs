import { installBody } from "./helpers/body.mjs";
import { build } from "./helpers/build.mjs";
import { installBrowserStubs, memStorage } from "./helpers/browser.mjs";

const storage = memStorage();
installBrowserStubs({ storage });
globalThis.document.getElementById = () => null;
globalThis.location.search = "?dailytest";
const out = await build({
  stdin: {
    contents: `export { installBody } from "./src/npc/body/mesh.ts"; export { Daily } from "./src/daily/index.ts"; export { pageMemory } from "./src/profiles/keptJson.ts"; export { TPL_BY_ID, fmtProgress } from "./src/daily/templates.ts"; export { StreakStore, oldStreak } from "./src/daily/streak.ts"; export { newState } from "./src/sim/index.ts"; export { RemotePlayers } from "./src/net/remotes.ts"; export { Scene } from "three"; export { seasonFrame } from "./src/season/index.ts"; export { toRealNewYear } from "./src/season/index.ts"; export { MidnightGreeting } from "./src/season/midnightGreeting.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  define: { "import.meta.env.DEV": "false" },
  format: "esm",
  platform: "browser",
  write: false,
  logLevel: "silent",
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
installBody(M);
const { Daily, TPL_BY_ID, fmtProgress, StreakStore, oldStreak, newState, RemotePlayers, Scene, seasonFrame, toRealNewYear, MidnightGreeting } = M;
let failures = 0;
const check = (c, name) => {
  console.log(`${c ? "PASS" : "FAIL"} ${name}`);
  if (!c) failures++;
};

const unitTpl = (u) => [...TPL_BY_ID.values()].find((t) => t.unit === u);
check(fmtProgress(unitTpl("bars"), 1, 2) === "1 / 2 different bars", "a goal's progress names its unit once");
check(fmtProgress(unitTpl("×"), 1, 2) === "1 / 2 times", "counted goals read as numbers");

const KEY = "levisim.daily.v1";
const NOW = Date.UTC(2026, 11, 23, 10);
const NO_SERVER = { map: new Map(), clockKnown: () => false, serverDate: () => NOW };
let away = false;
const open = (cardDue, onSave = () => {}, kept = () => true, remotes = NO_SERVER, client = { isOnline: false, status: "offline" }) => {
  const state = newState(0, 0);
  const toasts = [];
  const daily = new Daily({
    world: { features: { pistes: [], spawns: [], venues: [] } },
    hud: { toast: (t) => toasts.push(t.text) },
    commands: [],
    net: {
      client,
      remotes,
      listenQuest: (_qid, f) => (hear = f),
      chat: { line: (_k, t) => lines.push(t) },
    },
    getState: () => state,
    char: () => ({ id: "a" }),
    chosen: () => "a",
    streaks: new StreakStore(["a"], oldStreak(null)),
    runs: () => false,
    ran: () => false,
    save: () => onSave(state),
    kept,
    cardDue: () => cardDue,
    away: () => away,
    achv: { setToday: () => {} },
  });
  return { daily, state, toasts, step: (dt) => daily.update(dt, state, true) };
};
let hear;
const lines = [];
const told = (toasts) => toasts.filter((t) => t.includes("three challenges are up")).length;

const carded = open(true);
carded.step(0.3);
check(told(carded.toasts) === 0, "the challenges are not announced when the Today card is about to show them");
carded.daily.flush(true);
const again = open(false);
again.step(0.3);
check(told(again.toasts) === 0, "nor after a reload the same day");

const today = Math.floor(NOW / 86_400_000);
for (let i = 0; i < 50; i++) hear(9, "Mallory", "mark", [3, today + i * 7]);
check(lines.length === 1, "one player's cleared challenges are told once, whatever day they give");
hear(9, "Aino", "mark", [1, today - 1]);
check(lines.length === 2, "another player under the same number is told too, also from the day before");
for (let i = 0; i < 50; i++) hear(9, `Mallory${i}`, "mark", [3, today]);
check(lines.length === 2, "but new names do not fill the chat");

storage.removeItem(KEY);
const plain = open(false);
plain.step(0.3);
plain.step(0.3);
check(told(plain.toasts) === 1, "without the card they are announced once");

const landing = open(false);
const cash = () => landing.toasts.filter((t) => t.includes("allowance")).length + landing.state.events.filter((t) => t.text.includes("allowance")).length;
away = true;
for (let i = 0; i < 40; i++) landing.step(0.3);
check(cash() === 0 && landing.daily.cash.amt === 0, "the allowance waits while the ride from the airport plays");
away = false;
for (let i = 0; i < 40; i++) landing.step(0.3);
check(cash() === 1, "and comes with its message once the player stands in the village");
storage.removeItem(KEY);
storage.removeItem("levisim.dailycash.v1");

let saved = 0;
let owedAtSave = 0;
const paid = open(false, (s) => {
  saved = s.stats.money;
  owedAtSave = JSON.parse(storage.getItem(KEY)).owed.length;
});
paid.daily.data.owed.push({ why: "test", money: 265 });
paid.daily.flush(true);
const before = paid.state.stats.money;
for (let i = 0; i < 40 && !paid.daily.log.includes("paid:265e"); i++) paid.step(0.3);
const allowance = paid.daily.cash.amt;
check(allowance > 0 && saved === before + allowance + 265, `an owed reward and the allowance are in the saved game: ${before} -> ${saved}`);
check(owedAtSave === 1, "it is still owed on disk until the game is saved, so a crash never loses it");
check(JSON.parse(storage.getItem(KEY)).owed.length === 0, "and is no longer owed the moment the game is saved");

const CASH = "levisim.dailycash.v1";
const cashTop = () => JSON.parse(storage.getItem(CASH) ?? '{"top":-1}').top;
const owedOnDisk = () => JSON.parse(storage.getItem(KEY)).owed.reduce((n, o) => n + o.money, 0);

storage.removeItem(KEY);
storage.removeItem(CASH);
let room = false;
let atSave = null;
const tight = open(
  true,
  (s) => (atSave ??= { money: s.stats.money, day: s.dailyCash?.top, top: cashTop() }),
  () => room,
);
const start = tight.state.stats.money;
for (let i = 0; i < 20 && !atSave; i++) tight.step(0.3);
check(atSave?.money > start && atSave.day > 0, "the game is saved with the allowance and its day together, so no moment has one without the other");
check(atSave?.top === -1 && cashTop() === -1, "a refused save leaves the allowance unpaid on disk");
const withCash = tight.state.stats.money;
tight.daily.data.owed.push({ why: "test", money: 265 });
for (let i = 0; i < 40 && !tight.daily.log.includes("paid:265e"); i++) tight.step(0.3);
check(tight.state.stats.money === withCash + 265, "with storage refusing, a reward is still paid in the session");
for (let i = 0; i < 40; i++) tight.step(0.3);
check(tight.state.stats.money === withCash + 265, "and only once");
check(owedOnDisk() === 265, "a refused save keeps the debt on disk");
room = true;
tight.daily.flush(true);
check(owedOnDisk() === 0 && cashTop() > 0, "both are settled once the game is saved");

storage.removeItem(KEY);
storage.removeItem(CASH);
room = false;
const quit = open(
  true,
  () => {},
  () => room,
);
quit.daily.update(0.3, quit.state, true);
quit.daily.data.owed.push({ why: "test", money: 265 });
for (let i = 0; i < 40 && !quit.daily.log.includes("paid:265e"); i++) quit.step(0.3);
check(quit.daily.cash.top > 0, "the allowance was paid in the trip that could not be saved");
quit.daily.update(0.3, quit.state, false);
room = true;
quit.daily.flush(true);
check(
  owedOnDisk() === 265 && quit.daily.cash.top === -1,
  "leaving a trip that was never saved owes its rewards and allowance again, also when the next save fits",
);

room = false;
quit.daily.update(0.3, quit.state, true);
for (let i = 0; i < 40 && quit.daily.data.owed.length; i++) quit.step(0.3);
check(owedOnDisk() === 265, "played on, the reward stays owed while saving is refused");
room = true;
quit.daily.update(0.01, quit.state, true);
check(owedOnDisk() === 0, "and is settled in the first frame after a save is written");
quit.daily.data.owed.push({ why: "test", money: 50 });
room = false;
for (let i = 0; i < 40 && quit.daily.data.owed.length; i++) quit.step(0.3);
room = true;
quit.daily.update(0.01, quit.state, false);
check(owedOnDisk() === 0, "a last save written on the way to the title settles it on disk at once");
room = false;

const { setItem } = storage;
const warn = console.warn;
let warned = 0;
console.warn = () => warned++;
storage.setItem = () => {
  throw new Error("full");
};
tight.daily.flush(true);
tight.daily.flush(true);
storage.setItem = setItem;
console.warn = warn;
check(warned === 1, `a failed write warns once in the console (${warned})`);

{
  storage.removeItem(KEY);
  const HOUR = 3_600_000;
  const real = [Date.now, performance.now];
  let server = Date.UTC(2026, 11, 23, 14);
  let setForward = 0;
  let awake = 0;
  const pass = (ms) => {
    server += ms;
    awake += ms;
  };
  Date.now = () => server + setForward;
  performance.now = () => awake;
  const remotes = new RemotePlayers(new Scene(), { heightAt: () => 0 });
  remotes.clock(server, true);
  const player = open(true, undefined, undefined, remotes);
  const dayNow = () => {
    player.step(0.3);
    return player.daily.data.cur.day;
  };
  const today = dayNow();
  setForward = 10 * HOUR;
  pass(5000);
  check(dayNow() === today, "a device clock set forward past midnight does not close today's challenges when the connection drops");
  remotes.clock(server, true);
  remotes.clear();
  check(dayNow() === today, "nor in a longer drop once the server has been reached again");
  pass(10 * HOUR);
  check(dayNow() === today + 1, "a real midnight without a connection opens the next day");

  storage.removeItem(KEY);
  const alone = new RemotePlayers(new Scene(), { heightAt: () => 0 });
  const solo = open(true, undefined, undefined, alone);
  const soloDay = () => {
    solo.step(0.3);
    return solo.daily.data.cur.day;
  };
  server = Date.UTC(2026, 11, 23, 14);
  setForward = 0;
  alone.clock(server, true);
  const before = soloDay();
  setForward = 10 * HOUR;
  pass(4000);
  alone.caughtUp();
  pass(4000);
  alone.clock(server);
  alone.clear();
  pass(5 * 60_000);
  check(soloDay() === before, "a clock set forward while alone online keeps today's challenges through minutes offline");
  alone.clock(server, true);
  alone.clear();
  server += 10 * HOUR;
  check(soloDay() === before + 1, "a device that slept past midnight gets the new day");

  storage.removeItem(KEY);
  const sleeper = new RemotePlayers(new Scene(), { heightAt: () => 0 });
  const late = () => Math.abs(sleeper.serverDate() - server);
  server = Date.UTC(2026, 11, 23, 21, 50);
  setForward = 0;
  sleeper.clock(server, true);
  pass(4000);
  sleeper.caughtUp();
  const waiting = server;
  server += 20 * 60_000;
  sleeper.clock(waiting);
  check(late() < 15_000, `a message that waited while the device slept does not turn the date back (${late()} ms)`);
  sleeper.clock(server, true);
  sleeper.caughtUp();
  const waitingToo = server;
  pass(20 * 60_000);
  sleeper.clock(waitingToo);
  check(late() < 15_000, `also where the page's own timer runs on through the sleep (${late()} ms)`);
  sleeper.caughtUp();
  check(late() < 15_000, "nor does an answer right after the sleep");
  sleeper.clock(server);
  check(late() === 0, "the first message after it gives the exact date");
  [Date.now, performance.now] = real;
}

for (const indoors of [false, true]) {
  const where = indoors ? "indoors" : "on the square";
  storage.removeItem(KEY);
  storage.removeItem(CASH);
  const midnight = Date.UTC(2026, 11, 31, 22 + (indoors ? 365 * 24 : 0));
  let now = midnight - 60_000;
  let greets = false;
  const clock = { map: new Map(), clockKnown: () => true, serverNow: () => now, serverDate: () => now };
  const player = open(false, undefined, undefined, clock, { isOnline: true, status: "online" });
  const greeting = new MidnightGreeting([player.state.player.x, player.state.player.z], { heightAt: () => 0 });
  const said = (word) => player.state.events.filter((t) => t.text.includes(word)).length;
  const until = (sec) => {
    for (; now < midnight + sec * 1000; now += 300) {
      seasonFrame(now, 0.3);
      player.step(0.3);
      const real = toRealNewYear();
      if (greets) greeting.update(player.state, 1, real, real, indoors);
    }
  };
  until(-30);
  check(told(player.toasts) === 1 && said("allowance") === 1, `${where}, a minute before the New Year the old day's news comes as on any day`);
  until(20);
  check(player.daily.data.cur.day === Math.floor(midnight / 86_400_000) + 1, "the new day's challenges begin at the real midnight");
  check(told(player.toasts) === 1 && said("allowance") === 1, "but its news waits for a New Year greeting that has not been told yet");
  greets = true;
  until(25);
  check(said("UUTTA VUOTTA") === 1 && told(player.toasts) === 1 && said("allowance") === 1, "and while the greeting is read");
  until(28);
  check(told(player.toasts) === 2 && said("allowance") === 2, "then both the challenges and the allowance are told, once");
  until(280);
  check(told(player.toasts) === 2 && said("allowance") === 2 && said("UUTTA VUOTTA") === 1, "and not again");
}

{
  storage.removeItem(KEY);
  const DAY = 86_400_000;
  let server = false;
  const remotes = { map: new Map(), clockKnown: () => server, serverNow: () => NOW, serverDate: () => NOW + DAY };
  const client = { isOnline: false, status: "connecting" };
  const ahead = open(false, undefined, undefined, remotes, client);
  ahead.step(0.3);
  check(!ahead.daily.data.cur && told(ahead.toasts) === 0, "with the device clock a day ahead, nothing starts before the server has answered");
  server = true;
  client.status = "online";
  ahead.step(0.3);
  check(ahead.daily.data.cur.day === Math.floor(NOW / DAY) && told(ahead.toasts) === 1, "then today's challenges start and are announced");
  check(ahead.daily.status().list.length > 0, "and are listed");
  client.status = "connecting";
  server = false;
  check(ahead.daily.status().list.length === 0, "goals of another day are never listed as today's");
  ahead.step(0.3);
  check(ahead.daily.data.cur.day === Math.floor(NOW / DAY), "a later reconnect does not start tomorrow's either");

  storage.removeItem(KEY);
  const alone = open(false, undefined, undefined, remotes, { isOnline: false, status: "connecting" });
  alone.step(0.3);
  alone.daily.o.net.client.status = "offline";
  alone.step(0.3);
  check(told(alone.toasts) === 1, "with no server to be reached they are announced by the device's own clock");
}

{
  const start = () => {
    storage.removeItem(KEY);
    storage.removeItem(CASH);
    const tabs = [open(true), open(true)];
    for (const t of tabs) t.step(0.3);
    return tabs;
  };
  const stored = () => JSON.parse(storage.getItem(KEY));
  const finish = (tab, i) => {
    const p = tab.daily.data.cur.picks[i];
    tab.daily.data.ach.m[TPL_BY_ID.get(p.id).m[0]] = p.n;
  };
  const paidFor = (tab) => tab.daily.log.filter((l) => l.startsWith("paid:")).length;

  for (const last of [0, 1]) {
    const tabs = start();
    finish(tabs[0], 0);
    tabs[0].step(0.3);
    finish(tabs[1], 1);
    tabs[1].step(0.3);
    tabs[1 - last].daily.flush(true);
    tabs[last].daily.flush(true);
    check(
      stored().cur.done.join() === "true,true,false",
      `challenges done in two tabs are both kept when the ${last ? "second" : "first"} closes last (${stored().cur.done})`,
    );
    check(paidFor(tabs[0]) === 1 && paidFor(tabs[1]) === 1 && !stored().owed.length, "and each is paid once, where it was done");
    finish(tabs[0], 2);
    tabs[0].step(0.3);
    check(stored().cur.all && stored().hist.length === 1, "the third one, in either tab, clears the day");
    tabs[1].step(4);
    check(tabs[1].daily.status().all && !tabs[1].daily.log.includes("all"), "and the other tab sees it without paying it again");
  }

  {
    const [a, b] = start();
    finish(a, 0);
    a.step(0.3);
    finish(b, 0);
    b.step(0.3);
    check(paidFor(a) === 1 && paidFor(b) === 0, "a challenge that another tab has just finished is not paid a second time");
  }

  {
    const [a, b] = start();
    a.daily.data.ach.m.x = 5;
    b.daily.data.ach.m.x = 3;
    a.daily.data.ach.s.y = ["one"];
    b.daily.data.ach.s.y = ["two"];
    a.daily.flush(true);
    b.daily.flush(true);
    check(stored().ach.m.x === 5 && stored().ach.s.y.length === 2, "progress never goes back, and different things found in two tabs all count");
  }

  {
    const [a, b] = start();
    const { ach } = b.daily.data;
    ach.m.x = 3;
    const { cur } = a.daily.data;
    a.daily.offset = b.daily.offset = 86_400_000;
    a.daily.data.cur = { ...cur, day: cur.day + 1, done: cur.done.map(() => false) };
    a.daily.data.ach.m.x = 1;
    a.daily.flush(true);
    b.daily.flush(true);
    check(stored().cur.day === cur.day + 1 && b.daily.data.ach === ach && ach.m.x === 1, "the tab still in yesterday takes over the new day, counts and all");
    a.daily.data.cur = { ...cur, done: cur.done.map(() => true) };
    a.daily.data.top = cur.day;
    a.daily.data.ach.m.x = 9;
    a.daily.flush(true);
    check(!stored().cur.done.some(Boolean) && stored().ach.m.x === 1, "and yesterday's marks and counts stay out of it");
  }

  {
    storage.removeItem(KEY);
    let fits = false;
    const a = open(
      true,
      () => {},
      () => fits,
    );
    a.step(0.3);
    const b = open(true);
    b.step(0.3);
    a.daily.data.owed.push({ why: "test", money: 70 });
    a.daily.flush(true);
    const before = b.state.stats.money;
    for (let i = 0; i < 40; i++) b.step(0.3);
    const cash = b.daily.cash.amt;
    check(owedOnDisk() === 70 && b.state.stats.money <= before + cash, "what another tab still owes its character stays on disk and is not paid here");
    for (let i = 0; i < 40; i++) a.step(0.3);
    fits = true;
    a.step(0.3);
    b.daily.flush(true);
    check(owedOnDisk() === 0, "and is gone for both once that character is saved");
  }

  {
    const [a, b] = start();
    for (const t of [a, b]) {
      t.daily.data.owed.push({ why: "7-day streak", money: 200 });
      t.daily.flush(true);
    }
    a.daily.flush(true);
    check(owedOnDisk() === 400, "the same reward owed to two characters is kept twice");
    a.daily.pay(a.state);
    b.daily.flush(true);
    check(owedOnDisk() === 200 && b.daily.data.owed.length === 1, "and paying one leaves the other's");
  }

  {
    storage.setItem(KEY, JSON.stringify({ v: 1, owed: [{ why: "test", money: 70 }] }));
    const tabs = [open(true), open(true)];
    for (let i = 0; i < 40; i++) for (const t of tabs) t.step(0.3);
    check(paidFor(tabs[0]) + paidFor(tabs[1]) === 1, "a reward left from last time is paid in one tab only");
  }

  {
    const [a, b] = start();
    for (let i = 0; i < 40; i++) b.step(0.3);
    const top = cashTop();
    finish(a, 0);
    a.daily.update(0.3, a.state, true);
    check(paidFor(a) === 1 && cashTop() === top && top > 0, "a reward paid in one tab does not take back that the other has had the day's allowance");
    const before = a.state.stats.money;
    for (let i = 0; i < 40; i++) a.step(0.3);
    check(a.state.stats.money === before, "so the allowance is not paid a second time");
  }

  {
    const [a, b] = start();
    for (const t of [a, b]) {
      const c = t.daily.data.cur;
      c.bonus ??= { ...c.picks[2] };
      t.daily.data.ach.m[TPL_BY_ID.get(c.bonus.id).m[0]] = c.bonus.n;
    }
    const bonuses = (t) => t.daily.log.filter((l) => l === "bonus:" + t.daily.data.cur.bonus.id).length;
    a.step(0.3);
    b.step(0.3);
    check(bonuses(a) === 1 && bonuses(b) === 0 && b.daily.data.cur.bonusDone, "the bonus is paid in one tab only");
  }

  {
    const [a] = start();
    a.daily.flush(true);
    const { setItem } = storage;
    const quiet = console.warn;
    console.warn = () => {};
    storage.setItem = () => {
      throw new Error("full");
    };
    const before = a.state.stats.money;
    finish(a, 0);
    a.step(0.3);
    storage.setItem = setItem;
    console.warn = quiet;
    check(paidFor(a) === 1 && a.state.stats.money > before, "a challenge done while the storage is full is still paid");
  }

  {
    const [a] = start();
    a.daily.flush(true);
    const other = stored();
    other.cur.picks.reverse();
    other.cur.picks[0] = { ...other.cur.picks[0], id: "another_version" };
    other.cur.done = [true, false, true];
    other.ach.s.odd = null;
    storage.setItem(KEY, JSON.stringify(other));
    a.daily.flush(true);
    check(a.daily.data.cur.done.join() === "true,false,false", "a tab of another version counts only for the challenges both have");
  }

  {
    const [a] = start();
    a.daily.flush(true);
    const { day } = a.daily.data.cur;
    const ahead = stored();
    ahead.cur.day = ahead.top = day + 1;
    storage.setItem(KEY, JSON.stringify(ahead));
    a.daily.flush(true);
    check(a.daily.data.cur.day === day && a.daily.data.top === day, "a tab whose clock runs a day ahead does not end today in the others");
  }

  const DAY = 86_400_000;
  const done = () => stored().cur.done.join();
  {
    const [a, b] = start();
    const { day } = a.daily.data.cur;
    b.daily.offset = DAY;
    b.step(0.3);
    finish(b, 0);
    b.step(0.3);
    check(paidFor(b) === 1 && stored().cur.day === day + 1, "a tab whose clock is a day ahead finishes a challenge of its day");
    finish(a, 1);
    a.step(0.3);
    a.daily.flush(true);
    check(stored().cur.day === day && done() === "false,true,false", "the tab behind it saves its own day");
    const owed = owedOnDisk();
    a.daily.offset = DAY;
    a.step(0.3);
    a.step(0.3);
    check(
      a.daily.data.cur.day === day + 1 && a.daily.data.cur.done.join() === "true,false,false",
      "and finds the other's challenge done when its own day turns",
    );
    finish(a, 0);
    for (let i = 0; i < 3; i++) a.step(0.3);
    check(paidFor(a) === 1 && owedOnDisk() === owed && !a.daily.log.includes(`day:${day + 1}`), "it is not paid again");
    a.daily.flush(true);
    check(!stored().later.length && done() === "true,false,false", "the waiting day is then the current one");
  }

  {
    const [a, b] = start();
    const { day } = a.daily.data.cur;
    b.daily.offset = DAY;
    b.step(0.3);
    finish(b, 0);
    b.step(0.3);
    a.daily.flush(true);
    const reloaded = open(true);
    reloaded.daily.offset = DAY;
    reloaded.step(0.3);
    check(reloaded.daily.data.cur.day === day + 1 && reloaded.daily.data.cur.done[0], "a page opened later reads the newer day from the storage");
    a.daily.flush(true);
    finish(b, 1);
    b.step(0.3);
    a.daily.flush(true);
    check(stored().cur.day === day && stored().later.length === 1 && stored().later[0].cur.done.join() === "true,true,false", "both keep being written on");
    const { later: _, ...without } = stored();
    storage.setItem(KEY, JSON.stringify(without));
    a.daily.flush(true);
    check(stored().later[0].cur.done[0], "a tab of the version before, which drops the newer day, does not lose it for good");
    const far = open(true);
    far.daily.offset = 30 * DAY;
    far.step(0.3);
    far.daily.flush(true);
    a.daily.flush(true);
    b.daily.flush(true);
    a.daily.flush(true);
    check(
      stored()
        .later.map((l) => l.cur.day - day)
        .sort((x, y) => x - y)
        .join() === "1,30",
      "nor does a third tab with yet another date",
    );
  }

  {
    const [a, b] = start();
    const c = open(true);
    c.step(0.3);
    b.daily.offset = DAY;
    b.step(0.3);
    finish(b, 0);
    b.step(0.3);
    a.daily.flush(true);
    c.daily.flush(true);
    c.daily.offset = DAY;
    c.step(0.3);
    finish(c, 0);
    c.step(0.3);
    check(
      paidFor(b) === 1 && paidFor(c) === 0 && c.daily.data.cur.done[0],
      "a tab that heard of the newer day only from the one behind does not pay it again either",
    );
  }

  {
    const [a, b] = start();
    for (const t of [a, b]) t.daily.offset = DAY;
    for (const t of [a, b]) t.step(0.3);
    for (const t of [a, b]) t.daily.offset = 0;
    for (const t of [a, b]) t.step(0.3);
    for (const t of [a, b]) {
      finish(t, 0);
      t.step(0.3);
    }
    check(paidFor(a) + paidFor(b) === 1, "with both clocks set back from a day already begun, a challenge is still paid once");
  }

  {
    const [a, b] = start();
    const { day } = a.daily.data.cur;
    b.daily.offset = DAY;
    b.step(0.3);
    finish(b, 0);
    b.step(0.3);
    a.daily.flush(true);
    const other = stored();
    other.cur = { ...other.later[0].cur, done: [false, true, false] };
    delete other.later;
    storage.setItem(KEY, JSON.stringify(other));
    a.daily.flush(true);
    check(stored().later.length === 1 && stored().later[0].cur.done.join() === "true,true,false", "two records of the same waiting day become one");

    const block = stored();
    const waiting = block.later[0];
    const on = (n, change = {}) => ({ ...waiting, cur: { ...waiting.cur, day: day + n, ...change } });
    block.later = [on(9), on(1, { picks: [null, null, null] }), on(1, { day: "x" }), null, ...[8, 7, 6, 5, 4, 3, 2, 1].map((n) => on(n))];
    storage.setItem(KEY, JSON.stringify(block));
    const fresh = open(true);
    fresh.step(0.3);
    fresh.daily.flush(true);
    check(
      stored()
        .later.map((l) => l.cur.day - day)
        .join() === "1,2,3,4,9",
      "the four nearest waiting days and the last one are kept, and broken ones are dropped",
    );
  }

  const days = (list) => list.map((p) => p.cur.day);
  const goTo = (tab, n) => {
    tab.daily.offset = n * DAY;
    tab.step(0.3);
    return tab.daily.data.cur;
  };
  {
    const [a] = start();
    const { day } = a.daily.data.cur;
    a.daily.data.ach.s.y = ["one"];
    goTo(a, 1);
    check(!a.daily.data.ach.s.y, "places found one day do not count the next");
    finish(a, 0);
    a.step(0.3);
    a.daily.data.ach.m.x = 7;
    goTo(a, 3);
    const back = goTo(a, 1);
    check(back.day === day + 1 && back.done[0] && a.daily.data.ach.m.x === 7, "with several days kept, a clock set back opens the right one, counts and all");
    check(goTo(a, 0).day === day && a.daily.data.ach.s.y?.join() === "one", "and the one before it");
    const skipped = goTo(a, 2);
    check(skipped.day === day + 2 && !skipped.done.some(Boolean) && goTo(a, 3).day === day + 3, "a day that was skipped opens new when it comes");
  }

  {
    const [a] = start();
    const { day } = a.daily.data.cur;
    goTo(a, 5);
    goTo(a, 0);
    check(goTo(a, 1).day === day + 1, "after a clock that ran far ahead is set right, the next day still comes");
    check(goTo(a, 7).day === day + 7 && goTo(a, 6).day === day + 6, "a clock set back to a day it had skipped opens that day");
  }

  {
    const [a] = start();
    const { day } = a.daily.data.cur;
    goTo(a, 1);
    storage.removeItem(KEY);
    check(goTo(a, 0).day === day, "a page goes back to its day also when nothing is stored");
  }

  {
    const [a, b] = start();
    goTo(b, 1);
    b.daily.data.ach.m.x = 2;
    for (const t of [b, a]) t.daily.flush(true);
    b.daily.data.ach.m.x = 5;
    for (const t of [b, a]) t.daily.flush(true);
    check(stored().later[0].ach.m.x === 5, "a tab behind keeps the newest counts of the day ahead");
    for (let n = 2; n < 8; n++) goTo(b, n);
    finish(b, 0);
    b.step(0.3);
    a.daily.flush(true);
    check(stored().later.length === 5 && stored().later[4].cur.done[0], "the day the other tab is in is kept, however many it began before");
    check(goTo(a, 7).done[0], "so it is found done when it comes");
  }

  {
    start()[0].daily.flush(true);
    const { day } = stored().cur;
    const client = { isOnline: false, status: "connecting" };
    const late = open(true, undefined, undefined, { ...NO_SERVER, serverDate: () => NOW - DAY }, client);
    const block = stored();
    block.earlier = [{ ...block, earlier: [], cur: { ...block.cur, day: day - 1 } }];
    storage.setItem(KEY, JSON.stringify(block));
    late.daily.flush(true);
    check(late.daily.data.cur.day === day && stored().cur.day === day, "a device clock that is behind opens no earlier day before the server has answered");

    client.status = "idle";
    const remotes = { ...NO_SERVER, serverDate: () => NOW - DAY, serverNow: () => NOW };
    const slow = open(true, undefined, undefined, remotes, client);
    client.status = "connecting";
    finish(slow, 0);
    slow.step(0.3);
    check(!slow.daily.log.length, "nor does a page opened by such a clock count or pay for the earlier day while it connects");
    client.status = "online";
    remotes.clockKnown = () => true;
    slow.step(0.3);
    check(slow.daily.data.cur.day === day && !slow.daily.data.cur.done[0], "and it is in today once the server has answered");
  }

  {
    const [a] = start();
    for (let n = 1; n < 6; n++) goTo(a, n);
    a.daily.flush(true);
    const { setItem } = storage;
    const quiet = console.warn;
    let warned = 0;
    console.warn = () => warned++;
    storage.setItem = (k, v) => {
      if (k === KEY && v.length > 900) throw new Error("full");
      setItem.call(storage, k, v);
    };
    finish(a, 0);
    a.step(0.3);
    a.daily.flush(true);
    storage.setItem = setItem;
    console.warn = quiet;
    check(
      done() === "true,false,false" && !stored().earlier.length && !warned,
      "in a storage that is nearly full the day itself is saved, without the ones before",
    );
    a.daily.flush(true);
    check(stored().earlier.length === 5, "and those come back once there is room");
  }

  {
    const [a, b] = start();
    const { day } = a.daily.data.cur;
    finish(a, 0);
    a.step(0.3);
    const { m } = a.daily.data.ach;
    m.x = 4;
    a.daily.flush(true);
    b.daily.offset = DAY;
    b.step(0.3);
    b.daily.flush(true);
    check(stored().cur.day === day + 1 && days(stored().earlier).join() === `${day}`, "a tab whose clock is a day ahead keeps the day before beside its own");
    const reloaded = open(false);
    const { ach } = reloaded.daily.data;
    check(reloaded.daily.status().day === day && reloaded.daily.data.cur.done[0], "a page opened then shows today's challenges on the title screen already");
    reloaded.step(0.3);
    check(
      reloaded.daily.data.cur.day === day && reloaded.daily.data.cur.done.join() === "true,false,false" && reloaded.daily.status().list[0].done,
      "and is still in today when played, with its challenge done",
    );
    check(reloaded.daily.data.ach === ach && ach.m.x === 4, "and with today's counts, which go on being counted");
    for (let i = 0; i < 40; i++) reloaded.step(0.3);
    check(paidFor(reloaded) === 0 && told(reloaded.toasts) === 0, "nothing of it is paid or announced again");
    b.step(0.3);
    b.daily.flush(true);
    check(
      b.daily.data.cur.day === day + 1 && !b.daily.data.cur.done.some(Boolean) && !b.daily.data.ach.m.x,
      "the tab ahead stays in its own day, without today's marks",
    );
  }

  {
    const [a, b] = start();
    const { day } = a.daily.data.cur;
    b.daily.offset = DAY;
    b.step(0.3);
    finish(b, 0);
    b.step(0.3);
    b.daily.offset = 2 * DAY;
    b.step(0.3);
    b.daily.flush(true);
    check(stored().cur.day === day + 2 && days(stored().earlier).join() === `${day},${day + 1}`, "the tab ahead moves on another day and keeps both before it");
    a.daily.offset = DAY;
    a.step(0.3);
    check(a.daily.data.cur.day === day + 1 && a.daily.data.cur.done[0], "a tab that slept meanwhile wakes in the day between and finds the challenge done");
    finish(a, 0);
    for (let i = 0; i < 40; i++) a.step(0.3);
    check(paidFor(b) === 1 && paidFor(a) === 0, "and is not paid for it again");
  }

  {
    const [a] = start();
    const { day } = a.daily.data.cur;
    for (const i of [0, 1, 2]) finish(a, i);
    a.step(0.3);
    const once = a.daily.log.filter((l) => l.startsWith("done:") || l === "all").length;
    const { money } = a.state.stats;
    a.daily.offset = DAY;
    a.step(0.3);
    a.daily.offset = 0;
    a.step(0.3);
    check(a.daily.data.cur.day === day && a.daily.data.cur.all, "with the clock set back the day is there as it was left");
    for (const i of [0, 1, 2]) finish(a, i);
    a.step(0.3);
    check(a.daily.log.filter((l) => l.startsWith("done:") || l === "all").length === once && a.state.stats.money === money, "and pays nothing a second time");
    a.daily.offset = DAY;
    a.step(0.3);
    check(
      a.daily.data.cur.day === day + 1 && a.daily.log.filter((l) => l.startsWith("day:")).length === 2,
      "forward again, the next day is not opened twice either",
    );
    for (let n = 2; n < 9; n++) {
      a.daily.offset = n * DAY;
      a.step(0.3);
    }
    a.daily.flush(true);
    check(days(stored().earlier).join() === [3, 4, 5, 6, 7].map((n) => day + n).join(), "only the last five days are kept");
    a.daily.offset = 0;
    a.step(0.3);
    check(a.daily.data.cur.day === day + 8, "a clock set back past them opens no old day anew");
  }

  {
    const [a] = start();
    finish(a, 1);
    a.step(0.3);
    a.daily.flush(true);
    const { earlier: _, later: __, ...old } = stored();
    storage.setItem(KEY, JSON.stringify(old));
    const page = open(true);
    page.step(0.3);
    page.daily.flush(true);
    check(done() === "false,true,false" && !stored().earlier.length, "a block saved before days were kept opens as it was");
    storage.setItem(KEY, JSON.stringify({ ...old, earlier: [null, 3, { cur: { day: "x" } }, { cur: { ...old.cur, day: old.cur.day - 1, picks: [null] } }] }));
    const bent = open(true);
    bent.step(0.3);
    bent.daily.flush(true);
    check(done() === "false,true,false" && !stored().earlier.length, "and broken earlier days are dropped");
  }

  {
    storage.setItem(KEY, JSON.stringify({ v: 1, owed: [{ why: "test", money: 70 }] }));
    const a = open(
      true,
      () => {},
      () => false,
    );
    for (let i = 0; i < 40; i++) a.step(0.3);
    const b = open(true);
    for (let i = 0; i < 40; i++) b.step(0.3);
    a.daily.flush(true);
    check(paidFor(b) === 1 && owedOnDisk() === 0, "a debt another tab has settled is not written back");
  }

  {
    storage.removeItem(CASH);
    const tabs = [open(true), open(true)];
    for (let i = 0; i < 40; i++) for (const t of tabs) t.step(0.3);
    const lines = tabs.map((t) => t.state.events.filter((e) => e.text.includes("allowance")).length);
    check(lines[0] + lines[1] === 1, `the day's allowance is paid once in the browser, not once a tab (${lines})`);
  }

  {
    const [a] = start();
    finish(a, 0);
    a.step(0.3);
    storage.removeItem(KEY);
    a.daily.flush(true);
    check(stored().cur.done[0], "with the storage emptied, the page writes back what it remembers");
  }

  {
    M.pageMemory.writers.clear();
    const [a] = start();
    a.daily.flush(true);
    const counted = () => JSON.stringify(stored().ach.m);
    const before = counted();
    finish(a, 0);
    M.pageMemory.write();
    check(counted() !== before && counted() === JSON.stringify(a.daily.data.ach.m), "when a trip ends the challenges are written with the other stores");
  }
}

{
  storage.removeItem(KEY);
  const day = Math.floor(NOW / 86_400_000);
  storage.setItem("levisim.streak.v1", JSON.stringify({ a: { n: 2, best: 2, last: day - 1, forgiven: 0 } }));
  const t = open(true);
  for (let i = 0; i < 40; i++) t.step(0.3);
  t.daily.o.ran = (_id, d) => d === day;
  const money = t.state.stats.money;
  t.daily.ranToday();
  check(t.state.stats.money === money + 100 && !t.daily.data.owed.length, "the Run of the day pays the third day's streak reward at once");
  check(
    t.toasts.some((x) => x.includes("3-day streak: €100")),
    "and says so",
  );
  t.daily.ranToday();
  t.step(0.3);
  check(t.state.stats.money === money + 100, "but only once");
}

process.exit(failures ? 1 : 0);
