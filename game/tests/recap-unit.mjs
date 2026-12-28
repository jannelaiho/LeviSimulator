import { build } from "./helpers/build.mjs";
import { loadFeature, mountFeature } from "./helpers/featureCtx.mjs";

const out = await build({
  stdin: { contents: `export * from "./src/recap/model.ts";`, resolveDir: new URL("..", import.meta.url).pathname, loader: "ts" },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const { cleanMark, recapOf, worthShowing, rows, closer, renderRecap } = await import(
  `data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`
);
let failures = 0;
const check = (c, name) => {
  console.log(`${c ? "PASS" : "FAIL"} ${name}`);
  if (!c) failures++;
};
const mk = (o = {}) => ({ day: 2, money: 100, skied: 1000, drinks: 2, crashes: 1, ...o });

check(cleanMark(null) === null && cleanMark({ day: 0, money: 1, skied: 1, drinks: 1, crashes: 1 }) === null, "a bad stored mark is dropped");
check(cleanMark({ day: 3, money: 5, skied: 1, drinks: 1, crashes: 0 })?.day === 3, "a good stored mark is kept");
check(cleanMark({ day: 3, money: "5", skied: 1, drinks: 1, crashes: 0 }) === null, "a mark with a string field is dropped");

const r = recapOf(mk(), mk({ day: 3, money: 145, skied: 5200, drinks: 5, crashes: 2 }));
check(
  r && r.day === 2 && r.skiedM === 4200 && r.drinks === 3 && r.crashes === 1 && r.money === 45,
  "the recap is the difference, labelled with the day that ended",
);
check(recapOf(mk(), mk({ skied: 10 })) === null, "counters that went backwards (another save) give no recap");
check(recapOf(mk(), mk({ money: 40 })).money === -60, "spending shows as a negative sum");

check(!worthShowing(recapOf(mk(), mk({ day: 3 }))), "a day with nothing done is not shown");
check(!worthShowing(recapOf(mk(), mk({ skied: 1100, money: 102 }))), "100 m and €2 is not worth a card");
check(worthShowing(recapOf(mk(), mk({ drinks: 3 }))), "one drink is");
check(worthShowing(recapOf(mk(), mk({ skied: 1300 }))), "300 m skied is");

const all = rows({ day: 1, skiedM: 4200, drinks: 1, crashes: 2, money: -12 });
check(all.map((x) => x.value + " " + x.label).join("|") === "4.2 km skied|1 drink|2 crashes|−€12 spent", "rows read naturally and skip nothing that happened");
check(rows({ day: 1, skiedM: 0, drinks: 0, crashes: 0, money: 0 }).length === 0, "no rows for an empty day");
check(closer({ day: 1, skiedM: 0, drinks: 4, crashes: 0, money: 0 }) !== "", "a heavy night gets a closing line");
check(renderRecap({ day: 1, skiedM: 0, drinks: 0, crashes: 0, money: 0 }, "Day 1").includes("Nothing to report"), "an empty day says so");
check(renderRecap({ day: 1, skiedM: 3000, drinks: 0, crashes: 0, money: 0 }, "Day 1").includes('data-a="close"'), "the card has a close button");

const slept = { day: 1, skiedM: 0, drinks: 0, crashes: 0, money: 0, home: "Kelo cabin" };
check(worthShowing(slept), "a night in your own cabin is worth a card even on a quiet day");
check(
  rows(slept).some((x) => x.value === "Kelo cabin" && x.label === "slept at"),
  "the card says which cabin the night was spent in",
);
check(closer(slept) !== "", "a night in the cabin gets a closing line");
check(!rows({ day: 1, skiedM: 0, drinks: 0, crashes: 0, money: 0 }).some((x) => x.label === "slept at"), "no cabin row without a cabin night");

const raced = { day: 1, skiedM: 0, drinks: 0, crashes: 0, money: 0, races: [{ day: 1, course: "p", name: "Rukka", place: 1, of: 2, time: 70 }] };
check(worthShowing(raced), "a day with only a race is worth a card");
check(
  rows(raced).some((x) => x.value === "1st of 2" && /race/.test(x.label)),
  "the card has a race row",
);
check(!rows({ ...raced, races: [] }).some((x) => /race/.test(x.label)), "no race row without races");

{
  const { M, storage } = await loadFeature(
    `export { default as feature } from "./src/recap/recap.feature.ts"; export { wx } from "./src/weather/state.ts"; export { seasonFrame } from "./src/season/index.ts"; export { closePopCard, popCard, popCardOpen } from "./src/ui/popCard.ts";`,
    { define: { "import.meta.env.DEV": "false" } },
  );
  const MIDNIGHT = 3 * 1440;
  const KEY = "levi.recap.mark.me";
  const kept = () => JSON.parse(storage.getItem(KEY));
  const open = () => M.popCardOpen();
  const newState = () => ({
    time: MIDNIGHT - 5,
    stats: { money: 100 },
    record: { distanceSkied: 0, drinks: 0, crashes: 0 },
    player: { mode: "walk" },
    interior: null,
  });
  let x = 0;
  const chat = { isOpen: false };
  const join = (state) => {
    const m = mountFeature(M.feature, state, {
      own: { debugOn: false, ui: { overlayOpen: () => false } },
      handles: { profiles: { playing: { id: "me" } }, net: { chat } },
    });
    const at = (time, wall, speed = 0) => {
      state.time = M.wx.now = time;
      M.seasonFrame(Date.parse(wall), 1);
      m.run(0.1, 0.1, { pos: { x: (x += speed * 0.1), z: 0 } });
      return !kept().due;
    };
    at.ride = (seconds, speed) => {
      let shown = false;
      for (let t = 0; t < seconds; t += 0.1) shown = at(state.time, ORDINARY, speed);
      return shown;
    };
    return at;
  };
  const ORDINARY = "2027-01-20T18:00:00Z";
  const NEW_YEAR = "2026-12-28T18:00:00Z";
  const spend = (wall) => {
    storage.clear();
    M.closePopCard();
    const state = newState();
    const at = join(state);
    at(MIDNIGHT - 5, wall);
    state.stats.money -= 24;
    return { state, at };
  };

  check(spend(ORDINARY).at(MIDNIGHT, ORDINARY), "outside the New Year season the card comes at midnight");

  const { at: withAnother } = spend(ORDINARY);
  M.popCard(document.createElement("div"), 60).show(true);
  check(!withAnother(MIDNIGHT, ORDINARY), "it does not replace another card that is open");
  M.closePopCard();
  check(withAnother(MIDNIGHT + 1, ORDINARY), "and comes when that one has gone");

  const skier = spend(ORDINARY);
  skier.state.player.mode = "ski";
  skier.at.ride(2, 14);
  check(!skier.at(MIDNIGHT, ORDINARY, 14) && !skier.at.ride(5, 14), "it does not open over a skier at speed");
  check(skier.at.ride(1, 0) && open(), "it comes when they slow down");
  check(!skier.at.ride(2, 14) && !open(), "is out of the way when they ski off, and kept");
  check(!skier.at.ride(2, 2) && skier.at.ride(2, 0) && open(), "and comes back once, when they stand");
  skier.at.ride(2, 14);
  check(!open() && skier.at.ride(2, 0) && !open(), "the second time it goes for good");
  skier.state.stats.money -= 10;
  skier.at(MIDNIGHT + 1440, ORDINARY, 2);
  check(open() && kept().day === 5, "the next day's card opens for one who walks");
  skier.at.ride(2, 14);
  check(!open() && skier.at.ride(2, 0) && open(), "and may come back once too");

  const rider = spend(ORDINARY);
  rider.state.player.mode = "lift";
  rider.at.ride(2, 5);
  check(rider.at(MIDNIGHT, ORDINARY, 5) && open(), "on a chairlift it opens during the ride");

  const typist = spend(ORDINARY);
  chat.isOpen = true;
  check(!typist.at(MIDNIGHT, ORDINARY) && !typist.at.ride(20, 0), "it does not open over the field a player types in");
  chat.isOpen = false;
  check(!typist.at.ride(4, 0), "nor between two lines of a talk");
  check(typist.at.ride(3, 0) && open(), "and comes when the field stays closed");
  chat.isOpen = true;
  check(!typist.at.ride(1, 0) && !open(), "it makes room for a player who starts to type");
  chat.isOpen = false;
  check(typist.at.ride(7, 0) && open(), "and comes back once");

  const racer = spend(ORDINARY);
  const noPlate = document.querySelector;
  document.querySelector = (q) => (q.startsWith(".clock-plate.on") ? {} : null);
  check(!racer.at(MIDNIGHT, ORDINARY), "it does not open under a race clock");
  document.querySelector = noPlate;
  check(racer.at(MIDNIGHT + 1, ORDINARY), "and comes when the race is over");

  let { state, at } = spend(NEW_YEAR);
  check(!at(MIDNIGHT, NEW_YEAR) && !at(MIDNIGHT + 74, NEW_YEAR), "in it the card waits until the last fireworks have gone up");
  check(kept().day === 4 && kept().due.day === 3 && kept().due.money === -24, "and stays that of the day that ended");
  check(at(MIDNIGHT + 80, NEW_YEAR), "it comes after them");

  ({ state, at } = spend(NEW_YEAR));
  at(MIDNIGHT + 10, NEW_YEAR);
  check(join(state)(MIDNIGHT + 300, NEW_YEAR), "a player who left before it came gets it on the next visit");

  ({ state, at } = spend(NEW_YEAR));
  at(MIDNIGHT + 10, NEW_YEAR);
  at(MIDNIGHT - 200, NEW_YEAR);
  check(at(MIDNIGHT - 199, NEW_YEAR), "also when the shared clock stands earlier there");

  ({ state, at } = spend(NEW_YEAR));
  at(MIDNIGHT + 10, NEW_YEAR);
  const other = join(state);
  check(!other(MIDNIGHT + 1440 - 35, NEW_YEAR), "but not over the next countdown");

  ({ state, at } = spend(NEW_YEAR));
  check(at(MIDNIGHT + 9 * 60, NEW_YEAR), "a player who slept through the show gets it in the morning");

  ({ state, at } = spend("2026-12-31T21:52:00Z"));
  check(
    !at(MIDNIGHT + 200, "2026-12-31T21:55:00Z") && !at(MIDNIGHT + 500, "2026-12-31T22:19:00Z"),
    "round the real New Year it waits whatever the game clock says",
  );
  check(at(MIDNIGHT + 520, "2026-12-31T22:21:00Z"), "and comes when the sign has gone");
}

process.exit(failures ? 1 : 0);
