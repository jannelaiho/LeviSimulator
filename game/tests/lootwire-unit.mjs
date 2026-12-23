import { build } from "./helpers/build.mjs";
import { anything, loadFeature } from "./helpers/featureCtx.mjs";

const out = await build({
  stdin: {
    contents: `export * from "./src/combat/weapons.ts"; export * from "./src/net/protocol.ts"; export { applyLootCommand } from "./src/loot/sim.ts"; export { newState } from "./src/sim/state.ts"; export { CAT, LOOT_WIRE, LOOT_WEAPON_IDS } from "./src/loot/defs.ts"; export { disposeLootGeometries } from "./src/loot/models.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
const { WEAPON_IDS, LOOT_WEAPON_IDS, LOOT_WIRE, LOOT_ALIAS, LOOT_N, WEAPON_MAX, WEAPON_FULL_MAX, LAMP_BIT, LOOT_EXT_MASK, FLAGS_MAX, disposeLootGeometries } =
  M;
const { weaponToBits, weaponFromBits, weaponIndex, weaponWireIndex, weaponAt, weaponWire, weaponFull, lootFlagsSafe, validState } = M;

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const BASE = WEAPON_IDS.slice(0, WEAPON_MAX);
ok(BASE.length === 14 && BASE[13] === "pistol", "old range: 14 weapons, pistol last");
ok(LOOT_WEAPON_IDS.length === LOOT_N && WEAPON_FULL_MAX === WEAPON_MAX + LOOT_N, "new range: LOOT_N found weapons after the pistol");
ok(
  LOOT_WEAPON_IDS.every((id, i) => weaponIndex(LOOT_WIRE[id]) === LOOT_ALIAS[i]),
  "protocol LOOT_ALIAS agrees with loot/defs LOOT_WIRE",
);

let oldOk = true;
for (const id of BASE) {
  const b = weaponToBits(id, false);
  if (b >>> 25 !== 0 || ((b >>> 16) & 15) !== weaponIndex(id) || weaponFromBits(b).id !== id || weaponWire(weaponIndex(id)) !== weaponIndex(id)) oldOk = false;
}
ok(oldOk, "old range: bits 16..19 = index, no ext bits, round trip, weaponWire is identity");
ok(weaponFromBits(0).id === null && weaponToBits(null, false) === 0, "empty-handed = 0");

let newOk = true;
for (const [i, id] of LOOT_WEAPON_IDS.entries()) {
  const b = weaponToBits(id, false);
  const full = weaponIndex(id);
  if (full !== WEAPON_MAX + 1 + i || ((b >>> 16) & 15) !== weaponWireIndex(id) || ((b >>> 25) & 15) !== i + 1) newOk = false;
  if (weaponFromBits(b).id !== id || weaponAt(full) !== id || weaponWire(full) !== LOOT_ALIAS[i]) newOk = false;
  if (lootFlagsSafe(b) !== b) newOk = false;
}
ok(newOk, "new range: look-alike + extension, round trip, server sanity keeps it");
ok(weaponFromBits(weaponToBits("pan", false)).id === "pan", "frying pan comes back as the frying pan");
ok(weaponFromBits(weaponToBits("mug", true)).throwing, "throw bit survives with a found throwable");

// old client reading new flags: it only looks at bits 16..19 -> the look-alike
const panBits = weaponToBits("pan", false);
ok(WEAPON_IDS[((panBits >>> 16) & 15) - 1] === "shovel", "old client sees the frying pan as a shovel (look-alike)");
// new client with an old server / ext stripped: the look-alike (as today)
ok(weaponFromBits(panBits & ~LOOT_EXT_MASK).id === "shovel", "extension stripped -> look-alike");
const forged = (weaponIndex("shovel") << 16) | (3 << 25);
ok(lootFlagsSafe(forged) === weaponIndex("shovel") << 16, "server drops an extension that disagrees with the look-alike");
ok(weaponFromBits(forged).id === "shovel", "client ignores a disagreeing extension");
ok(lootFlagsSafe((1 << 16) | (12 << 25)) === 1 << 16, "server drops an out-of-range extension");
ok(weaponFromBits(15 << 16).id === null, "base value 15 (old pistol slot past the table) is nothing");
ok(LAMP_BIT === 1 << 29 && FLAGS_MAX >= (LAMP_BIT | LOOT_EXT_MASK | 0xffffff), "headlamp bit + extension inside FLAGS_MAX");
ok(lootFlagsSafe(panBits | LAMP_BIT) === (panBits | LAMP_BIT), "headlamp bit kept");
ok(weaponFromBits(LAMP_BIT).id === null, "headlamp alone is no weapon");
const pan = weaponIndex("pan"),
  shovel = weaponIndex("shovel");
ok(weaponFull(shovel, pan) === pan, "X with the extension -> the frying pan");
ok(weaponFull(shovel, undefined) === shovel, "X from an old server (no 8th element) -> the look-alike");
ok(weaponFull(weaponIndex("bottle"), pan) === weaponIndex("bottle"), "X extension that disagrees -> the look-alike");
ok(weaponFull(shovel, 99) === shovel && weaponFull(shovel, "x") === shovel && weaponFull(shovel, 1.5) === shovel, "X junk extension ignored");
ok(weaponWire(weaponIndex("pebble")) === weaponIndex("snowball"), "T code for a pebble -> snowball for old clients");
ok(weaponWire(0) === 0 && weaponWire(99) === 0, "weaponWire edge values");
const row = (f) => [0, 0, 0, 0, 0, 0, 0, f, 0, 0, 0, ""];
ok(validState(row(panBits | LAMP_BIT))?.[7] === (panBits | LAMP_BIT), "server validState keeps pan + headlamp");
ok(validState(row(forged))?.[7] === weaponIndex("shovel") << 16, "server validState drops a forged extension");
ok(validState(row(0x7fffffff))?.[7] <= FLAGS_MAX, "server validState clamps flags to FLAGS_MAX");

const gunKinds = M.GUN_IDS;
for (const id of gunKinds) {
  const down = weaponToBits(id, false);
  const up = weaponToBits(id, false, true);
  ok(!weaponFromBits(down).aiming && weaponFromBits(up).aiming && weaponFromBits(up).id === id, `a friend reads whether the ${id} is aimed`);
  ok(validState(row(up))?.[7] === up && up <= 0x1ffffff, `today's server and the oldest one pass an aimed ${id} on`);
  ok(!weaponFromBits(up).throwing && !M.WEAPONS[id].throwable, `an aimed ${id} is never a throw, which is how an older client reads the bit`);
}
ok(weaponToBits("shovel", false, true) === weaponToBits("shovel", false), "only a gun is aimed");
ok(!weaponFromBits(weaponToBits("bottle", true)).aiming && !weaponFromBits(M.THROW_BIT).aiming, "a thrown bottle and a bit without a gun are not aiming");
for (const id of gunKinds) {
  const categories = Object.entries(M.CAT).filter(([, cat]) => cat.items.some(([kind]) => kind === id));
  ok(categories.length > 0, `${id} can be found in world loot`);
}
const gunCategories = gunKinds.map((id) => Object.values(M.CAT).filter((cat) => cat.items.some(([kind]) => kind === id)).length);
ok(
  gunCategories.every((n) => n >= 1),
  "every gun has at least one stocked category",
);

let disposed = 0;
const geometry = {
  dispose() {
    disposed++;
  },
};
disposeLootGeometries({
  traverse(fn) {
    fn({ isMesh: true, geometry });
    fn({ isMesh: true, geometry });
  },
});
ok(disposed === 1, "hidden loot models release unique GPU geometries once");

for (const id of gunKinds) {
  const s = M.newState(0, 0, 4242);
  M.applyLootCommand(s, { a: "gun", id }, {});
  ok(s.crime.guns[id] !== undefined && s.crime.guns[id] > 0, `picking up a found ${id} adds it and ammunition`);
}

{
  const s = M.newState(0, 0, 1);
  const take = (id, left) => M.applyLootCommand(s, { a: "pocket", id, left }, {});
  take("thermos");
  M.applyLootCommand(s, { a: "use", i: 0 }, {});
  const left = s.loot.pocket[0].n;
  M.applyLootCommand(s, { a: "remove", i: 0 }, {});
  take("thermos", left);
  ok(left === 1 && s.loot.pocket[0].n === 1, "a thermos left with one cup is picked up with one cup");
  M.applyLootCommand(s, { a: "remove", i: 0 }, {});
  take("thermos", 99);
  take("firecrackers", 0);
  ok(s.loot.pocket[0].n === 2 && s.loot.pocket[1].n === 3, "a message from a friend never gives more than a full item, and an old one gives a full item");
}
{
  const { M: L } = await loadFeature(`export { LootGlue } from "./src/loot/index.ts";`);
  const state = {
    player: { x: 0, y: 0, z: 0, yaw: 0 },
    loot: {
      pocket: [
        { id: "thermos", n: 1 },
        { id: "pulla", n: 1 },
      ],
      taken: [],
    },
  };
  const commands = [];
  const glue = new L.LootGlue(anything({ getState: () => state, commands: { push: (c) => commands.push(c.cmd) }, toast: () => {} }));
  const sent = [];
  glue.relay.event = (...a) => sent.push(a);
  glue.pick(state, { k: "drop", d: { who: 7, gid: 1, kind: "firecrackers", extra: 2, x: 0, y: 0, z: 0, t: 0 } });
  ok(
    glue.drops.some((d) => d.kind === "thermos" && d.extra === 1),
    "a thermos swapped out lies there with the cup it has left",
  );
  ok(
    commands.some((c) => c.a === "pocket" && c.id === "firecrackers" && c.left === 2),
    "a dropped item is picked up with the uses it has left",
  );
}
{
  const { M: L } = await loadFeature(`export { LootGlue } from "./src/loot/index.ts";`);
  let inHand = true;
  const state = { player: { x: 0, y: 0, z: 0, yaw: 0 }, crime: { ground: [{ id: 5, w: "pan", x: 1, y: 0, z: 1, dur: 3 }] } };
  const glue = new L.LootGlue(anything({ getState: () => state, crime: anything({ stillInHand: () => inHand }), net: anything({ selfId: 1 }) }));
  const sent = [];
  glue.relay.event = (kind) => sent.push(kind);
  glue.syncGround(state);
  ok(sent.length === 0, "friends are not told of a weapon on the ground while it is still in the hand");
  inHand = false;
  glue.syncGround(state);
  glue.syncGround(state);
  ok(sent.join() === "2", "and once when it lies there");
}
{
  const { M: L } = await loadFeature(`export { LootGlue } from "./src/loot/index.ts";`);
  const client = { isOnline: true, room: "sirkka" };
  let shift = 600;
  const state = { time: 720, player: { x: 0, y: 0, z: 0, yaw: 0 }, loot: { key: "", pocket: [], taken: [] } };
  const make = () =>
    new L.LootGlue(
      anything({
        getState: () => state,
        commands: { push: (c) => M.applyLootCommand(state, c.cmd, {}) },
        dayShift: () => shift,
        net: anything({ client }),
        toast: () => {},
      }),
    );
  const look = (glue) => (glue.restock(state), glue.takenList(state).join());
  let glue = make();
  look(glue);
  glue.cmd({ a: "taken", key: glue.key(), idx: [3] });
  client.isOnline = false;
  ok(look(glue) === "3", "an item taken stays taken while the connection is lost");
  glue.cmd({ a: "taken", key: glue.key(), idx: [4] });
  client.isOnline = true;
  ok(look(glue) === "3,4", "and with the friends again, with what was taken meanwhile");
  client.isOnline = false;
  shift = 0;
  glue = make();
  ok(look(glue) === "", "the first moments of a reload, before the room answers, have another stock");
  client.isOnline = true;
  shift = 600;
  ok(look(glue) === "3,4", "which does not make the room's items come back");
  client.isOnline = false;
  shift = 0;
  glue = make();
  look(glue);
  glue.cmd({ a: "taken", key: glue.key(), idx: [7] });
  ok(look(glue) === "7", "an item picked up before the room answers is taken");
  client.isOnline = true;
  shift = 600;
  ok(look(glue) === "3,4", "and what was taken in the room before the reload stays taken");
  glue.cmd({ a: "taken", key: glue.key(), idx: [5] });
  ok(look(glue) === "3,4,5", "also after the next item");
  client.isOnline = false;
  shift = 0;
  ok(look(glue) === "7", "and the one from before the room answered does not come back alone either");
  for (const room of ["yllas", "ruka"]) glue.cmd({ a: "taken", key: `${room}:600`, idx: [9] });
  client.isOnline = true;
  shift = 600;
  ok(look(glue) === "3,4,5", "visits to other rooms do not bring the first room's items back");
  for (let day = 0; day < 9; day++) glue.cmd({ a: "taken", key: `ruka:${day}`, idx: [9] });
  ok(state.loot.before.length === 4, "the save keeps only the last few lists");
  shift = 601;
  ok(look(glue) === "", "the next day has new items");
}
console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
