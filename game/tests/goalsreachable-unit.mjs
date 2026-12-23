import { installStorageStub } from "./helpers/browser.mjs";
import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `export { AchEngine, freshChar } from "./src/achievements/engine.ts"; export { ACHIEVEMENTS } from "./src/achievements/catalogue.ts"; export { CONGA_NPC_MAX } from "./src/sim/conga.ts"; export { dateOf } from "./src/daily/clock.ts"; export { ForestLife } from "./src/npc/forestLife.ts"; export { TEMPLATES } from "./src/daily/templates.ts"; export { PROP_KIND } from "./src/drive/propKinds.ts"; export { npcKind } from "./src/drive/npcBridge.ts"; export { VEHICLES } from "./src/net/protocol.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
installStorageStub();
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
const { AchEngine, freshChar, ACHIEVEMENTS, CONGA_NPC_MAX, dateOf, ForestLife, TEMPLATES, PROP_KIND, npcKind, VEHICLES } = M;

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const goal = (id) => ACHIEVEMENTS.find((a) => a.id === id);
const engine = (c = freshChar()) => new AchEngine(c, { lifts: 1, venues: 1 });

ok(Math.max(...goal("conga").n) <= 1 + CONGA_NPC_MAX, "one player and the villagers can fill the longest conga");
const old = freshChar();
old.m.conga = 15;
old.got.conga = 2;
ok(
  engine(old)
    .evaluate()
    .some((g) => g.def.id === "conga" && g.tier === 2),
  "a saved line of 15 gets the longest conga when the game loads",
);

const photos = engine();
photos.feedStat({ k: "post", day: "2026-12-12", subject: "moose", moments: ["bear"] });
ok(photos.val("fg_animals") === 2, "a bear and a moose are kinds of animal");
photos.feedStat({ k: "post", day: "2026-12-12", subject: "moose", moments: ["bear"] });
ok(photos.val("fg_animals") === 2, "the same animals again are not new kinds");

const moose = (x, state = "browse") => ({ x, y: 0, z: 0, shown: true, state });
const hare = { x: 20, y: 0, z: 0, alt: 0, active: true, state: "sit", kind: "hare" };
const seen = (list, mirrors = [], drawn = []) =>
  ForestLife.prototype.animalInFrame.call({ frustum: { intersectsSphere: () => true }, cam: { x: 0, z: 0 }, drawn, deer: [], moose: { list, mirrors } }, 30);
ok(seen([moose(18)]) === "moose" && seen([], [moose(18)]) === "moose", "a moose of this player or a friend is in the picture");
ok(seen([moose(40)]) === null, "a moose far away is not");
ok(seen([moose(10, "killed")]) === null, "a dead moose is no animal photo");
ok(seen([moose(10, "killed")], [], [hare]) === "hare", "a dead moose does not hide the hare behind it");
ok(seen([moose(10)], [], [hare]) === "moose", "the nearest animal is the subject");

const hunter = engine();
hunter.report("hunt.moose", 200);
ok(hunter.val("hunt_legal") === 1, "a legal moose is a legal kill");

ok(dateOf(Date.UTC(2026, 11, 22, 22, 30)) === "2026-12-23", "a photo after midnight in Levi belongs to the new day");
ok(dateOf(Date.UTC(2027, 0, 5, 10, 0)) === "2027-01-05", "the date keeps its written form");

const NPC_TYPES = [0, 1, 2, 3, 4, 5, 6];
const NPC_STYLES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
const drivable = new Set([...Object.values(PROP_KIND), ...NPC_TYPES.flatMap((type) => NPC_STYLES.map((style) => npcKind(type, style)))]);
const vehicleGoals = [...TEMPLATES, ...ACHIEVEMENTS].flatMap((g) => [g.m].flat().flatMap((m) => (m.startsWith("v:") ? [[g.id, m.slice(2)]] : [])));
ok(vehicleGoals.length >= 8, `goals about a vehicle are found (${vehicleGoals.length})`);
for (const [id, kind] of vehicleGoals) ok(VEHICLES.includes(kind) && drivable.has(kind), `${id}: a player can get into a ${kind}`);

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
