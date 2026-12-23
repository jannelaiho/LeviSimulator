import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: [
      `export { newState } from "./src/sim/state.ts";`,
      `export { applyCommand } from "./src/sim/commands.ts";`,
      `export { CLUB_DOOR } from "./src/sim/clubs.ts";`,
      `export { BLACKOUT_AT } from "./src/sim/stats.ts";`,
    ].join("\n"),
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const { newState, applyCommand, CLUB_DOOR, BLACKOUT_AT } = await import(
  `data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`
);

let bad = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) bad++;
};

const NAMES = { techno: "Taiga", disco: "Disko", lodge: "Lodge" };
const interior = (id) => ({ id, name: id, greeting: "", door: { x: 0, z: 0, yaw: 0 }, spawn: { x: 0, z: 0, yaw: 0 }, seats: [], floorAt: () => 0 });
const arrive = (concept, intox) => {
  const venue = { id: `test-${concept}`, name: NAMES[concept], kind: "club", x: 0, z: 0, door: [0, 0] };
  const s = newState(0, 0, 7);
  s.time = 22 * 60;
  s.player.mode = "walk";
  s.stats.intox = intox;
  applyCommand(s, { type: "enter", venueId: venue.id }, { features: { venues: [venue] }, interior, heightAt: () => 0 });
  return { inside: s.player.mode === "inside", said: s.events.map((t) => t.text).join(" ") };
};

for (const [concept, door] of Object.entries(CLUB_DOOR)) {
  const drunk = arrive(concept, BLACKOUT_AT - 1);
  ok(!drunk.inside && drunk.said.startsWith("Bouncer at"), `the ${concept} club turns away a player who is about to pass out`);
  ok(arrive(concept, door.maxIntox).inside, `and lets in one at ${door.maxIntox}`);
}
ok(
  CLUB_DOOR.techno.maxIntox < CLUB_DOOR.disco.maxIntox && CLUB_DOOR.disco.maxIntox < CLUB_DOOR.lodge.maxIntox,
  "Taiga is the strictest, the ski lodge the kindest",
);

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
