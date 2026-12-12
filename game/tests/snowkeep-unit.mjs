// Node unit checks for the room's memory of built snowmen (src/snowman/keep.ts): what it stores from the knock
// relay, the caps, a builder leaving or coming back, knocks, the weather melt, saving, and the room's wiring.
import { readFileSync } from "node:fs";
import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: [
      `export * from "./src/snowman/keep.ts";`,
      `export { worldMinutes } from "./src/net/worldClock.ts";`,
      `export { baseTemp } from "./src/weather/events.ts";`,
      `export { seasonAt } from "./src/season/calendar.ts";`,
    ].join("\n"),
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

let fails = 0;
const ok = (c, m) => {
  if (!c) {
    fails++;
    console.error("FAIL:", m);
  } else console.log("ok:", m);
};

const H = 3_600_000;
const pose = (sid, x = 0, z = 0, stage = 3, size = 100) => [2, sid, x, z, stage + 50 * 64, size];
const cold = () => -12;

{
  const k = new M.SnowKeep(cold);
  ok(k.message(1, "tok11111", pose(5), 0, 0, 0).relay && k.list.length === 1, "a snowman built beside its builder is kept");
  ok(!k.message(1, "tok11111", pose(6, 9000, 0), 0, 0, 0).relay && k.list.length === 1, "one built far from its builder is refused");
  ok(!k.message(1, "tok11111", pose(7), null, null, 0).relay, "one from a builder whose position is unknown is refused");
  ok(!k.message(1, "tok11111", [2, 8, 0, 0, 0, 100], 0, 0, 0).relay, "a stage-0 lump is not a snowman");
  ok(!k.message(1, "tok11111", [2, 8, 0, 0, 3, 999], 0, 0, 0).relay, "an absurd size is refused");
  ok(k.message(1, "tok11111", pose(5, 100, 0), 5000, 5000, 0).relay && k.list[0].x === 100, "the builder's later announcement updates it from anywhere");
  ok(!k.message(1, "tok11111", pose(5, 2000, 0), 0, 0, 0).relay, "but may not move it across the snow");
  ok(k.message(2, "tok22222", [1, 4, 100, 5], 0, 0, 0).relay, "other knock relay types pass untouched");
}

{
  const k = new M.SnowKeep(cold);
  for (let i = 1; i <= M.SNOW_OWNER_CAP; i++) k.message(1, undefined, pose(i, i * 100), 0, 0, i);
  const r = k.message(1, undefined, pose(99), 0, 0, 9);
  ok(k.list.filter((e) => e.owner === 1).length === M.SNOW_OWNER_CAP, "a builder keeps at most SNOW_OWNER_CAP");
  ok(
    r.out.some(([id, d]) => id === -1 && d[0] === 6 && d[1] === 1 && d[2] === 1 && d[3] === 0) && !k.list.some((e) => e.sid === 1),
    "their oldest goes, and the room says so",
  );
}

{
  const k = new M.SnowKeep(cold);
  k.message(1, "tokaaaaa", pose(5), 0, 0, 0);
  k.message(1, "tokaaaaa", pose(6, 300, 0, 2), 0, 0, 0);
  const r = k.leave(1, 10);
  const kid = k.list[0]?.sid;
  ok(k.list.length === 1 && k.list[0].owner === -1 && kid > 0, "a finished snowman becomes the room's when its builder leaves");
  ok(
    r.some(([id, d]) => id === -1 && d.join() === `6,1,5,${kid}`),
    "the room renames it for everyone",
  );
  ok(
    r.some(([id, d]) => id === -1 && d.join() === "6,1,6,0"),
    "a half-built one goes",
  );
  const j = k.joinMessages();
  ok(j.length === 1 && j[0][0] === -1 && j[0][1][0] === 2 && j[0][1][1] === kid, "a joiner hears the room's snowman as the room (-1)");
  ok(!k.message(3, undefined, [3, -1, kid, 0, 2005], 9000, 0, 20).relay, "a knock from across the village is refused");
  ok(k.message(3, undefined, [3, -1, kid, 0, 2005], 100, 0, 20).relay && k.list[0].p & 32, "a punch takes the head off and it stays");
  const back = new M.SnowKeep(cold);
  back.load(JSON.parse(JSON.stringify(k.save())));
  ok(back.list.length === 1 && back.next === k.next && !k.dirty, "it saves and loads");
  const r2 = back.message(7, "tokaaaaa", pose(5), 0, 0, 30);
  ok(
    r2.out.some(([id, d]) => id === -1 && d.join() === `4,${kid}`) && back.list.length === 1 && back.list[0].owner === 7,
    "its builder back on a new socket takes it back",
  );
  const far = new M.SnowKeep(cold);
  far.load(JSON.parse(JSON.stringify(k.save())));
  far.message(8, "tokaaaaa", pose(5), 90000, 90000, 30);
  ok(far.list.length === 1 && far.list[0].owner === 8, "even from across the village, since it is the same snowman");
  ok(k.message(3, undefined, [3, -1, kid, 0, 5], 100, 0, 30).relay && k.list.length === 0, "a kick flattens it");
  ok(k.message(3, undefined, [3, 9, 9, 0, 5], 100, 0, 30).relay, "a knock on one the room never kept still passes");
}

