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
      export { bannerFooting, bannerGeo, bannerHalf } from "./src/events/banner.ts";
      export { airStand, raceStands, slalomStand, standHeight, standYaw } from "./src/events/bannerStand.ts";
      export { DEER_SIZE, sleigh } from "./src/events/props.ts";
      export { RACE_DEER_M, RACE_SLEIGH_M, raceLane, raceWay } from "./src/events/raceRun.ts";
      export { RACE_BETS, RACE_END } from "./src/events/rules.ts";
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

const { places, world } = await readVillage();
const ground = (x, z) => world.heightAt(x, z);
const { field, slalom, kicker } = places;
const [start, finish] = M.raceStands(field);
const gate = M.slalomStand(slalom);
const air = M.airStand(kicker);

/** Metres past a banner and to its side. */
const seen = (stand, x, z) => ({
  on: (x - stand.x) * stand.dx + (z - stand.z) * stand.dz,
  side: (z - stand.z) * stand.dx - (x - stand.x) * stand.dz,
});
const POST_M = 0.07;
const room = (stand, side, wide) => M.bannerHalf(stand.use) - POST_M - Math.abs(side) - wide;

const reach = (geometry, axis, scale = 1) => {
  const p = geometry.getAttribute("position");
  const all = Array.from({ length: p.count }, (_, i) => (axis === "x" ? p.getX(i) : p.getZ(i)) * scale);
  return { min: Math.min(...all), max: Math.max(...all) };
};
const sleigh = M.sleigh();
const deer = installBeasts(M).reindeer.levels[0];
const wide = Math.max(reach(sleigh, "x").max, reach(deer, "x", M.DEER_SIZE).max);
const tail = M.RACE_SLEIGH_M - reach(sleigh, "z").max;

const length = Math.hypot(field.b[0] - field.a[0], field.b[1] - field.a[1]);
const line = seen(start, finish.x, finish.z).on;
const deers = [0, 1, 2, 3, 4, 5];
for (const [what, stand] of [
  ["start", start],
  ["finish", finish],
]) {
  const least = Math.min(...deers.map((i) => room(stand, M.raceLane(i), wide)));
  ok(
    least > 0.3 && Math.abs(seen(stand, ...field.b).side) < 0.01,
    `six reindeer run side by side between the posts of the race's ${what} (${least.toFixed(2)} m to spare)`,
  );
}
const halted = Math.min(...deers.map((i) => M.raceWay(i, 5, M.RACE_END, length))) + tail - line;
ok(halted > 0, `every sleigh halts wholly past the finish (${halted.toFixed(2)} m)`);
let wrong = 0;
for (let shift = 0; shift < 6; shift++) {
  for (const turn of [1, 5]) {
    const crossed = deers.map((rank) => {
      const i = (shift + rank * turn) % 6;
      let t = M.RACE_BETS;
      while (t < M.RACE_END && M.raceWay(i, rank, t, length) + M.RACE_DEER_M < line) t += 0.01;
      return t;
    });
    if (crossed.some((t, i) => i > 0 && t <= crossed[i - 1])) wrong++;
  }
}
ok(wrong === 0, "reindeer pass under the finish in the order of the result");

const SKIER_M = 0.5;
const last = slalom.gates.at(-1);
const before = seen(gate, last.x, last.z);
ok(before.on < -5 && Math.abs(before.side) < M.bannerHalf("slalom"), "the slalom's finish faces those who come from the last gate");
const [px, pz] = slalom.path.at(slalom.path.total - 0.5);
ok(room(gate, seen(gate, px, pz).side, SKIER_M) > 3, "the slalom's racers pass the middle of the finish");

const LINES = [-2.8, 0, 2.8];
const straight = LINES.map((side) => {
  const far = seen(air, kicker.lip[0], kicker.lip[1]).on * -1;
  return room(
    air,
    seen(air, kicker.lip[0] + kicker.dir[0] * far - kicker.dir[1] * side, kicker.lip[1] + kicker.dir[1] * far + kicker.dir[0] * side).side,
    SKIER_M,
  );
});
ok(
  Math.min(...straight) > 0.3,
  `players who fly straight from any start place pass between the Big Air posts (${Math.min(...straight).toFixed(2)} m to spare)`,
);
let nearest = Infinity;
for (let s = kicker.s + 30; s < kicker.s + 80; s += 0.25) {
  const [x, z] = kicker.path.at(s);
  const at = seen(air, x, z);
  if (Math.abs(at.on) < 1) nearest = Math.min(nearest, room(air, at.side, SKIER_M));
}
ok(nearest > 0.3 && nearest < Infinity, `so do the riders who follow the piste (${nearest.toFixed(2)} m to spare)`);

for (const stand of [start, finish, gate, air]) {
  const cloth = M.bannerGeo(stand.use).rotateY(M.standYaw(stand)).translate(stand.x, 0, stand.z).getAttribute("position");
  const all = Array.from({ length: cloth.count }, (_, i) => seen(stand, cloth.getX(i), cloth.getZ(i)));
  const along = Math.max(...all.map((p) => Math.abs(p.on))),
    across = Math.max(...all.map((p) => Math.abs(p.side)));
  ok(along < 0.1 && across > M.bannerHalf(stand.use), `the ${stand.use} banner as drawn hangs across the course (${across.toFixed(2)} m to each side)`);
}

const CLOTH_M = 3.05;
const TALL_M = 2.4;
for (const stand of [start, finish, gate, air]) {
  const half = M.bannerHalf(stand.use);
  const y = M.standHeight(stand, ground);
  const at = (side) => y - ground(stand.x - stand.dz * side, stand.z + stand.dx * side);
  const feet = [at(-half), at(half)];
  ok(
    Math.min(...feet) >= 0 && Math.max(...feet) < M.bannerFooting(stand.use),
    `the ${stand.use} posts reach the ground (${feet.map((f) => f.toFixed(2)).join(" and ")} m below the foot)`,
  );
  const lowest = Math.min(...Array.from({ length: 41 }, (_, i) => at((i / 20 - 1) * half))) + CLOTH_M;
  ok(lowest > TALL_M, `and its cloth hangs clear of heads (${lowest.toFixed(2)} m)`);
}

process.exit(bad ? 1 : 0);
