import { between, course, lap, M, places, PLATES, PLAYER_PLATES, postGap, sledGap, sleighOf, total } from "./helpers/derby.mjs";

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

console.log(PLATES.map((p) => `${(p.mid - p.long).toFixed(2)} to ${(p.mid + p.long).toFixed(2)} m ahead, ${(p.wide * 2).toFixed(2)} m wide`).join("; "));
ok(PLATES[0].wide > 0.5 && PLATES[2].long > 0.8, "the sleigh and the reindeer are measured from their drawn shapes");

const DT = 0.1;
const HEATS = 150;
const END = M.DERBY_HEAT - M.DERBY_LINEUP;
let [nearPost, outside] = [Infinity, 0];
let [closest, passes, fastest, sharpest, wrongFinish, backwards] = [Infinity, 0, 0, 0, 0, 0];
for (let heat = 0; heat < HEATS; heat++) {
  const rivals = M.derbyHeat(heat * 7919 + 3, lap);
  let before = null;
  for (let t = -M.DERBY_LINEUP; t < END; t += DT) {
    const ways = rivals.map((n) => M.rivalWay(n, t, total));
    const places = ways.map((way, i) => M.rivalPlace(course, way, i, { x: 0, z: 0, yaw: 0 }));
    for (let i = 0; i < 3; i++) {
      const j = (i + 1) % 3;
      closest = Math.min(closest, sledGap(places[i], places[j]));
      if (t > 3 && before && ways[i] - ways[j] > 0 !== before.ways[i] - before.ways[j] > 0) passes++;
      if (ways[i] >= total !== t >= rivals[i].T) wrongFinish++;
      nearPost = Math.min(nearPost, postGap(places[i]));
      if (!before) continue;
      if (Math.floor(ways[i] / lap) > Math.floor(before.ways[i] / lap) && !between(places[i])) outside++;
      if (ways[i] < before.ways[i]) backwards++;
      const was = before.places[i];
      fastest = Math.max(fastest, Math.hypot(places[i].x - was.x, places[i].z - was.z) / DT);
      const turn = places[i].yaw - was.yaw;
      sharpest = Math.max(sharpest, Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn))) / DT);
    }
    before = { ways, places };
  }
}
const rules = new M.Rules(places);
const [ux, uz] = course.dir;
const players = (t) =>
  M.DERBY_GRID.map((_, slot) => {
    const [x, z] = rules.derbyGrid(slot, t);
    return sleighOf({ x, z, yaw: Math.atan2(-ux, -uz) });
  });
const toRivals = (player, way) => Math.min(...[0, 1, 2].map((i) => sledGap(player, M.rivalPlace(course, way(i), i, { x: 0, z: 0, yaw: 0 }), PLAYER_PLATES)));
const toEachOther = (all) => Math.min(...all.flatMap((p, i) => all.slice(i + 1).map((q) => sledGap(p, q, PLAYER_PLATES, PLAYER_PLATES))));
let [lineUp, driveUp] = [Infinity, Infinity];
for (let t = -M.DERBY_LINEUP; t < 0; t += 0.25) {
  const all = players(t);
  driveUp = Math.min(driveUp, toEachOther(all));
  const field = M.derbyHeat(1, lap);
  if (t > -M.DERBY_LINEUP + 3)
    for (const p of all)
      lineUp = Math.min(
        lineUp,
        toRivals(p, (i) => M.rivalWay(field[i], t, total)),
      );
}
let paddock = Infinity;
for (let way = -3; way < total + 9; way += 0.5)
  for (const p of players(-60))
    paddock = Math.min(
      paddock,
      toRivals(p, () => way),
    );
const off = Math.max(...[-60, -1].flatMap((t) => M.DERBY_GRID.map((_, slot) => rules.offCourse(...rules.derbyGrid(slot, t)))));
ok(lineUp > 0.1, `players and rivals wait clear of each other at the start (closest ${lineUp.toFixed(2)} m)`);
ok(paddock > 0.1, `rivals drive past whoever waits for the next heat (closest ${paddock.toFixed(2)} m)`);
ok(driveUp > 0.1, `players drive up to the start clear of each other (closest ${driveUp.toFixed(2)} m)`);
ok(off < 8, `nobody waits so far off that the course slows them (${off.toFixed(1)} m)`);
ok(passes > HEATS / 3, `rivals catch each other in these heats (${passes} times in ${HEATS})`);
ok(closest > 0.15, `no sleigh, pole or reindeer goes into another one's (closest ${closest.toFixed(2)} m)`);
ok(nearPost > 0.05 && outside === 0, `rivals pass between the posts of the finish banner (closest ${nearPost.toFixed(2)} m)`);
ok(wrongFinish === 0, "every rival crosses the finish at the time that the result list gives");
ok(backwards === 0 && fastest < 14, `nobody jumps along the course (fastest ${fastest.toFixed(1)} m/s)`);
ok(sharpest < 2.2, `nobody turns on the spot (sharpest ${sharpest.toFixed(1)} radians a second)`);

process.exit(bad ? 1 : 0);
