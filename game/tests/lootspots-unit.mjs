import { createHash } from "node:crypto";
import { installBrowserStubs } from "./helpers/browser.mjs";
import { buildWorld, bundleWorld } from "./helpers/world.mjs";

installBrowserStubs();
const M = await bundleWorld(`
export { FIXED_SPOTS, MAX_SPOTS, lootSpots, stock } from "./src/loot/spots.ts";
export { CAT } from "./src/loot/defs.ts";
export { heatSources } from "./src/world/heat.ts";
`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const PINNED = 129;
const PINNED_HASH = "401e529c79e7f28c";
const KNOWN_BLOCKED = [16, 24, 59, 60, 61, 71];
const hash = createHash("sha256")
  .update(JSON.stringify(M.FIXED_SPOTS.slice(0, PINNED).map((s) => [s.cat, s.x, s.z, s.yaw])))
  .digest("hex")
  .slice(0, 16);
ok(
  hash === PINNED_HASH,
  `the first ${PINNED} lines of places/levi/loot.json are as released (${hash}). A line's place in the file is the spot's number, which friends and saves use: ` +
    "changing, moving or removing one splits friends on two builds. Add new spots at the end",
);
ok(
  M.FIXED_SPOTS.length === PINNED,
  `the test pins every line of the list (${PINNED} of ${M.FIXED_SPOTS.length}). After adding spots at the end, raise PINNED, run this again and take the new hash`,
);
ok(M.FIXED_SPOTS.length <= M.MAX_SPOTS, `every spot fits in the message that lists the taken ones (${M.FIXED_SPOTS.length} of ${M.MAX_SPOTS})`);
ok(
  M.FIXED_SPOTS.every((s) => M.CAT[s.cat] && [s.x, s.z, s.yaw].every(Number.isFinite)),
  "every spot has a known kind and a place",
);

const { world } = buildWorld(M);
const spots = M.lootSpots(world);
const away = spots.map((s, i) => Math.hypot(s.x - M.FIXED_SPOTS[i].x, s.z - M.FIXED_SPOTS[i].z));
ok(
  spots.length === M.FIXED_SPOTS.length && spots.every((s, i) => s.i === i && s.cat === M.FIXED_SPOTS[i].cat && away[i] < 3.3),
  `every spot stands where its line says, give or take a step aside (${Math.max(...away).toFixed(1)} m at most)`,
);
const newlyBlocked = spots.filter((s) => s.dead && !KNOWN_BLOCKED.includes(s.i)).map((s) => `${s.i} ${s.cat} at ${Math.round(s.x)}, ${Math.round(s.z)}`);
ok(
  !newlyBlocked.length,
  `no more spots are built over than before (${newlyBlocked.join("; ") || "none"}). ` +
    "Nothing lies at a blocked spot: move what stands there, or accept it by adding the number to KNOWN_BLOCKED. Its line in loot.json stays",
);
ok(
  spots.every((s) => s.dead || (s.roof ? s.y > world.heightAt(s.x, s.z) + 2 : s.y >= world.heightAt(s.x, s.z))),
  "things lie on the ground, or up on a roof",
);

const STEPS = { half: 1.2, out: 2.1 };
const inSteps = spots.filter((s) =>
  world.doors.some((d) => {
    const dx = s.x - d.x,
      dz = s.z - d.z;
    const out = dx * d.nx + dz * d.nz + 0.4;
    return (
      !s.dead && !s.roof && !d.venue && (d.kind === "cabin" || d.kind === "house") && out > 0 && out < STEPS.out && Math.abs(dx * d.nz - dz * d.nx) < STEPS.half
    );
  }),
);
ok(!inSteps.length, `nothing lies inside the steps of a cabin (${inSteps.map((s) => s.i).join(", ") || "none"})`);

const baskets = M.heatSources().filter((h) => h.kind === "basket").length;
M.heatSources().length = 0;
const f = world.features;
const tidied = {
  ...world,
  features: { ...f, venues: f.venues.slice(1), lifts: f.lifts.slice(1), roads: f.roads.slice(1), buildings: f.buildings.slice(1), lakes: [] },
};
const after = M.lootSpots(tidied);
const items = (list) => JSON.stringify([1, 2, 3].flatMap((day) => list.map((s) => M.stock(s, 4242, day))));
ok(
  baskets > 0 && JSON.stringify(after) === JSON.stringify(spots) && items(after) === items(spots),
  `taking away all ${baskets} fire baskets and the first of everything else moves, renumbers and restocks nothing`,
);

const blocked = spots.find((s) => !s.dead && !s.roof && s.i > 20);
const wall = M.lootSpots({
  ...world,
  collide: (p, r, ...rest) => {
    if (Math.hypot(p.x - blocked.x, p.z - blocked.z) < 6) p.x += 1;
    else world.collide(p, r, ...rest);
  },
});
ok(
  wall[blocked.i].dead &&
    wall.every((s, i) => i === blocked.i || Math.hypot(s.x - blocked.x, s.z - blocked.z) < 8 || JSON.stringify(s) === JSON.stringify(spots[i])),
  "a spot that is built over goes empty and keeps its number, and the others stay",
);

const bare = M.lootSpots(world, []);
ok(bare.length > 60 && bare.every((s, i) => s.i === i), `a place without a list still gets spots (${bare.length})`);

process.exit(bad ? 1 : 0);
