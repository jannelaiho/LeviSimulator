import { build } from "./helpers/build.mjs";
import { loadFeature, mountFeature } from "./helpers/featureCtx.mjs";

const out = await build({
  stdin: {
    contents: `export * from "./src/today/model.ts"; export * from "./src/today/stepAside.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const { nextHappening, renderToday, StepAside } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
let failures = 0;
const check = (c, name) => {
  console.log(`${c ? "PASS" : "FAIL"} ${name}`);
  if (!c) failures++;
};
const H = (id, start, end, over = {}) => ({
  id,
  kind: "torch",
  icon: "x",
  title: id,
  place: "Somewhere",
  blurb: "",
  x: 1,
  z: 2,
  start,
  end,
  announce: start - 60,
  ...over,
});

const now = 1000;
check(nextHappening([], now) === null, "an empty plan points at nothing");
check(nextHappening([H("lost", 950, 1200, { kind: "wallet" })], now) === null, "a lost wallet is not pointed at");
check(nextHappening([H("log", 950, 1200, { kind: "tree" })], now) === null, "a fallen tree is not pointed at");
check(nextHappening([H("coach", 950, 1200, { kind: "bus" })], now) === null, "the tour bus is not pointed at: there is nothing to do there");
check(nextHappening([H("past", 800, 900)], now) === null, "a happening that is over is skipped");
let n = nextHappening([H("late", 1500, 1600), H("soon", 1030, 1100)], now);
check(n?.id === "soon" && n.when === "in 30 min" && !n.live, "the soonest happening wins and says how long");
n = nextHappening([H("soon", 1030, 1100), H("now", 950, 1200)], now);
check(n?.id === "now" && n.live && n.when.startsWith("on now until"), "one running now beats one about to start");
n = nextHappening([H("far", 1000 + 600, 1000 + 700, { announce: 0 })], now);
check(n?.when === "at 02:40", "a far one gives its clock time");
check(nextHappening([H("w", 900, 1500, { kind: "storm" }), H("a", 950, 1500, { kind: "aurora" })], now) === null, "a storm or the aurora is not pointed at");
check(nextHappening([H("secret", 1030, 1100, { surprise: true, announce: -1 })], now) === null, "a surprise stays secret until it runs");
check(nextHappening([H("secret", 950, 1100, { surprise: true, announce: -1 })], now)?.live === true, "a surprise that is running shows");
check(nextHappening([H("unannounced", 1500, 1600, { announce: 1400 })], now) === null, "one not announced yet is not shown");

{
  const DT = 1 / 60;
  const a = new StepAside();
  let x = 0;
  const go = (mps, secs) => {
    for (let t = 0; t < secs; t += DT) a.moved((x += mps * DT), 0, DT);
  };
  a.opened(true);
  go(0, 2);
  check(a.still && !a.gives(), "the card stays up for a player who stands");
  go(3, 3);
  check(!a.gives() && !a.still, "and for one who walks");
  go(18, 1);
  check(a.gives() && a.mayReturn(), "it goes when the player skis off");
  go(3, 2);
  check(!a.still, "it does not come back to one who still walks");
  go(0, 0.5);
  check(!a.still, "nor at the very moment they stop");
  go(0, 3);
  check(a.still, "it may come back to one who stands");
  go(18, 1);
  check(a.gives() && !a.mayReturn(), "the second time it goes for good");
  a.opened(false);
  check(!a.gives(), "a card the player asked for stays");
  go(0, 3);
  a.moved((x += 4000), 0, DT);
  check(!a.fast, "a jump to another place is no speed");
  const lift = new StepAside();
  let up = 0;
  const ride = (mps, secs, riding) => {
    for (let t = 0; t < secs; t += DT) lift.moved((up += mps * DT), 0, DT, riding);
  };
  lift.opened(true);
  ride(5, 3, true);
  check(!lift.fast && lift.still && !lift.gives(), "a chairlift ride is the time to read a card, at any speed");
  ride(25, 3, true);
  check(!lift.gives(), "also when the ride is hurried");
  ride(0, 0.1, false);
  check(!lift.gives(), "it stays for a player who stops at the top");
  ride(9, 0.5, false);
  check(lift.gives() && !lift.still, "it goes when the player skis off at the top");
  check(lift.mayReturn() && !lift.mayReturn(), "one card comes back once");
  lift.another();
  check(lift.mayReturn(), "the next card may too");
}

const acts = {
  fare: (p) => (p.x > 5 ? 12 : null),
  dist: () => "300 m",
  marked: (id, p) => id === "m" && p.x === 0,
};
const model = {
  goals: [
    { name: "Easy one", desc: "Do <it>", n: 3, v: 1, done: false },
    { name: "Done one", desc: "Did it", n: 1, v: 1, done: true },
  ],
  haveGoals: true,
  left: "5 h",
  streak: "streak 2, yesterday forgiven",
  happening: {
    id: "h",
    title: "Torch walk",
    place: "Summit",
    icon: "x",
    x: 9,
    z: 0,
    when: "in 5 min",
    live: false,
  },
  run: null,
  evening: null,
  work: null,
  passing: null,
  quest: { id: "m", name: "Jonna", x: 0, z: 0, ready: true },
};
const html = renderToday(model, acts);
check(html.includes("Easy one") && html.includes("1 / 3") && html.includes('class="done"'), "goals show progress and done");
check(html.includes("streak 2, yesterday forgiven"), "the card shows the streak");
check(html.includes("Do &lt;it&gt;"), "text is escaped");
check(html.includes("Taxi · €12") && html.split("Taxi · ").length === 2, "taxi shows only where a fare exists");
check(html.includes("Show on map · 300 m") && html.split("300 m").length === 2, "the map button says how far it is, once");
check(html.includes("Clear marker") && html.includes("waiting for your report"), "a marked spot offers to clear; a ready quest says so");
check(!renderToday({ ...model, haveGoals: false, happening: null, quest: null }, acts).includes("Next happening"), "no happening, no section");
const run = { id: "dayrun", title: "Down & out", course: "Piste 1", rule: "Fastest.", result: "", x: 9, z: 0 };
const before = renderToday({ ...model, run }, acts);
check(
  before.includes("Down &amp; out") && /data-a="taxi" data-id="dayrun"/.test(before) && !before.includes('data-a="run"'),
  "the run of the day can be found before it is done",
);
const after = renderToday({ ...model, run: { ...run, result: "1:02.3" } }, acts);
check(after.includes("1:02.3") && after.includes('data-a="run"') && !after.includes('data-id="dayrun"'), "a finished run shows its result instead");
const evening = { id: "crawl", name: "Bar crawl", icon: "x", title: "Ten <places>", line: "A drink in each.", v: 2, n: 10, x: 9, z: 0 };
const tonight = renderToday({ ...model, evening }, acts);
check(tonight.includes("Tonight") && tonight.includes("Ten &lt;places&gt;") && tonight.includes("2 / 10"), "the evening goal shows how far it is");
check(/data-a="taxi" data-id="crawl"/.test(tonight), "and can be found");
check(!tonight.includes("Did it") && html.includes("Did it"), "a done goal is only its name once the evening goal is there");
check(
  tonight.includes("Nearest quest") && !renderToday({ ...model, evening, quest: { ...model.quest, ready: false } }, acts).includes("Nearest quest"),
  "the evening goal takes the place of a new quest, not of one to report",
);
check(!html.includes("Tonight"), "no evening goal, no section");
const work = { id: "delivery", name: "Delivery runs", icon: "x", title: "Deliver for <Pitsa>", line: "€15 a run.", x: 9, z: 0 };
const paid = renderToday({ ...model, work }, acts);
check(paid.indexOf("td-work") < paid.indexOf("td-goals"), "the job stands before the goals, so a short phone shows its buttons whole");
check(paid.includes("Paid work") && paid.includes("Deliver for &lt;Pitsa&gt;") && paid.includes("€15 a run."), "paid work says what it is and what it pays");
check(/data-a="map" data-id="delivery"/.test(paid) && /data-a="taxi" data-id="delivery"/.test(paid), "and can be found");
check(
  !renderToday({ ...model, work, evening }, acts).includes("Paid work") && !html.includes("Paid work"),
  "the evening goal goes before it; no work, no section",
);
check(
  !renderToday({ ...model, work: { ...work, id: "m" }, quest: null }, acts).includes("Clear marker"),
  "a mark on another place of the same job does not count as this one",
);
const passing = { id: "newyeartin", name: "New <Year>", icon: "x", when: "Until 6 January", line: "Melt it.", x: 9, z: 0 };
const soon = renderToday({ ...model, passing, work }, acts);
check(soon.includes("<h3>Until 6 January</h3>") && soon.includes("New &lt;Year&gt;") && soon.includes("Melt it."), "what leaves in a few days says until when");
check(/data-a="map" data-id="newyeartin"/.test(soon) && /data-a="taxi" data-id="newyeartin"/.test(soon), "and can be found");
check(!soon.includes("Paid work") && soon.indexOf("td-passing") < soon.indexOf("td-goals"), "it stands where paid work does, which waits for its turn");
check(renderToday({ ...model, passing, evening }, acts).includes("td-passing"), "also when there is an evening goal");
check(!html.includes("td-passing"), "nothing of the kind, no section");
const beaten = {
  id: "ghost:p1",
  nick: "Ma<tti",
  title: "Etelä",
  value: "1:02.3",
  mine: "1:05.1",
  spot: { x: 9, z: 0 },
  how: "Their ghost races you.",
  more: 0,
};
const lost = renderToday({ ...model, beaten, quest: { ...model.quest, ready: false } }, acts);
check(lost.includes("Ma&lt;tti beat you") && lost.includes("1:02.3, yours 1:05.1"), "a beaten time names who did it, with both results");
check(/data-a="taxi" data-id="ghost:p1"/.test(lost) && !lost.includes("more on your phone"), "a piste can be found");
check(!lost.includes("Nearest quest"), "it takes the place of a new quest");
const board = renderToday({ ...model, beaten: { ...beaten, id: "ski.speed", spot: null, more: 2 } }, acts);
check(
  /data-a="board" data-id="ski.speed"/.test(board) && board.includes("2 more on your phone") && board.includes("Nearest quest"),
  "a board opens, and the rest are counted",
);
check(!html.includes("beat you"), "nothing beaten, no section");
{
  const { M } = await loadFeature(
    `export { default as feature } from "./src/today/today.feature.ts"; export { wx } from "./src/weather/state.ts"; export { seasonFrame } from "./src/season/index.ts"; export { closePopCard, popCard } from "./src/ui/popCard.ts";`,
    { define: { "import.meta.env.DEV": "false" } },
  );
  const state = { player: { x: 0, z: 0, mode: "ski" }, time: 600, interior: null };
  const chat = { isOpen: false };
  const open = () => {
    let told = 0;
    const m = mountFeature(M.feature, state, {
      own: { debugOn: false, ui: { overlayOpen: () => false } },
      handles: {
        net: { chat },
        guide: { isMarked: () => false, tonight: () => null, workToday: () => null, passing: () => null },
        quests: { sections: [], nearestGiver: () => null },
        events: { rules: { around: () => [], plan: () => [] } },
        beaten: { list: () => [{ key: "k" }], line: () => ({ nick: "", title: "", value: "", mine: "" }), told: () => told++, onPhone: () => false },
      },
    });
    const at = (speed) => ({ pos: { x: (state.player.x += speed * 0.1), z: 0 }, state: { ...state, airport: null } });
    return {
      today: m.handle,
      told: () => told,
      ride: (seconds, speed) => {
        for (let t = 0; t < seconds; t += 0.1) m.run(0.05, 0.1, at(speed));
      },
    };
  };
  const first = open();
  first.ride(12, 10);
  check(first.told() === 0 && first.today.due(), "a card that waits for a skier to stop is still on its way");
  const again = open();
  check(again.today.due(), "a player who leaves before it opened gets it on the next visit");
  first.ride(2, 0);
  check(first.told() === 1 && !first.today.due(), "standing still opens it, and it has told its news");
  check(!open().today.due(), "a card that was shown does not come again that day");

  localStorage.clear();
  M.closePopCard();
  const fallen = open();
  fallen.ride(12, 10);
  state.player.mode = "crashed";
  fallen.ride(3, 0);
  check(fallen.told() === 0, "it does not open over a skier who lies fallen");
  state.player.mode = "ski";
  fallen.ride(2, 0);
  check(fallen.told() === 1, "it opens when they are up again and stand");

  localStorage.clear();
  M.closePopCard();
  const lifted = open();
  state.player.mode = "lift";
  lifted.ride(12, 5);
  check(lifted.told() === 1 && lifted.today.isOpen(), "on a chairlift it opens during the ride");
  state.player.mode = "ski";
  lifted.ride(1, 10);
  check(!lifted.today.isOpen(), "and is out of the way when the player skis off");

  localStorage.clear();
  M.closePopCard();
  chat.isOpen = true;
  const typist = open();
  typist.ride(20, 0);
  check(typist.told() === 0 && typist.today.due(), "it does not open over the field a player types in");
  chat.isOpen = false;
  typist.ride(4, 0);
  check(typist.told() === 0, "nor between two lines of a talk");
  typist.ride(3, 0);
  check(typist.told() === 1 && typist.today.isOpen(), "it opens when the field stays closed");
  chat.isOpen = true;
  typist.ride(0.5, 0);
  check(!typist.today.isOpen(), "it makes room for a player who starts to type");
  chat.isOpen = false;
  typist.ride(7, 0);
  check(typist.today.isOpen(), "and comes back once");

  localStorage.clear();
  M.closePopCard();
  const arrivesAt = (time) => {
    M.seasonFrame(Date.parse("2026-12-28T18:00:00Z"), 1);
    M.wx.now = time;
  };
  arrivesAt(1440 - 5);
  const late = open();
  late.ride(12, 0);
  check(late.told() === 0 && late.today.due(), "a player who arrives for the New Year countdown sees it without the card");
  arrivesAt(1440 + 90);
  M.popCard(document.createElement("div"), 60).show(true);
  late.ride(2, 0);
  check(late.told() === 0, "it does not replace the day card that comes then");
  M.closePopCard();
  late.ride(2, 0);
  check(late.told() === 1, "and gets it after that one");

  localStorage.clear();
  M.closePopCard();
  const find = document.querySelector;
  document.querySelector = (q) => (q.startsWith(".clock-plate.on") ? {} : null);
  const racer = open();
  racer.ride(12, 0);
  check(racer.told() === 0 && !racer.today.isOpen(), "the card waits while a race shows its clock or result");
  document.querySelector = find;
  racer.ride(2, 0);
  check(racer.told() === 1 && racer.today.isOpen(), "and comes when the plate has gone");
}
process.exit(failures ? 1 : 0);