{
  const k = new M.SnowKeep(cold);
  for (let i = 1; i <= M.SNOW_ROOM_CAP; i++) {
    k.message(i, undefined, pose(1), 0, 0, i);
    k.leave(i, i);
  }
  const first = k.list[0].sid;
  const r = k.message(99, undefined, pose(1), 0, 0, 100);
  ok(k.list.length === M.SNOW_ROOM_CAP && !k.list.some((e) => e.sid === first && e.owner === -1), "a full room pushes out its oldest");
  ok(
    r.out.some(([id, d]) => id === -1 && d.join() === `4,${first}`),
    "and says it is gone",
  );
  const busy = new M.SnowKeep(cold);
  for (let i = 1; i <= M.SNOW_ROOM_CAP; i++) busy.message(i, undefined, pose(1), 0, 0, i);
  const r2 = busy.message(99, undefined, pose(1), 0, 0, 100);
  ok(
    r2.relay && busy.list.length === M.SNOW_ROOM_CAP && !busy.list.some((e) => e.owner === 99),
    "a room full of builders still here shows a new one live without keeping it",
  );
}

{
  const k = new M.SnowKeep(cold);
  for (let round = 0; round < 3; round++) {
    for (let i = 1; i <= M.SNOW_OWNER_CAP; i++) k.message(10 + round, "tokhostile", pose(round * 10 + i), 0, 0, round * 10 + i);
    k.leave(10 + round, round * 10 + 9);
  }
  ok(k.list.length === M.SNOW_OWNER_CAP, `leaving and coming back does not fill the room (${k.list.length} kept)`);
}

{
  const lasts = (temp) => {
    const k = new M.SnowKeep(() => temp);
    k.message(1, undefined, pose(1), 0, 0, 0);
    k.leave(1, 0);
    for (let h = 1; h <= 60; h++) {
      k.sweep(new Set(), h * H);
      if (!k.list.length) return h;
    }
    return Infinity;
  };
  const c = lasts(-15);
  const w = lasts(3);
  ok(c >= 47 && c <= 49, `about two days in the cold (${c} h)`);
  ok(w >= 4 && w <= 5, `a few hours in a thaw (${w} h)`);
  const k = new M.SnowKeep(cold);
  k.message(1, undefined, pose(1), 0, 0, 0);
  k.sweep(new Set([1]), 100 * H);
  ok(k.list.length === 1 && k.list[0].owner === 1, "a builder still here keeps theirs whatever the time");
  const r = k.sweep(new Set(), 100 * H + 1);
  ok(k.list.length === 1 && k.list[0].owner === -1 && r.some(([, d]) => d[0] === 6), "a builder gone while the room slept hands theirs over");
  const idle = k.sweep(new Set(), 200 * H);
  ok(!k.list.length && idle.some(([, d]) => d[0] === 4), "a room left alone for days wakes up with them melted");
}

for (const ms of [Date.UTC(2026, 11, 12, 9), Date.UTC(2027, 3, 20, 15), Date.UTC(2026, 9, 3, 2)])
  ok(
    Math.abs(M.snowTempAt(ms) - M.baseTemp(M.worldMinutes(ms), M.seasonAt(ms).id)) < 1e-9,
    `the room's temperature is the game's (${new Date(ms).toISOString()})`,
  );

const room = readFileSync(new URL("../worker/room.ts", import.meta.url), "utf8");
ok(/q\.qid === KNOCK_QID[\s\S]{0,200}this\.snow\.message\(/.test(room), "the room reads knock relay messages into the keep");
ok(/if \(!r\.relay\) return;/.test(room), "and drops the ones it refuses");
ok((room.match(/this\.snow\.leave\(/g) ?? []).length === 2, "a builder leaving or their held slot running out hands their snowmen over");
ok(/storage\.get<SnowKeepSave>\("snowmen"\)/.test(room) && /storage\.put\("snowmen"/.test(room), "the room loads and saves them");
ok(/this\.snow\.joinMessages\(\)/.test(room), "a joiner hears them");

if (fails) {
  console.error(`${fails} snowkeep check(s) failed`);
  process.exit(1);
}
console.log("snowkeep-unit: all passed");
