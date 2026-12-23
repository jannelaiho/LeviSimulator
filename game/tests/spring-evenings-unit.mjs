import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();
const { bundleWorld } = await import("./helpers/world.mjs");
const { readVillage } = await import("./helpers/village.mjs");
const M = await bundleWorld(`
export { seasonAt } from "./src/season/calendar.ts";
export { onSeasonChange, seasonFrame } from "./src/season/index.ts";
export { sunkAt, twilightAt } from "./src/season/solar.ts";
export { lightNight } from "./src/season/evening.ts";
export { welcomeLine } from "./src/season/greeting.ts";
export { auroraForecast, dayPlan } from "./src/events/schedule.ts";
export { dayOf, msToMidnight, msToReset } from "./src/daily/clock.ts";
export { periodsAt } from "./src/scores/proto.ts";
export { nightNow, weather } from "./src/render/weather.ts";
export { tourWeatherBlock } from "./src/weather/runtime.ts";
export { place } from "./src/place/index.ts";
export { lineFor } from "./src/npc/talk.ts";
export { Rng } from "./src/npc/rng.ts";
export { wx } from "./src/weather/state.ts";
`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const H = 3600_000;
const LAT = M.place.latitude;
const noonOf = (mo, d) => Date.UTC(mo > 9 ? 2026 : 2027, mo - 1, d, 10);
const seasonOf = (mo, d) => M.seasonAt(noonOf(mo, d));
const { places } = await readVillage();
const plansOn = (mo, d) => {
  M.seasonFrame(noonOf(mo, d), 1);
  return Array.from({ length: 60 }, (_, i) =>
    M.dayPlan(i + 2, places).map((h) => ({ ...h, from: (h.start - (i + 1) * 1440) / 60, to: (h.end - (i + 1) * 1440) / 60 })),
  ).flat();
};
const kindOf = (plans, kind) => plans.filter((h) => h.kind === kind);

const january = plansOn(1, 20);
ok(
  kindOf(january, "torch").every((h) => h.from === 18 && h.to === 20) && kindOf(january, "fireworks").every((h) => h.from === 22 && h.to === 22.75),
  "in January the torches start at 18:00 and the fireworks at 22:00",
);
ok(
  kindOf(january, "aurora").every((h) => h.from >= 19.5 && h.from <= 21.75) && kindOf(january, "aurora").length > 25,
  "and the northern lights come in the evening",
);

const dusk = { torch: 3, fireworks: 4, drone: 4, aurora: 10 };
let early = "";
let dawn = "";
let missing = "";
for (const [mo, d] of [
  [2, 24],
  [3, 15],
  [3, 28],
  [4, 10],
  [4, 20],
]) {
  const plans = plansOn(mo, d);
  const { sun } = seasonOf(mo, d);
  for (const [kind, deg] of Object.entries(dusk)) {
    const all = kindOf(plans, kind);
    if (!all.length) missing = `${kind} on ${d}.${mo}.`;
    const dark = M.sunkAt(LAT, sun, deg);
    for (const h of all) if (h.from < dark - 1e-6) early = `${kind} at ${h.from} on ${d}.${mo}., dark at ${dark}`;
    if (kind === "aurora")
      for (const h of all) if (h.to > 24 + 2 * sun.noon - dark + 0.02 || h.to - h.from < 0.45) dawn = `${h.from} to ${h.to} on ${d}.${mo}.`;
  }
}
ok(!early, `from February to April the evening's lights wait until it is dark ${early}`);
ok(!dawn, `and the northern lights are gone before the sun is back ${dawn}`);
ok(!missing, `none of them drops off the programme ${missing}`);

const may = plansOn(5, 1);
ok(kindOf(may, "aurora").length === 0 && /too light/.test(M.auroraForecast(may)), "no northern lights on 1 May, and the forecast says why");
ok(kindOf(may, "torch").length === 60 && kindOf(may, "torch").every((h) => h.from === 23), "the torches still run, at 23:00");
ok(kindOf(may, "fireworks").length > 0 && kindOf(may, "fireworks").every((h) => h.from >= 23 && h.from <= 24), "and the fireworks by midnight");
ok(
  [
    [12, 24],
    [2, 24],
    [4, 15],
    [7, 1],
  ].every(([mo, d]) => !M.lightNight(seasonOf(mo, d).sun)) && [5, 20, 31].every((d) => M.lightNight(seasonOf(5, d).sun)),
  "the light nights are those of late spring",
);

const night = (mo, d, hour) => {
  const { sun } = seasonOf(mo, d);
  Object.assign(M.weather, { sunNoon: sun.noon, sunElev: sun.maxElev });
  return M.nightNow(hour);
};
ok(night(12, 24, 21) === 1 && night(12, 24, 12) < 0.01, "a December evening is dark");
ok(night(5, 1, 21) === 0 && night(4, 10, 20) === 0, "a spring evening is not, as long as the sun is up");
ok(night(3, 28, 1.4) === 1, "the clock's own midnight is not the darkest hour in summer time, and the night still is");

let told = 0;
M.seasonFrame(Date.UTC(2027, 3, 10, 20, 59), 1);
M.onSeasonChange(() => told++);
M.seasonFrame(Date.UTC(2027, 3, 10, 20, 59, 50), 1);
const before = told;
M.seasonFrame(Date.UTC(2027, 3, 10, 21, 0, 5), 1);
ok(before === 0 && told === 1, "the programme is made again when the date changes, so that everybody has the same one");

const START = Date.UTC(2027, 2, 27, 22);
const END = Date.UTC(2027, 2, 28, 21);
ok(M.dayOf(START) === M.dayOf(END - 1) && M.dayOf(END) === M.dayOf(START) + 1 && M.dayOf(START - 1) === M.dayOf(START) - 1, "28 March is one day of 23 hours");
let off = "";
for (let ms = START; ms < END; ms += H / 4) if (Math.abs(M.msToReset(ms) - (END - ms)) > 1) off = new Date(ms).toISOString();
ok(!off, `its countdown is right before and after the clocks change ${off}`);
const AUTUMN = Date.UTC(2027, 9, 30, 21);
off = "";
for (let ms = AUTUMN; ms < AUTUMN + 25 * H; ms += H / 4) if (Math.abs(M.msToReset(ms) - (AUTUMN + 25 * H - ms)) > 1) off = new Date(ms).toISOString();
ok(!off, `and so is that of the 25 hours of 31 October ${off}`);
const wednesday = Date.UTC(2027, 2, 24, 10);
const week = M.periodsAt(wednesday);
ok(
  week.wLeft === END - wednesday && M.periodsAt(END - 1).w === week.w && M.periodsAt(END).w !== week.w,
  "the week's boards end when they say, on the Sunday the clocks change",
);
ok(M.msToReset(Date.UTC(2027, 0, 20, 10)) === 12 * H, "an ordinary noon has twelve hours left");

ok(/no sun until January/.test(M.welcomeLine(seasonOf(12, 25))), "in December a new player hears that there is no sun");
ok(!/°C/.test(M.welcomeLine(seasonOf(12, 25))), "and no temperature, which the phone may contradict");
ok(/up 1[12]:\d\d–1[23]:\d\d today/.test(M.welcomeLine(seasonOf(1, 2))), "on 2 January when it is up");
ok(/up 2:\d\d–0:\d\d today/.test(M.welcomeLine(seasonOf(5, 24))), "in late May that it sets after midnight");
ok(/stays up/.test(M.welcomeLine(seasonOf(5, 31))), "and on 31 May that it does not set");
M.wx.season = seasonOf(5, 20);
const [hunt, husky] = [M.tourWeatherBlock("aurora"), M.tourWeatherBlock("husky")];
M.wx.season = seasonOf(2, 24);
ok(/too light/.test(hunt) && !husky && !M.tourWeatherBlock("aurora"), "no aurora hunt is sold in the light nights");

const talk = (mo, d, role, hour) => {
  M.wx.season = seasonOf(mo, d);
  const rng = new M.Rng(7);
  return Array.from({ length: 400 }, () => M.lineFor(role, rng, hour)).join("\n");
};
ok(
  /mustard/.test(talk(12, 24, "local", 11)) && !/mustard|Thursday/.test(talk(12, 24, "local", 18)),
  "on Christmas Eve nobody talks about soup once it is over",
);
ok(
  /Christmas peace/.test(talk(12, 24, "local", 18)) && !/Christmas peace/.test(talk(12, 24, "local", 11) + talk(12, 25, "local", 18)),
  "but about the evening",
);
ok(/20 hours long/.test(talk(12, 25, "partier", 23)) && !/20 hours long/.test(talk(3, 1, "partier", 23)), "the night is 20 hours long only in the polar night");
ok(/aurora/.test(talk(2, 24, "kid", 23)) && !/for the aurora/.test(talk(5, 1, "kid", 23)), "nobody waits for the northern lights in May");
ok(/come up anyway/.test(talk(12, 25, "skier", 23)) && !/come up anyway/.test(talk(1, 15, "skier", 23)), "the sun does come up on 15 January");

console.log(bad ? `spring-evenings-unit: ${bad} failed` : "spring-evenings-unit: ok");
process.exit(bad ? 1 : 0);
