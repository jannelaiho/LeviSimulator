import { installStorageStub } from "./helpers/browser.mjs";
import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `export { AchEngine, freshChar } from "./src/achievements/engine.ts"; export { noNewYear, tellNewYear, forgetNewYear, SQUARE_M } from "./src/achievements/newYear.ts"; export { seasonAt, newYearNear } from "./src/season/calendar.ts"; export { rocketsAllowed } from "./src/season/rockets.ts"; export { newState } from "./src/sim/state.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const seasonCode = (
  await build({
    stdin: {
      contents: `export { season, seasonFrame, seasonDateMoved } from "./src/season/index.ts";`,
      resolveDir: new URL("..", import.meta.url).pathname,
      loader: "ts",
    },
    bundle: true,
    format: "esm",
    platform: "neutral",
    write: false,
    logLevel: "silent",
  })
).outputFiles[0].text;
installStorageStub();
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
const { AchEngine, freshChar, noNewYear, tellNewYear, forgetNewYear, SQUARE_M, seasonAt, newYearNear, rocketsAllowed, newState } = M;

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const SQUARE = { x: 100, z: 200 };
const NIGHT = 23 * 60;
const MIDNIGHT = 1440 * 3 + 1;

function at(iso, { tinRead = false } = {}) {
  const ms = Date.parse(iso);
  const near = newYearNear(ms);
  const newYear = noNewYear();
  tellNewYear(newYear, seasonAt(ms), near === null ? null : (near - ms) / 60_000);
  newYear.tinRead = tinRead;
  return {
    t: { lifts: 1, venues: 1 },
    pistes: new Map([["p1", false]]),
    venues: new Set(),
    summit: null,
    coop: new Set(),
    aurora: 0,
    remotes: 0,
    square: SQUARE,
    newYear,
  };
}
function player({ time = NIGHT, x = SQUARE.x + 12, z = SQUARE.z } = {}) {
  const s = newState(0, 0, 1);
  s.time = time;
  s.player.x = x;
  s.player.z = z;
  return s;
}
const fresh = () => new AchEngine(freshChar(), { lifts: 1, venues: 1 });
const play = (e, s, env, count = true) => {
  e.observe(s, 0.25, env, count);
  return e.evaluate().map((g) => g.def.id);
};
const NY = ["ny_square", "ny_rocket", "ny_run", "ny_tin", "ny_real"];
const none = (got) => !got.some((id) => NY.includes(id));

const ORDINARY = at("2027-01-20T10:00:00Z");
const SEASON_DAY = at("2026-12-29T12:00:00Z");
const EVE = at("2026-12-31T19:30:00Z");
const TURN = at("2026-12-31T22:00:20Z");
const BEFORE_TURN = at("2026-12-31T21:59:30Z");
const LATER = at("2026-12-31T22:03:00Z");
const FIRST_DAY = at("2027-01-01T10:00:00Z");
const SECOND_DAY = at("2027-01-02T10:00:00Z");

ok(none(play(fresh(), player({ time: MIDNIGHT }), ORDINARY)), "midnight on the square on an ordinary night earns nothing");
ok(play(fresh(), player({ time: MIDNIGHT }), SEASON_DAY).join() === "ny_square", "a game midnight on the square in the season earns the square one only");
ok(none(play(fresh(), player({ time: MIDNIGHT - 20 }), SEASON_DAY)), "twenty minutes before midnight is not midnight");
ok(none(play(fresh(), player({ time: MIDNIGHT + 10 }), SEASON_DAY)), "ten minutes after midnight is too late");
ok(none(play(fresh(), player({ time: MIDNIGHT, x: SQUARE.x + SQUARE_M + 5 }), SEASON_DAY)), "past the edge of the square does not count");
{
  const s = player({ time: MIDNIGHT });
  s.interior = { id: "bar:1" };
  ok(none(play(fresh(), s, SEASON_DAY)), "indoors does not count");
}
{
  const got = play(fresh(), player(), TURN);
  ok(got.includes("ny_real") && got.includes("ny_square"), "the square when the year really changes earns both, whatever the game clock says");
  ok(none(play(fresh(), player(), BEFORE_TURN)), "half a minute before the real midnight earns nothing yet");
  ok(none(play(fresh(), player(), LATER)), "three minutes after the real midnight is too late");
  ok(none(play(fresh(), player({ x: SQUARE.x + 500 }), TURN)), "the real midnight far from the square earns nothing");
}
{
  const e = fresh();
  const s = player();
  s.seasonRockets = 3;
  ok(none(play(e, s, EVE)), "holding rockets earns nothing");
  s.seasonRockets = 2;
  ok(play(e, s, EVE).join() === "ny_rocket", "a rocket lit on the real night earns the rocket one");
  ok(rocketsAllowed(seasonAt(Date.parse("2026-12-31T19:30:00Z")), 12), "and that is a time when rockets are allowed whatever the game clock says");
}
{
  const e = fresh();
  const s = player();
  s.seasonRockets = 3;
  play(e, s, SEASON_DAY);
  s.seasonRockets = 2;
  ok(none(play(e, s, SEASON_DAY)), "a rocket lit on another night of the season does not");
  s.seasonRockets = 5;
  ok(none(play(e, s, EVE)), "buying rockets on the real night does not");
}
{
  const e = fresh();
  const before = player();
  before.seasonRockets = 3;
  play(e, before, EVE);
  const loaded = player();
  ok(none(play(e, loaded, EVE)), "another trip with fewer rockets is not a rocket lit");
}
{
  const e = fresh();
  const s = player();
  s.seasonRockets = 3;
  play(e, s, EVE);
  s.seasonRockets = 2;
  ok(none(play(e, s, EVE, false)), "a session that does not earn gets nothing for a rocket");
}
const skiing = () => {
  const s = player({ time: 12 * 60 });
  Object.assign(s.player, { mode: "ski", speed: 8, pisteId: "p1" });
  s.stats.hasSkis = true;
  return s;
};
ok(play(fresh(), skiing(), FIRST_DAY).includes("ny_run"), "skiing a downhill run on 1 January earns the run one");
ok(none(play(fresh(), skiing(), SECOND_DAY)), "on 2 January it does not");
{
  const s = skiing();
  s.player.pisteId = "";
  ok(none(play(fresh(), s, FIRST_DAY)), "skiing off the runs on 1 January does not");
}
ok(play(fresh(), player(), at("2027-01-20T10:00:00Z", { tinRead: true })).join() === "ny_tin", "a tin already read this winter earns the tin one");
ok(none(play(fresh(), player(), ORDINARY)), "no tin read, no tin one");
{
  const e = fresh();
  const env = at("2027-01-20T10:00:00Z", { tinRead: true });
  play(e, player(), env);
  ok(none(play(e, player(), env)), "and it is given only once");
}

{
  const env = at("2026-12-31T22:00:20Z", { tinRead: true });
  forgetNewYear(env.newYear);
  const s = player({ time: MIDNIGHT });
  const e = fresh();
  s.seasonRockets = 3;
  play(e, s, env);
  s.seasonRockets = 2;
  ok(play(e, s, env).join() === "", "under another date nothing of the New Year is earned, and a tin already read stays earned");
  ok(e.val("ny_tin") === 1 && e.val("ny_real") === 0 && e.val("ny_square") === 0 && e.val("ny_rocket") === 0, "only the tin counts then");
}

{
  const page = async (search, n) => {
    const had = Object.getOwnPropertyDescriptor(globalThis, "location");
    Object.defineProperty(globalThis, "location", { value: { search, hostname: "levi.example" }, configurable: true });
    const S = await import("data:text/javascript;base64," + Buffer.from(`${seasonCode}\n// ${n}`).toString("base64"));
    S.seasonFrame(Date.parse("2026-07-10T12:00:00Z"), 1);
    const got = { moved: S.seasonDateMoved(), day: S.season().dateKey };
    if (had) Object.defineProperty(globalThis, "location", had);
    else delete globalThis.location;
    return got;
  };
  const plain = await page("", 1);
  ok(!plain.moved && plain.day === "2026-07-10", "a page opened as it is keeps the game's own date, online or not");
  const typed = await page("?date=2026-12-31T23:59", 2);
  ok(typed.moved && typed.day === "2026-12-31", "a date typed into the address is known as a moved date");
  const off = await page("?season=off", 3);
  ok(!off.moved && off.day !== "2026-12-31", "the season switched off moves no date and is no New Year");
}

process.exit(bad ? 1 : 0);
