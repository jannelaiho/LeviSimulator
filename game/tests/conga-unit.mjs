import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { build } from "./helpers/build.mjs";
import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();
const out = await build({
  stdin: {
    contents: `
export * from "./src/player/congaTrail.ts";
export * from "./src/player/lineHints.ts";
export { namesKey } from "./src/ui/touchTexts.ts";
export { makeLayout, makeCollider } from "./src/interiors/layout.ts";`,
    resolveDir: process.cwd(),
    loader: "ts",
  },
  define: { "import.meta.env": '{"DEV":false}' },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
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

for (const led of [0, 4]) {
  assert.match(M.congaHint(led, true, false), /<b>E<\/b> (stop|leave)/);
  assert.doesNotMatch(M.congaHint(led, false, false), /<b>E<\/b>/, "E is not named while it does something else");
  assert.match(M.congaHint(led, false, false), /<b>Esc<\/b> (stop|leave)/);
}
const touch = [M.congaHint(0, true, true), M.congaHint(5, false, true), ...[true, false].flatMap((h) => [0, 2].map((n) => M.shotSkiHint(h, n, true)))];
for (const t of touch) assert.ok(!M.namesKey(t.replace(/<[^>]*>/g, "")), `"${t}" names no key on touch`);
assert.match(M.shotSkiHint(false, 2, false), /join with <b>E<\/b> · <b>E<\/b> let go/);
console.log("PASS conga-unit");
