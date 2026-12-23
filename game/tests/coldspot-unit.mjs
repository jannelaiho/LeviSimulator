import { installBrowserStubs } from "./helpers/browser.mjs";
import { readFileSync } from "node:fs";
installBrowserStubs();
const { bundleWorld, WORLD_DIR } = await import("./helpers/world.mjs");

const M = await bundleWorld(`
export { ColdField } from "./src/coldspot/field.ts";
export * from "./src/coldspot/rules.ts";
export { validScore } from "./src/scores/proto.ts";
export { postSolid } from "./src/coldspot/post.ts";
export { setThinSolids } from "./src/world/thinSolids.ts";
export { outlook } from "./src/coldspot/outlook.ts";
export { stillNight, forecastLine, eventOfDay } from "./src/weather/events.ts";
export { weatherFrame, weather } from "./src/render/weather.ts";
export { setLive, liveWx } from "./src/weather/live.ts";
export { wx, forceWx } from "./src/weather/runtime.ts";
export { newState } from "./src/sim/state.ts";
`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const meta = JSON.parse(readFileSync(`${WORLD_DIR}meta.json`, "utf8"));
const features = JSON.parse(readFileSync(`${WORLD_DIR}features.json`, "utf8"));
const buf = readFileSync(WORLD_DIR + meta.heightFile);
const hf = new M.Heightfield(meta, buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
const middle = (points) => ({ x: points.reduce((a, p) => a + p[0], 0) / points.length, z: points.reduce((a, p) => a + p[1], 0) / points.length });
const field = new M.ColdField({ size: meta.size, heightAt: (x, z) => hf.heightAt(x, z), buildings: features.buildings.map((b) => middle(b.points)) });
const SQUARE = [-1339, -1671];
const at = (x, z, night, still = 1) => field.offset(x, hf.heightAt(x, z), z, night, still);

const coldest = (night) => {
  let best = { c: Infinity, x: 0, z: 0 };
  for (let z = -2600; z <= 2600; z += 50)
    for (let x = -2600; x <= 2600; x += 50) {
      const c = at(x, z, night);
      if (c < best.c) best = { c, x, z };
    }
  return best;
};
const nights = Array.from({ length: 40 }, (_, n) => coldest(n));
ok(
  nights.every((b) => b.c < -9 && b.c > -20),
  `every still night has a hollow 9 to 20 degrees colder (${Math.min(...nights.map((b) => b.c)).toFixed(1)} to ${Math.max(...nights.map((b) => b.c)).toFixed(1)})`,
);
const spots = new Set(nights.map((b) => `${Math.round(b.x / 400)},${Math.round(b.z / 400)}`));
ok(spots.size >= 8, `the coldest hollow moves from night to night (${spots.size} places in 40 nights)`);
ok(Math.abs(at(...SQUARE, 3)) < 4, "the village square is close to the village's temperature");
ok(at(554, 626, 3) > 12, "the fell top is much milder on a still night");
ok(at(554, 626, 3, 0) < -1, "without the still air the top is a little colder than the village");
ok(Math.abs(at(nights[3].x, nights[3].z, 3, 0)) < 1, "in wind or cloud the hollow is like the village");
{
  const { x, z } = nights[5];
  const y = hf.heightAt(x, z);
  ok(field.offset(x, y + 12, z, 5, 1) > field.offset(x, y, z, 5, 1) + 1, "up on a roof it is milder than on the ground");
  ok(Number.isFinite(field.offset(1e5, 200, -1e5, 5, 1)), "outside the map it is still a number");
}

ok(M.stillness(0, 0.4, 23, 0) === 1, "a clear, still night is as still as it gets");
ok(M.stillness(0.8, 0.4, 23, 0) < M.STILL_ENOUGH && M.stillness(0, 5, 23, 0) < M.STILL_ENOUGH, "cloud or wind spoils it");
ok(M.stillness(0, 0.4, 13, 0) < M.STILL_ENOUGH, "by day there is no hunt");
ok(M.nightOf(1440 * 5 + 23 * 60) === M.nightOf(1440 * 6 + 5 * 60), "one night runs over midnight");
ok(M.nightOf(1440 * 5 + 23 * 60) !== M.nightOf(1440 * 6 + 20 * 60), "the next evening is another night");

{
  const D = 600_000;
  const evening = (d, h = 22) => (d - 1) * 1440 + h * 60;
  const nights = Array.from({ length: 9 }, (_, i) => M.stillNight(evening(D + i)));
  ok(nights.join() === "1,0,0,1,0,0,1,0,0", "every third night is still and clear");
  ok(M.stillNight(evening(D, 28)) === 1 && M.stillNight(evening(D, 19)) === 1, "from dusk to the small hours");
  ok(M.stillNight(evening(D, 16)) === 0 && M.stillNight(evening(D, 33)) === 0, "never by day");
  const plain = (d) => !M.eventOfDay(d, "kaamos") && !M.eventOfDay(d - 1, "kaamos");
  let d = D;
  while (!plain(d)) d += 3;
  ok(M.forecastLine(d, "kaamos").endsWith("still and clear after dark") && !M.forecastLine(d + 1, "kaamos").includes("after dark"), "the forecast says so");
  const noCold = (a) => [0, 1, 2, 3].every((i) => M.eventOfDay(a + i, "kaamos")?.kind !== "cold");
  while (!noCold(d) || !noCold(d - 2)) d += 3;
  ok(M.outlook(evening(d, 12), "kaamos") === "Tonight will be still and clear. Come back at 18:00.", "the post says it is tonight");
  ok(M.outlook(evening(d - 1, 23), "kaamos").includes("night comes tomorrow at 18:00"), "or tomorrow");
  ok(M.outlook(evening(d - 2, 23), "kaamos").includes("the day after tomorrow"), "or the day after");
  const stormy = Array.from({ length: 6000 }, (_, i) => D + i * 3).filter((q) => M.stillNight(evening(q, 22)) === 1);
  for (const kind of ["blizzard", "bluebird"]) {
    const some = stormy.filter((q) => M.eventOfDay(q, "kaamos")?.kind === kind);
    ok(some.length > 0 && some.every((q) => M.forecastLine(q, "kaamos").endsWith("still and clear after dark")), `the forecast says so on a ${kind} day too`);
  }
  const late = stormy.map((q) => M.eventOfDay(q, "kaamos")).filter((e) => e?.kind === "blizzard" && e.end % 1440 > 18 * 60);
  ok(late.length > 0, "some blizzards end after 18:00 on a still night");
  ok(
    late.every((e) => {
      const at = `Tonight will be still and clear. Come back at ${Math.ceil((e.end % 1440) / 60)}:00.`;
      return M.outlook(e.end - 180, "kaamos") === at && M.outlook(e.end - 5, "kaamos") === at;
    }),
    "and the post then names the hour after the blizzard",
  );
  let told = 0;
  for (let i = 0; i < 400; i++) for (const h of [1, 9, 17, 23]) told += M.outlook(evening(D + i, h), "spring").includes("on a still, clear night") ? 0 : 1;
  ok(told === 1600, "there is always a night to wait for");
}
{
  const frame = (night, h, storm = false) => {
    const s = M.newState();
    s.time = (night - 1) * 1440 + h * 60;
    const now = Date.now();
    M.setLive({ tempC: -8, windMs: 7, windFromDeg: 200, snowCm: 0.5, cloud: 100, code: 73, at: now });
    for (let i = 0; i < 80; i++) M.weatherFrame(s, 1, now, false, (kind) => storm && kind === "storm");
    return { still: M.wx.still, cloud: M.weather.cloud, wind: M.wx.windMs, snow: M.weather.snow };
  };
  let d = 600;
  while (M.eventOfDay(d, "kaamos") || M.eventOfDay(d - 1, "kaamos") || M.eventOfDay(d + 1, "kaamos")) d += 3;
  ok(frame(d, 23).still > 0.9 && frame(d, 27).cloud < 0.05, "a still night clears an overcast, windy real sky");
  ok(frame(d + 1, 23).still === 0 && frame(d, 14).still < M.STILL_ENOUGH, "the next night and the day keep it");
  ok(frame(d, 23, true).still < M.STILL_ENOUGH, "a storm in the village still comes");
  const [storm, after] = [frame(d + 1, 14, true).snow, frame(d + 1, 14).snow];
  ok(storm > 0.85 && storm <= 1, `it snows hard in one (${storm.toFixed(2)})`);
  ok(after >= 0 && after < 0.6, `and no longer once it is over (${after.toFixed(2)})`);
}

{
  let c = -20;
  for (let i = 0; i < 60; i++) c = M.follow(c, -40, 0.1, true);
  ok(Math.abs(c + 40) < 0.6, "standing still, the thermometer settles in seconds");
  c = -20;
  for (let i = 0; i < 60; i++) c = M.follow(c, -40, 0.1, false);
  ok(c > -29, "on the move it lags behind");
}

ok(M.degrees(-41.25) === "−41.2 °C" || M.degrees(-41.25) === "−41.3 °C", "degrees have a real minus and one decimal");
ok(
  M.comparedTo(null, -30) === "" &&
    M.comparedTo(-30, -32.1) === "2.1 colder than your last stop" &&
    M.comparedTo(-30, -28) === "2.0 milder than your last stop",
  "a stop is compared with the one before",
);
ok(M.whereFrom(-1339, -2871, SQUARE) === "1.2 km north" && M.whereFrom(-839, -1671, SQUARE) === "500 m east", "the place is told from the square");
{
  let longest = 0;
  for (let a = 0; a < 6.3; a += 0.1) longest = Math.max(longest, M.whereFrom(SQUARE[0] + Math.sin(a) * 4900, SQUARE[1] + Math.cos(a) * 4900, SQUARE).length);
  ok(longest <= 28, `the place fits the leaderboard's note (${longest})`);
}

{
  const s = M.newState();
  M.applyColdCommand(s, { a: "write", night: 7, tempC: -40 });
  ok(s.cold.night === null, "nothing is written without the thermometer");
  M.applyColdCommand(s, { a: "take" });
  const fun = s.stats.fun;
  M.applyColdCommand(s, { a: "write", night: 7, tempC: -40 });
  ok(s.cold.night === 7 && !s.cold.out && s.stats.fun > fun, "a reading counts, is fun and puts the thermometer away");
  M.applyColdCommand(s, { a: "take" });
  const again = s.stats.fun;
  M.applyColdCommand(s, { a: "write", night: 7, tempC: -45 });
  ok(s.stats.fun === again, "a second reading the same night does not count");
  M.applyColdCommand(s, { a: "write", night: 8, tempC: -30 });
  ok(s.cold.night === 8, "the next night does");
  s.cold = { out: "yes", night: 2.5 };
  M.cleanCold(s);
  ok(s.cold.out === false && s.cold.night === null, "a broken save is cleaned");
}
ok(M.validScore(M.BOARD, -41.23)?.value === -41.2 && !M.validScore(M.BOARD, -95) && !M.validScore(M.BOARD, 5), "the leaderboard takes only possible readings");

for (const yaw of [0, 1.1, -Math.PI]) {
  M.setThinSolids("coldpost", M.postSolid({ x: SQUARE[0], z: SQUARE[1], yaw }));
  const hit = (along, out) =>
    M.collideDyn({ x: SQUARE[0] + Math.cos(yaw) * along + Math.sin(yaw) * out, z: SQUARE[1] - Math.sin(yaw) * along + Math.cos(yaw) * out }, 0.3);
  ok(
    [-0.43, 0, 0.43].every((a) => hit(a, 0.1)) && !hit(0, 1) && !hit(1.2, 0),
    `nobody walks through the post, and one can stand in front of it (yaw ${yaw.toFixed(1)})`,
  );
}

process.exit(bad ? 1 : 0);
