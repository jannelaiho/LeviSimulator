import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: `export { Skiers, victimLook } from "./src/npc/skiers.ts"; export { makeLook } from "./src/npc/look.ts"; export { Rng } from "./src/npc/rng.ts"; export { lookToWire, lookFromWire } from "./src/npcshare/wire.ts"; export { validNpcEntries, F, SKI_PATROL, SKI_AKJA } from "./src/net/protocol.ts"; export { weaponFromBits } from "./src/combat/weapons.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const noop = () => {};
globalThis.window = globalThis;
globalThis.document = { createElement: () => ({ style: {}, getContext: () => null }), addEventListener: noop, documentElement: { classList: { add: noop } } };
globalThis.localStorage = { getItem: () => null, setItem: noop };
globalThis.location = { search: "", href: "http://localhost/" };
globalThis.addEventListener = noop;
globalThis.matchMedia = () => ({ matches: false });
Object.defineProperty(globalThis, "navigator", { value: { userAgent: "node", maxTouchPoints: 0 }, configurable: true });
globalThis.screen = { width: 1920, height: 1080 };

const m = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`).catch((e) => {
  console.log(`FAIL load: ${String(e).slice(0, 300)}`);
  process.exit(1);
});

let failures = 0;
const check = (c, name) => {
  console.log(`${c ? "PASS" : "FAIL"} ${name}`);
  if (!c) failures++;
};

const world = { heightAt: () => 0, features: { pistes: [], lifts: [], spawns: [] } };
const ski = new m.Skiers(world, 7);
const [instructor, kid, patrol, rester, cruiser, fighter, walker] = ski.skiers;
for (const s of [instructor, kid, patrol, rester, cruiser, fighter, walker]) s.active = true;
fighter.patrol = true;
fighter.fight = { mode: "angry" };
walker.role = "instructor";
walker.out = 3;
instructor.role = "instructor";
instructor.v = 0;
kid.leader = instructor;
kid.role = "kid";
kid.v = 0.2;
patrol.patrol = true;
patrol.akja = true;
patrol.v = 0;
rester.v = 0.2;
cruiser.v = 5;
const sent = new Set();
ski.shareable((s) => sent.add(s));
check(sent.has(instructor) && sent.has(kid), "a ski class is shared, instructor and kids, even while it stands");
check(sent.has(patrol), "a ski patroller with a rescue sled is shared");
check(sent.has(cruiser) && !sent.has(rester), "a resting ordinary skier is still left out; a moving one is shared");
check(!sent.has(fighter) && !sent.has(walker), "a patroller in a fight and an instructor walking off the piste are not sent");

const look = m.makeLook(new m.Rng(42), "ski");
const wire = [];
m.lookToWire(look, wire);
const back = m.lookFromWire([0, 7, 0, 0, 0, 0, 0, 0, ...wire], 8);
const a = m.victimLook(look),
  b = m.victimLook(back);
check(
  a.jacket.getHex() === b.jacket.getHex() && a.pants.getHex() === b.pants.getHex() && a.hat.getHex() === b.hat.getHex() && a.scale === b.scale,
  "the hurt skier on the sled looks the same on the keeper and on a copy made from the wire look",
);
const other = m.victimLook(m.makeLook(new m.Rng(43), "ski"));
check(other.jacket.getHex() !== a.jacket.getHex() || other.pants.getHex() !== a.pants.getHex(), "different patrollers carry different hurt skiers");

const bits = m.F.grounded | m.F.hasSkis | m.SKI_PATROL | m.SKI_AKJA;
check(m.validNpcEntries(["l", [1, 7, 0, 0, 0, 0, 0, bits]], 1, () => true)?.[0][7] === bits, "the patrol and sled bits pass the room's entry check");
check(m.weaponFromBits(bits).id === null, "an older client reads no weapon from a patroller's bits");
for (const [k, v] of Object.entries(m.F)) check((v & (m.SKI_PATROL | m.SKI_AKJA)) === 0, `the patrol bits do not overlap F.${k}`);

if (failures) {
  console.log(`skiershare-unit: ${failures} failed`);
  process.exit(1);
}
console.log("skiershare-unit: all passed");
