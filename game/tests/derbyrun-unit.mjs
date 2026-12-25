import { installBeasts } from "./helpers/beasts.mjs";
import { installBrowserStubs, installStorageStub } from "./helpers/browser.mjs";
import { build } from "./helpers/build.mjs";
import { readVillage } from "./helpers/village.mjs";

installBrowserStubs();
installStorageStub();
const out = await build({
  stdin: {
    contents: `
      import "./src/render/flagSim.ts";
      export { rivalPlace, rivalWay, RIVAL_DEER_M } from "./src/events/derbyRun.ts";
      export { derbyHeat, DERBY_GRID, DERBY_HEAT, DERBY_LAPS, DERBY_LINEUP } from "./src/events/rules.ts";
      export { sleigh, DEER_SIZE } from "./src/events/props.ts";
      export { bannerHalf } from "./src/events/banner.ts";
      export { installBeast } from "./src/npc/beast/data.ts";
      export { BEASTS } from "./src/npc/beast/list.ts";
    `,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
  define: { "import.meta.env": '{"DEV":false}' },
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const course = (await readVillage()).places.derby;
const lap = course.loop.total;
const total = lap * M.DERBY_LAPS;

/** The part of a drawn shape seen from above as a rectangle: how far its middle is ahead of the sleigh, half its length, half its width. */
function plate(geometry, ahead, scale, only = () => true) {
  const p = geometry.getAttribute("position");
  let [front, back, half] = [-Infinity, Infinity, 0];
  for (let i = 0; i < p.count; i++) {
    if (!only(p.getX(i))) continue;
    front = Math.max(front, ahead - p.getZ(i) * scale);
    back = Math.min(back, ahead - p.getZ(i) * scale);
    half = Math.max(half, Math.abs(p.getX(i)) * scale);
  }
  return { mid: (front + back) / 2, long: (front - back) / 2, wide: half };
}
const sleigh = M.sleigh();
const deer = installBeasts(M).reindeer.levels[0];
const POLE = 0.03;
const PLATES = [plate(sleigh, 0, 1, (x) => Math.abs(x) > POLE), plate(sleigh, 0, 1, (x) => Math.abs(x) <= POLE), plate(deer, M.RIVAL_DEER_M, M.DEER_SIZE)];
console.log(PLATES.map((p) => `${(p.mid - p.long).toFixed(2)} to ${(p.mid + p.long).toFixed(2)} m ahead, ${(p.wide * 2).toFixed(2)} m wide`).join("; "));
ok(PLATES[0].wide > 0.5 && PLATES[2].long > 0.8, "the sleigh and the reindeer are measured from their drawn shapes");

const lying = (place, { mid, long, wide }) => {
  const fx = -Math.sin(place.yaw),
    fz = -Math.cos(place.yaw);
  return { x: place.x + fx * mid, z: place.z + fz * mid, fx, fz, long, wide };
};
function gap(a, b) {
  const reach = (o, x, z) => o.long * Math.abs(x * o.fx + z * o.fz) + o.wide * Math.abs(z * o.fx - x * o.fz);
  const between = (x, z) => Math.abs((b.x - a.x) * x + (b.z - a.z) * z) - reach(a, x, z) - reach(b, x, z);
  return Math.max(between(a.fx, a.fz), between(-a.fz, a.fx), between(b.fx, b.fz), between(-b.fz, b.fx));
}
const sledGap = (a, b) => Math.min(...PLATES.flatMap((p) => PLATES.map((q) => gap(lying(a, p), lying(b, q)))));

const POST_M = M.bannerHalf("derby");
const [ux, uz] = course.dir;
const posts = [-POST_M, POST_M].map((side) => ({ x: course.start[0] - uz * side, z: course.start[1] + ux * side, fx: ux, fz: uz, long: 0.06, wide: 0.06 }));
const postGap = (a) => Math.min(...PLATES.flatMap((p) => posts.map((post) => gap(lying(a, p), post))));
/** Inside the banner's line, its posts to the left and right. */
const between = ({ x, z }) => Math.abs(-uz * (x - course.start[0]) + ux * (z - course.start[1])) < POST_M;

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
const waiting = M.DERBY_GRID.map(([back, side]) => ({
  // a player's sleigh is drawn this much ahead of the player
  x: course.start[0] - ux * (back - 0.5) - uz * side,
  z: course.start[1] - uz * (back - 0.5) + ux * side,
  yaw: Math.atan2(-ux, -uz),
}));
const lineUp = [0, 1, 2].map((i) => M.rivalPlace(course, M.rivalWay(M.derbyHeat(1, lap)[i], -1, total), i, { x: 0, z: 0, yaw: 0 }));
const roomAtStart = Math.min(...waiting.flatMap((p) => lineUp.map((r) => sledGap(p, r))));
ok(roomAtStart > 0.1, `players and rivals wait clear of each other at the start (closest ${roomAtStart.toFixed(2)} m)`);
ok(passes > HEATS / 3, `rivals catch each other in these heats (${passes} times in ${HEATS})`);
ok(closest > 0.15, `no sleigh, pole or reindeer goes into another one's (closest ${closest.toFixed(2)} m)`);
ok(nearPost > 0.05 && outside === 0, `rivals pass between the posts of the finish banner (closest ${nearPost.toFixed(2)} m)`);
ok(wrongFinish === 0, "every rival crosses the finish at the time that the result list gives");
ok(backwards === 0 && fastest < 14, `nobody jumps along the course (fastest ${fastest.toFixed(1)} m/s)`);
ok(sharpest < 2.2, `nobody turns on the spot (sharpest ${sharpest.toFixed(1)} radians a second)`);

process.exit(bad ? 1 : 0);
