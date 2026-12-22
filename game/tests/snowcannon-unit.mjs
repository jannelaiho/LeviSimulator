import { installBrowserStubs } from "./helpers/browser.mjs";
import { bundleWorld, buildWorld } from "./helpers/world.mjs";

installBrowserStubs();
const M = await bundleWorld(`
export * from "./src/snowcannon/rules.ts";
export * from "./src/snowcannon/sites.ts";
export { SnowHeaps, HEAP, HEAP_HALF_W, heapHeight } from "./src/world/snowHeaps.ts";
export { featureAnchor } from "./src/place/anchors.ts";
`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

ok(M.hiring(20) && M.hiring(23.9) && M.hiring(0) && M.hiring(4.9) && !M.hiring(5) && !M.hiring(12) && !M.hiring(19.9), "the job is offered from 20 to 5");
ok(M.onShift(6.9) && !M.onShift(7) && !M.onShift(19), "a job in hand lasts until 7");

const job = new M.ThawJob(2, [false, false, false]);
ok(job.knock(1, 0) === "none", "nobody can knock before the cannon is found");
job.listen(0);
ok(!job.found && job.heard[0], "listening to a good cannon does not find the bad one");
job.listen(2);
ok(job.found, "listening to the bad cannon finds it");
ok(job.knock(1.1, 1) === "hit" && job.hits === 1, "a knock on the cough counts");
ok(job.knock(1.2, 1.2) === "none" && job.hits === 1 && job.slips === 0, "a second knock on the same cough neither counts nor costs");
ok(job.knock(1.6, 2) === "slip" && job.slips === 1, "a knock between coughs slips");
ok(job.knock(2.1, 2.3) === "none" && job.hits === 1, "the hammer needs a moment after a slip");
ok(job.knock(2.95, 4) === "hit" && job.knock(3.1, 4.3) === "none", "a knock just before the cough belongs to that cough");
for (let i = 4; i < 8; i++) job.knock(i, i * 2);
ok(job.thawed && job.knock(9, 99) === "none", `${M.KNOCKS} knocks on the cough thaw it`);
ok(M.tipFor(0) === M.TIP && M.tipFor(1) < M.TIP && M.tipFor(99) === 0, "slips cost the tip and never more");

const place = { x: 0, z: 0, dx: 1, dz: 0 };
const cannon = { x: 5, z: 6, yaw: 1 };
const now = 1e12;
const h = M.newHeap(place, cannon, 23, now);
ok(h.ready - now === 8 * 60 * 2 * 1000 && h.until - now === 21 * 60 * 2 * 1000, "a heap begun at 23 is ready at 7 and gone at 20");
ok(
  M.heapGrown(h, now) > 0 && M.heapGrown(h, now) < 0.2 && M.heapGrown(h, h.ready) === 1 && M.heapGrown(h, h.until) === 0,
  "it starts small, is whole in the morning and goes",
);
ok(M.heapGrown(h, now + 4 * 60 * 2000) > 0.5 && M.heapGrown(h, now + 4 * 60 * 2000) < 0.6, "it is about half grown halfway");
ok(JSON.stringify(M.readHeap(JSON.stringify(h), now + 5)) === JSON.stringify(h), "a saved heap comes back");
ok(
  !M.readHeap(JSON.stringify(h), h.until) && !M.readHeap("{", now) && !M.readHeap('{"place":{}}', now) && !M.readHeap(null, now),
  "an old or broken one does not",
);
const late = M.newHeap(place, cannon, 6.9999, now);
ok(M.heapGrown(late, late.ready) === 1, "a cannon fixed at the last moment still makes a heap");
const closed = M.readHeap(JSON.stringify({ ...h, seenOffline: now + 1000 }), h.until + 5000);
ok(closed && Math.abs(M.heapGrown(closed, h.until + 5000) - M.heapGrown(h, now + 1000)) < 1e-9, "a heap of an offline day waits while the game is closed");
M.shiftHeap(h, -M.realMs(8 * 60));
ok(M.heapGrown(h, now) === 1, "sleeping through the night finishes the heap");

const heaps = new M.SnowHeaps();
ok(heaps.bump(0, 0) === 0 && !heaps.near(0, 0), "no heap, no height");
heaps.set(place, 1);
ok(Math.abs(heaps.bump(-0.01, 0) - M.HEAP.H) < 0.02, "the crest is as high as it says");
ok(
  heaps.bump(0, M.HEAP_HALF_W + 0.5) === 0 && heaps.bump(-M.HEAP.L - 0.1, 0) === 0 && heaps.bump(M.HEAP.K + M.HEAP.LD + 0.1, 0) === 0,
  "it ends where it ends",
);
let step = 0;
for (let d = -12; d < 16; d += 0.1)
  for (let l = -6; l < 6; l += 0.1)
    step = Math.max(step, Math.abs(heaps.bump(d, l) - heaps.bump(d, l + 0.1)), Math.abs(heaps.bump(d, l) - heaps.bump(d + 0.1, l)));
ok(step < 0.12, `it has no walls to run into (${step.toFixed(3)} m in 10 cm)`);
heaps.set(place, 0.5);
ok(Math.abs(heaps.bump(-0.01, 0) - M.HEAP.H / 2) < 0.02, "half grown is half as high");

const w = buildWorld(M);
const g = { features: w.f, hf: w.hf, heightAt: w.heightAt, obstacleNear: (x, z, r) => w.q.obstacleNear(x, z, r) };
for (const anchor of ["piste.front", "piste.slope8"]) {
  const row = M.cannonRow(
    w.f.pistes.find((p) => p.id === M.featureAnchor(anchor)),
    w.props.fanCannons,
    g,
  );
  const able = row.cannons.filter((c) => c.heap);
  ok(row.cannons.length >= 10, `${anchor}: enough cannons to choose from (${row.cannons.length})`);
  ok(able.length >= 3, `${anchor}: enough of them have room for a heap (${able.length})`);
  ok(
    able.every((c) => !c.sprays),
    `${anchor}: a frozen cannon never blows as if nothing were wrong`,
  );
  ok(
    able.every(
      (c) =>
        Math.hypot(c.heap.x - c.x, c.heap.z - c.z) < 16 &&
        w.hf.heightAt(c.heap.x - c.heap.dx * 10, c.heap.z - c.heap.dz * 10) > w.hf.heightAt(c.heap.x + c.heap.dx * 10, c.heap.z + c.heap.dz * 10),
    ),
    `${anchor}: heaps lie by their cannon and point downhill`,
  );
  const first = M.pickSick(row, 0);
  ok(row.cannons[first].heap && M.pickSick(row, 0.999) !== first && M.pickSick(row, 0, first) !== first, `${anchor}: another cannon freezes the next night`);
}

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
