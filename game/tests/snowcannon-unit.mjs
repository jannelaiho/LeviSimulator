import { installBrowserStubs } from "./helpers/browser.mjs";
import { loadRoom, questRoom } from "./helpers/room.mjs";
import { bundleWorld } from "./helpers/world.mjs";
import { readVillage } from "./helpers/village.mjs";

installBrowserStubs();
const M = await bundleWorld(`
export * from "./src/snowcannon/rules.ts";
export * from "./src/snowcannon/sites.ts";
export * from "./src/snowcannon/keep.ts";
export * from "./src/snowcannon/share.ts";
export { validHeapMark, validQuest } from "./src/net/protocol.ts";
export { questAllowed } from "./worker/questChecks/registry.ts";
import "./worker/questChecks/cannon.ts";
export { SnowHeaps, HEAP, HEAP_HALF_W, heapHeight } from "./src/world/snowHeaps.ts";
export { featureAnchor } from "./src/place/anchors.ts";
export { step } from "./src/sim/index.ts";
export { newState, TICK } from "./src/sim/state.ts";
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
const own = M.newHeap(place, cannon, 3, now);
const half = 30 * 60_000;
const keep = (at, newState, drift = 0) => M.keepOwnDay(own, at, false, false, newState, drift);
keep(now, true);
const before = M.heapGrown(own, now);
ok(keep(now + half, true) && Math.abs(M.heapGrown(own, now + half) - before) < 1e-9, "a long stay on the title screen leaves the heap as grown");
ok(!keep(now + half + 16, false, -16), "an ordinary frame waits for the next save");
ok(keep(now + half + 32, false, -M.realMs(8 * 60)), "a night slept through is saved at once");
ok(M.heapGrown(own, now + half + 32) === 1, "and the saved heap is whole");
const loaded = M.readHeap(JSON.stringify(own), now + 2 * half);
ok(loaded?.seenOffline === now + 2 * half, "a loaded heap remembers when the own day was last followed");
const late = M.newHeap(place, cannon, 6.9999, now);
ok(M.heapGrown(late, late.ready) === 1, "a cannon fixed at the last moment still makes a heap");
const closed = M.readHeap(JSON.stringify({ ...h, seenOffline: now + 1000 }), h.until + 5000);
ok(closed && Math.abs(M.heapGrown(closed, h.until + 5000) - M.heapGrown(h, now + 1000)) < 1e-9, "a heap of an offline day waits while the game is closed");
M.shiftHeap(h, -M.realMs(8 * 60));
ok(M.heapGrown(h, now) === 1, "sleeping through the night finishes the heap");

const heaps = new M.SnowHeaps();
ok(heaps.bump(0, 0) === 0 && !heaps.near(0, 0), "no heap, no height");
const slot = heaps.add(place, 1);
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
slot.grown = 0.5;
ok(Math.abs(heaps.bump(-0.01, 0) - M.HEAP.H / 2) < 0.02, "half grown is half as high");
{
  const far = heaps.add({ x: 100, z: 0, dx: 0, dz: 1 }, 1);
  const over = heaps.add(place, 0.25);
  ok(Math.abs(heaps.bump(100, -0.01) - M.HEAP.H) < 0.02 && heaps.near(0, 0) && heaps.near(100, 0), "two heaps stand at once");
  ok(Math.abs(heaps.bump(-0.01, 0) - M.HEAP.H / 2) < 0.02, "the higher one counts where they overlap");
  ok(heaps.without(() => heaps.bump(100, -0.01)) === 0 && heaps.bump(100, -0.01) > 2, "the bare ground can be asked for");
  heaps.remove(over);
  heaps.remove(far);
  ok(heaps.bump(100, -0.01) === 0 && heaps.bump(-0.01, 0) > 1, "one goes and the other stays");
}

const w = await readVillage();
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

{
  const fans = w.props.fanCannons;
  const lances = [];
  for (let i = 0; i < w.props.cannons.length; i += 3) {
    const [x, z] = w.props.cannons.slice(i);
    if (!fans.some((c) => c.x === x && c.z === z)) lances.push({ x, z });
  }
  const raised = [...fans, ...lances].filter((c) => Math.abs(w.heightAt(c.x, c.z) - w.hf.heightAt(c.x, c.z)) > 0.05);
  ok(raised.length === 0, `no cannon or lance is buried in a jump or a banked turn (${raised.map((c) => `${c.x.toFixed(0)}, ${c.z.toFixed(0)}`).join("; ")})`);
  const at = (c, up) => ({ x: c.x + 0.1, y: w.hf.heightAt(c.x, c.z) + up, z: c.z });
  const inAir = (c, up) => w.q.collide(at(c, up), 0.4);
  const onFeet = (c, up) => w.q.collide(at(c, up), 0.4, at(c, up).y);
  const thrown = (c, up) => w.q.collide(at(c, up), 0.1, at(c, up).y, true);
  const all = [inAir, onFeet, thrown];
  ok(
    fans.length > 20 && lances.length > 5 && [...fans, ...lances].every((c) => all.every((hits) => hits(c, 0))),
    "every cannon and lance stops people, skiers and snowballs",
  );
  ok(
    fans.every((c) => all.every((hits) => hits(c, 2) && !hits(c, 4))),
    "a fan cannon is as high as it looks, and nothing is stopped 4 m up",
  );
  ok(
    lances.every((c) => all.every((hits) => hits(c, 4) && !hits(c, 8))),
    "a lance is higher",
  );
  ok(
    [...fans, ...lances].every((c) => w.q.climbShapes(c.x, c.z, 0.5, []) === 0),
    "nobody climbs onto one",
  );

  const fly = (c, up) => {
    const s = M.newState(c.x, c.z + 6, 12);
    Object.assign(s.player, { mode: "ski", grounded: false, yaw: 0, y: 100 + up, vx: 0, vy: 2, vz: -15 });
    const flat = {
      features: { venues: [], lifts: [], pistes: [], roads: [], spawns: [] },
      heightAt: () => 100,
      normalAt: (_x, _z, o) => Object.assign(o, { x: 0, y: 1, z: 0 }),
      pisteAt: () => null,
      isOnRoad: () => false,
      liftPath: () => null,
      collide: (p, r, feet) => {
        const real = { x: p.x, y: p.y - 100 + w.hf.heightAt(c.x, c.z), z: p.z };
        const hit = w.q.collide(real, r, feet === undefined ? undefined : feet - 100 + w.hf.heightAt(c.x, c.z));
        Object.assign(p, { x: real.x, z: real.z });
        return hit;
      },
    };
    const input = { forward: 0, right: 0, run: false, jump: false, jumpHeld: false, jumpCharge: false, jumpRelease: false, camYaw: 0 };
    for (let t = 0; t < 0.8; t += M.TICK) M.step(s, input, [], flat, M.TICK);
    return s.player;
  };
  const level = fans.find((c) =>
    [0, 3, 6].every(
      (d) => Math.abs(w.hf.heightAt(c.x, c.z + d) - w.hf.heightAt(c.x, c.z)) < 0.5 && Math.abs(w.hf.heightAt(c.x, c.z - d) - w.hf.heightAt(c.x, c.z)) < 0.5,
    ),
  );
  const over = fly(level, 3.5);
  const into = fly(level, 0.8);
  ok(over.mode === "ski" && over.z < level.z - 5, `a skier who jumps over a cannon flies on (${(level.z - over.z).toFixed(1)} m past it)`);
  ok(into.mode === "crashed" && into.z > level.z, "and one who is too low hits it");
}

{
  const q = (op, data) => M.questAllowed("cannon", { op, data });
  const good = [-120000, 34000, 10, 950, 2500];
  ok(q("mark", good) && q("mark", [0, 0, 1000, -20, 1500]) && !!M.validQuest("mark", "cannon", good), "the room takes a heap, growing or whole");
  ok(
    ![[], [0, 0], [0, 0, 1, 2, 0], [0, 0, 1, 9, 3], [0, 0, -1, 2, 3], [0, 0, 1, 2, 9999], [0, 0, 1, -5, 3], ["a", 0, 1, 2, 3], [...good, 1]].some((d) =>
      q("mark", d),
    ) && !q("done", good),
    "it takes nothing else, and only the room can take a heap away",
  );
}
{
  const t0 = 5e12;
  const mark = [1000, 2000, 0, 960, 2520];
  const keep = new M.HeapKeep();
  ok(keep.hear("a", mark, t0).relay, "a new heap is told to all");
  ok(!keep.hear("a", [1000, 2000, 60, 900, 2460], t0 + 60_000).relay, "the same heap told again is no news");
  ok(!keep.hear("b", [1010, 2000, 0, 960, 2520], t0 + 60_000).relay && keep.list.length === 1, "a cannon has one heap, the first");
  ok(keep.hear("b", [9000, 2000, 0, 960, 2520], t0 + 60_000).relay && keep.list.length === 2, "two players' heaps are both kept");
  ok(JSON.stringify(keep.joinMarks(t0 + 100_000)[0]) === "[1000,2000,100,860,2420]", "one who joins later hears how far it has come");
  const moved = keep.hear("a", [5000, 2000, 0, 960, 2520], t0 + 100_000);
  ok(moved.relay && JSON.stringify(moved.gone) === "[[1000,2000]]" && keep.list.length === 2, "a player's next heap takes the place of the last");
  const woken = new M.HeapKeep();
  woken.load(JSON.parse(JSON.stringify(keep.list)));
  ok(woken.joinMarks(t0 + 200_000).length === 2 && woken.joinMarks(t0 + 9e6).length === 0, "the room remembers them asleep, and forgets old ones");
  woken.load([{ who: 1 }, null, "x"]);
  ok(woken.list.length === 0, "a broken save is dropped");
  for (let i = 0; i < 30; i++) keep.hear(`p${i}`, [i * 1000 + 50_000, 0, 0, 960, 2520], t0 + 200_000);
  ok(keep.list.length === M.HEAP_ROOM_CAP, "there is a limit to them");
}
{
  const cannons = [0, 50, 100].map((x) => ({ x, z: 0, yaw: 0, sprays: false }));
  const t0 = 5e12;
  const player = (online = true) => {
    const p = { built: [], sent: [], adopted: [], online };
    p.share = new M.SharedHeaps({
      cannons,
      placeOf: (c) => ({ x: c.x, z: 9, dx: 0, dz: 1 }),
      build: (record) => {
        const s = { record, update: () => {}, dispose: () => p.built.splice(p.built.indexOf(s), 1) };
        p.built.push(s);
        return s;
      },
      adopt: (times) => p.adopted.push(times),
      send: (d) => p.online && !!p.sent.push(d),
    });
    return p;
  };
  const step = (p, mine, now, shared = true) => p.share.update(0.1, 700, 0, 0, mine, shared, now);
  const a = player();
  const b = player();
  const mine = M.newHeap(place, cannons[1], 23, t0);
  a.share.setMine(mine);
  step(a, mine, t0, false);
  ok(a.sent.length === 0, "a heap made offline is told to nobody");
  a.online = false;
  step(a, mine, t0);
  a.online = true;
  for (let i = 0; i < 30; i++) step(a, mine, t0 + 1000);
  ok(a.sent.length === 1 && M.validHeapMark("mark", a.sent[0]), "it is told once, also when the first try fails");
  b.share.hear(7, "mark", a.sent[0], t0 + 1000);
  const h2 = b.built[0]?.record;
  ok(h2 && ["made", "ready", "until"].every((k) => Math.abs(h2[k] - mine[k]) < 1100) && h2.cannon.x === 50, "a friend builds the same heap at the same time");
  ok(b.share.has(cannons[1]) && !b.share.has(cannons[0]), "that cannon is not offered as the frozen one");
  b.share.hear(8, "mark", [10000, 0, 0, 900, 2000], t0 + 1000);
  ok(b.built.length === 2, "two friends' heaps stand at once");
  b.share.hear(8, "mark", [10000, 0], t0 + 1000);
  ok(b.built.length === 2, "a player cannot take a heap away");
  b.share.hear(-1, "mark", [10000, 0], t0 + 1000);
  ok(b.built.length === 1, "the room can");
  b.share.hear(8, "mark", [77700, 0, 0, 900, 2000], t0 + 1000);
  b.share.hear(8, "mark", ["x", null], t0 + 1000);
  ok(b.built.length === 1, "a heap where no cannon stands is ignored");
  a.share.hear(-1, "mark", a.sent[0], t0 + 1000);
  ok(a.built.length === 0, "my own heap coming back is not built twice");
  ok(a.adopted.length === 1 && Math.abs(a.adopted[0].until - mine.until) < 1100, "the room's times for my cannon are taken over once it has heard of mine");
  const old = b.built[0];
  b.share.hear(7, "mark", M.heapMark({ x: 5000, z: 0, ...mine }, t0 + 9000), t0 + 9000);
  ok(b.built[0] === old, "the same news again builds nothing");
  b.share.work(cannons[0]);
  b.share.hear(8, "mark", [0, 0, 0, 900, 2000], t0 + 1000);
  ok(b.built.length === 1, "a heap at the cannon I am working on waits");
  b.share.work(null);
  ok(b.built.length === 2 && b.share.growing(cannons[0], t0 + 2000) && !b.share.growing(cannons[0], t0 + 901_500), "and stands when I am done");
  a.share.joined(false);
  a.share.hear(-1, "mark", [5000, 0, 0, 5, 50], t0 + 2000);
  ok(a.adopted.length === 1, "what a new room remembers does not count before it has heard of mine");
  step(a, mine, t0 + 2000);
  ok(a.sent.length === 1, "the room speaks first");
  for (let i = 0; i < 60; i++) step(a, mine, t0 + 5000);
  ok(a.sent.length === 2, "a new room is told again");
  step(b, null, t0 + 1e7);
  ok(b.built.length === 0, "a friend's heap goes when its time is up");
}

{
  const { Room, HeapKeep } = await loadRoom(`export { HeapKeep } from "./src/snowcannon/keep.ts";`);
  const q = questRoom(Room, { a: { id: 7, nick: "Aino", tok: "one", s: null } });
  const back = [];
  let saves = 0;
  Object.assign(q.room, { heaps: new HeapKeep(), saveHeaps: () => saves++, send: (_ws, m) => back.push(m) });
  const mark = [1000, 0, 0, 960, 2520];
  q.say("mark", "cannon", mark);
  ok(JSON.stringify(q.sent) === JSON.stringify([["Q", 7, "Aino", "mark", "cannon", mark]]) && saves === 1, "the room passes a heap on and saves it");
  q.say("mark", "cannon", mark);
  ok(q.sent.length === 1 && saves === 1 && !back.length, "told again, it does neither");
  q.c.a.tok = "two";
  q.say("mark", "cannon", mark);
  ok(
    q.sent.length === 1 && JSON.stringify(back) === JSON.stringify([["Q", -1, "", "mark", "cannon", mark]]),
    "the second maker at a cannon hears of the heap that stands there",
  );
  q.c.a.tok = "one";
  q.say("mark", "cannon", [7000, 0, 0, 960, 2520]);
  ok(
    JSON.stringify(q.sent[1]) === JSON.stringify(["Q", -1, "", "mark", "cannon", [1000, 0]]) && q.sent.length === 3,
    "a player's old heap is taken away for all",
  );
}

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
