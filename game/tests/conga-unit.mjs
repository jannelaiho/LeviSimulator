import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { buildArt } from "./helpers/art.mjs";
import { installBrowserStubs, installStorageStub } from "./helpers/browser.mjs";

installStorageStub();
installBrowserStubs();
const out = await buildArt({
  define: { "import.meta.env": '{"DEV":false}' },
  contents: `
export * from "./src/player/congaTrail.ts";
export * from "./src/player/lineHints.ts";
export { CongaGlue } from "./src/player/conga.ts";
export { TICK } from "./src/sim/index.ts";
export { namesKey } from "./src/ui/touchTexts.ts";
export { makeLayout, makeCollider } from "./src/interiors/layout.ts";`,
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
const PEOPLE = [0, 1, 2, 3, 4, 5].map((i) => M.GAP_P + i * M.GAP_NPC);
const line = (trail) =>
  PEOPLE.map((d) => {
    const at = [0, 0, 0, 0];
    return { fits: M.trailAt(trail, d, at), x: at[0], y: at[1], z: at[2], yaw: at[3] };
  });
const gaps = (leader, people) => [leader, ...people].slice(1).map((p, i) => Math.hypot(p.x - [leader, ...people][i].x, p.z - [leader, ...people][i].z));
const open = { collide: () => false, heightAt: () => 2 };

for (const yaw of [0, 1, -2.5]) {
  const leader = { x: 10, z: -4 };
  const trail = M.newTrail();
  M.trailReset(trail, leader.x, 2, leader.z, "", yaw, open);
  const people = line(trail);
  for (const g of gaps(leader, people)) assert.ok(g > 0.7 && g < 0.86, `a leader who has not moved has people ${g.toFixed(2)} m apart`);
  for (const p of people) {
    assert.ok((p.x - leader.x) * -Math.sin(yaw) + (p.z - leader.z) * -Math.cos(yaw) < -0.8, "they stand behind the leader's back");
    assert.ok(Math.cos(p.yaw - yaw) > 0.99 && p.y === 2, "and look the same way, on the ground");
  }
  let last = people;
  for (let m = 0.05; m < 9; m += 0.05) {
    M.trailFollow(trail, leader.x - Math.sin(yaw) * m, 2, leader.z - Math.cos(yaw) * m, "", yaw, { ground: () => open });
    const now = line(trail);
    now.forEach((p, i) => assert.ok(Math.hypot(p.x - last[i].x, p.z - last[i].z) < 0.2, "nobody jumps when the leader walks off"));
    last = now;
  }
}

{
  const trail = M.newTrail();
  M.trailReset(trail, 0, 0, 0, "", 0, open);
  for (let x = 0; x <= 0.5; x += 0.02) M.trailFollow(trail, x, 0, -x / 4, "", 1, { ground: () => open });
  for (const g of gaps({ x: 0.5, z: -0.125 }, line(trail)))
    assert.ok(g > 0.6 && g < 0.95, `a friend who brushes past the leader leaves no kink in the line (${g.toFixed(2)} m)`);
}

{
  const wall = { collide: (p, r) => p.z > 1 - r, heightAt: () => 0 };
  const trail = M.newTrail();
  M.trailReset(trail, 0, 0, 0, "", 0, wall);
  const people = line(trail);
  assert.ok(
    people.every((p) => p.fits && p.z <= 0.71),
    "with a wall behind the leader the line bends along it",
  );
  assert.ok(
    gaps({ x: 0, z: 0 }, people).every((g) => g > 0.55),
    "and nobody stands in another",
  );
  const shut = M.newTrail();
  M.trailReset(shut, 0, 0, 0, "", 0, { collide: () => true, heightAt: () => 0 });
  assert.ok(!line(shut)[0].fits, "where nothing fits, the trail says so");
}

{
  const { venues } = JSON.parse(readFileSync(new URL("../public/world/features.json", import.meta.url), "utf8"));
  let tried = 0;
  let short = 0;
  for (const { id, kind, name } of venues.filter((v) => v.kind === "bar" || v.kind === "club")) {
    const col = M.makeCollider(M.makeLayout({ id, kind, name, area: 0 }));
    for (const w of col.walk)
      for (let k = 0; k < 24; k++) {
        const x = w.x0 + ((k % 6) + 0.5) * ((w.x1 - w.x0) / 6);
        const z = w.z0 + (Math.floor(k / 6) + 0.5) * ((w.z1 - w.z0) / 4);
        if (col.collide({ x, z }, 0.3)) continue;
        const trail = M.newTrail();
        M.trailReset(trail, x, 0, z, id, k, { collide: (p, r) => col.collide(p, r), heightAt: col.floorAt });
        const [first, second] = line(trail);
        tried++;
        if (!second.fits) short++;
        if (first.fits) assert.ok(!col.collide({ x: first.x, z: first.z }, 0.2), `${id}: a friend who joins stands in the open`);
      }
  }
  assert.ok(tried > 300 && short / tried < 0.02, `a leader finds room for two behind them almost anywhere in a bar (${short} of ${tried} not)`);
}

for (const walked of [0, 0.5, 0.95, 1.1, 1.5, 2, 3, 60]) {
  let known = null;
  const world = { ground: () => known };
  const trail = M.newTrail();
  for (let m = 0; m < walked + 0.001; m += 0.05) M.trailFollow(trail, 0, 0, -m, "v3", 0, world);
  if (walked < 1) assert.ok(!line(trail)[0].fits, "a room this player has not loaded has no line yet");
  known = open;
  const z = trail.hz;
  M.trailFollow(trail, 0, 0, z, "v3", 0, world);
  const people = line(trail);
  assert.ok(
    people.every((p) => p.fits) && gaps({ x: 0, z }, people).every((g) => g > 0.7 && g < 0.96),
    `a friend who walks into it finds a whole line, also when the leader walked ${walked} m before`,
  );
}

const glue = (fields) => Object.assign(Object.create(M.CongaGlue.prototype), fields);
{
  const player = { mode: "walk", x: 0.5, y: 0, z: 3, yaw: 2, vx: 0, vz: 0 };
  const state = { player, interior: null };
  const trail = M.newTrail();
  M.trailReset(trail, 0, 0, 0, "", 0, open);
  const friend = glue({
    o: { getState: () => state },
    mode: 3,
    host: 1,
    myD: M.GAP_P,
    heads: new Map([[1, { trail }]]),
    tmp: [0, 0, 0, 0],
    offT: 0,
    lostT: 0,
  });
  friend.begin();
  const walk = (seconds, held) => {
    for (let t = 0; t < seconds; t += M.TICK) {
      const inp = { forward: 0, right: 0, camYaw: 0 };
      friend.steer(state, inp);
      if (!inp.forward) continue;
      player.yaw += Math.atan2(Math.sin(inp.camYaw - player.yaw), Math.cos(inp.camYaw - player.yaw)) * Math.min(1, 10 * M.TICK);
      if (held) continue;
      player.x -= Math.sin(inp.camYaw) * 3 * inp.speedMul * M.TICK;
      player.z -= Math.cos(inp.camYaw) * 3 * inp.speedMul * M.TICK;
    }
  };
  walk(0.3, true);
  assert.ok(!friend.squeezing, "a friend held back for a moment waits");
  walk(1, true);
  assert.ok(friend.squeezing, "one held back for longer goes past the bystander");
  walk(5, false);
  assert.ok(!friend.squeezing && Math.hypot(player.x, player.z - M.GAP_P) < 0.16, "until they are in their place");
  assert.ok(Math.cos(player.yaw) > 0.9, "where they face the leader's back");

  const guests = [{ d: M.GAP_P }, { d: 1.2, back: true }, { d: M.GAP_P + M.GAP_NPC }];
  const leader = glue({ inF: new Map(guests.map((g, i) => [i, g])) });
  leader.shuffleUp(0.1, M.GAP_P);
  assert.ok(guests[0].d > M.GAP_P && guests[0].d < M.GAP_P + 0.2, "guests move back bit by bit for a friend who joins");
  for (let i = 0; i < 20; i++) leader.shuffleUp(0.1, M.GAP_P);
  assert.ok(Math.abs(guests[0].d - 2 * M.GAP_P) < 0.01 && Math.abs(guests[2].d - 2 * M.GAP_P - M.GAP_NPC) < 0.01, "and leave no gap for one who went home");
}

for (const led of [0, 4]) {
  assert.match(M.congaHint(led, true, false), /<b>E<\/b> (stop|leave)/);
  assert.doesNotMatch(M.congaHint(led, false, false), /<b>E<\/b>/, "E is not named while it does something else");
  assert.match(M.congaHint(led, false, false), /<b>Esc<\/b> (stop|leave)/);
}
const touch = [M.congaHint(0, true, true), M.congaHint(5, false, true), ...[true, false].flatMap((h) => [0, 2].map((n) => M.shotSkiHint(h, n, true)))];
for (const t of touch) assert.ok(!M.namesKey(t.replace(/<[^>]*>/g, "")), `"${t}" names no key on touch`);
assert.match(M.shotSkiHint(false, 2, false), /join with <b>E<\/b> · <b>E<\/b> let go/);
console.log("PASS conga-unit");
