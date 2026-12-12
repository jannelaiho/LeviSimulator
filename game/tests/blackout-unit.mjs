// Node unit checks for blackout recovery in src/sim/stats.ts: drinking venues only, stable seeded choices and a safe
import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: [`export { newState } from "./src/sim/state.ts";`, `export { BLACKOUT_FADE, stepBlackout } from "./src/sim/stats.ts";`].join("\n"),
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
const { newState, BLACKOUT_FADE, stepBlackout } = M;

let bad = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) bad++;
};
const venue = (id, kind, x) => ({ id, name: id, kind, x: x - 6, z: -x + 8, door: [x, -x] });
const drinking = [venue("bar", "bar", 10), venue("club", "club", 20), venue("restaurant", "restaurant", 30)];
const noDirection = venue("bar-no-direction", "bar", 80);
noDirection.x = noDirection.door[0];
noDirection.z = noDirection.door[1];
const other = [venue("hotel", "hotel", 40), venue("shop", "shop", 50), venue("rental", "rental", 60), venue("sauna", "sauna", 70), noDirection];
const world = (venues) => ({
  features: {
    lifts: [],
    pistes: [],
    buildings: [],
    roads: [],
    venues,
    spawns: [{ id: "village", name: "village", x: -100, z: 100 }],
  },
  heightAt: (x, z) => x / 10 - z / 20,
});
const wake = (seed, venues = [...other, ...drinking]) => {
  const s = newState(500, 600, seed);
  // dream: null = this blackout has already rolled no dream (src/sim/dream.ts), so the plain wake-up runs
  s.blackout = { t: 0, applied: false, dream: null };
  s.stats.intox = 95;
  stepBlackout(s, world(venues), BLACKOUT_FADE);
  return s;
};
const nearDrinkingDoor = (p) =>
  drinking.some((v) => {
    const dx = v.door[0] - v.x;
    const dz = v.door[1] - v.z;
    const distance = Math.hypot(dx, dz);
    return Math.abs(p.x - (v.door[0] + (dx / distance) * 3)) < 1e-9 && Math.abs(p.z - (v.door[1] + (dz / distance) * 3)) < 1e-9;
  });

for (let seed = 1; seed <= 32; seed++) {
  ok(nearDrinkingDoor(wake(seed).player), `seed ${seed} wakes by a drinking venue`);
}

const first = wake(12345);
const repeat = wake(12345);
ok(
  first.player.x === repeat.player.x && first.player.z === repeat.player.z && first.rng === repeat.rng,
  "the same seed chooses the same venue and advances the same RNG",
);
ok(first.player.y === world([]).heightAt(first.player.x, first.player.z), "the player is placed on world height");
ok(first.player.mode === "walk" && first.player.liftId === null && first.player.venueId === null, "the player wakes on foot outside");

const fallback = wake(7, other);
ok(
  fallback.player.x === -100 && fallback.player.z === 100,
  "without directed drinking venues the village spawn is used instead of a venue with no outward direction",
);

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
