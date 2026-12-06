// Node unit checks for dropping things for anyone to pick up (src/drops): the wire codes agree with the game's
// data, what may and may not be dropped, a thing moves out of one state and into another exactly once (and stays
// on the ground when it does not fit), stolen skis stay stolen for whoever picks them up and dropping them does not
// lower a wanted level, a save made after a drop does not have the thing, the room's table hands an item to one
// grabber only, caps and lifetime, capability bits old and new both ways, and the pick-up never takes Hold E from a
// door's own hold.
//   node tests/drops-unit.mjs     Ends with "ALL OK" (exit 0) or "SOME FAILED" (exit 1).
// The modules import without extensions, so they are bundled in memory with esbuild (a vite dependency).
import { readFileSync } from "node:fs";
import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: [
      `export * from "./src/drops/proto.ts";`,
      `export { applyDropCommand, canTake, dropSource, dropsOf, thingName } from "./src/drops/sim.ts";`,
      `export { newState, serialize, deserialize } from "./src/sim/state.ts";`,
      `export { WEAPON_IDS, GUN_IDS } from "./src/combat/weapons.ts";`,
      `export { SIPS } from "./src/sim/carry.ts";`,
      `export { POCKET_IDS, POCKET_MAX } from "./src/loot/defs.ts";`,
      `export { confiscateStolenSkis, carriedOf } from "./src/sim/stolenSkis.ts";`,
      `export { addHeat, wantedStars } from "./src/sim/wanted.ts";`,
      `export { FX_LOOT, FX_DROPS, SERVER_FX, helloFx } from "./src/net/protocol.ts";`,
      `export { ActionKeys, registerAction, promptFor, PRIORITY } from "./src/player/actions.ts";`,
    ].join("\n"),
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

// ---------------------------------------------------------------- the wire codes agree with the game's data
ok(M.WEAPON_N === M.WEAPON_IDS.length, `WEAPON_N (${M.WEAPON_N}) = the weapon table (${M.WEAPON_IDS.length})`);
const never = M.NO_WEAPON.map((i) => M.WEAPON_IDS[i - 1]);
ok(JSON.stringify(never) === JSON.stringify(["snowball", "rifle", "shotgun", "flaregun", "pistol", "pebble"]), `never as a weapon: ${never.join(", ")}`);
ok(M.GUN_N === M.GUN_IDS.length, "GUN_N = the guns");
ok(JSON.stringify(M.DROP_DRINKS) === JSON.stringify(Object.keys(M.SIPS)), "DROP_DRINKS = the take-away drinks (SIPS), same order");
ok(M.POCKET_N === M.POCKET_IDS.length, "POCKET_N = the pocket things");
ok(
  M.dropCodeOk(M.CODE_WEAPON + 3) && !M.dropCodeOk(M.CODE_WEAPON + 8) && !M.dropCodeOk(M.CODE_WEAPON + 25),
  "codes: the shovel yes, the snowball and past the table no",
);
ok(!M.dropCodeOk(700) && !M.dropCodeOk(0) && !M.dropCodeOk("101") && !M.dropCodeOk(M.CODE_CIGS + 1), "codes: nothing outside the fixed list");

// ---------------------------------------------------------------- what may be dropped
const fresh = () => {
  const s = M.newState(0, 0, 4242);
  s.player.mode = "walk";
  s.stats.money = 500;
  return s;
};
const out1 = (s, what) => {
  M.applyDropCommand(s, { a: "out", what });
  const o = M.dropsOf(s).out.splice(0);
  return o[0] ?? null;
};
{
  const s = fresh();
  s.crime = { weapon: { id: "shovel", dur: 7 }, ground: [], nextId: 1, guns: { rifle: 9 }, loaded: { rifle: 3 } };
  s.carry = { hand: { item: "beer", sips: 3, total: 5 }, cigs: 12, ground: [], nextId: 1 };
  s.loot = { key: "", taken: [], pocket: [{ id: "thermos", n: 2 }] };
  ok("thing" in M.dropSource(s, "weapon"), "a held shovel may be dropped");
  ok("thing" in M.dropSource(s, "gun:rifle"), "an owned rifle may be dropped");
  ok("thing" in M.dropSource(s, "drink"), "a drink with sips left may be dropped");
  ok("thing" in M.dropSource(s, "cigs"), "the pack may be dropped");
  ok("thing" in M.dropSource(s, "pocket:0"), "a pocket thing may be dropped");
  ok("why" in M.dropSource(s, "money"), "money: never (hand it over in person)");
  s.stats.hasSkis = true;
  ok("why" in M.dropSource(s, "skis:own"), "own / rental skis: never");
  ok(M.dropSource(s, "phone") === null, "the phone has no drop route at all");
  s.carry.hand.sips = 0;
  ok(M.dropSource(s, "drink") === null, "an empty glass: no route (the old put-down handles it)");
  s.crime.weapon = { id: "snowball", dur: 1 };
  ok("why" in M.dropSource(s, "weapon"), "a snowball: refused");
  s.crime.weapon = { id: "shovel", dur: 7 };
  s.interior = { id: "bar1", x: 0, y: 0, z: 0, yaw: 0, seat: -1 };
  ok("why" in M.dropSource(s, "weapon"), "indoors: refused");
  s.interior = null;
  s.player.mode = "ski";
  s.player.speed = 8;
  ok("why" in M.dropSource(s, "weapon"), "skiing fast: refused");
}

// ---------------------------------------------------------------- one move, exactly once
{
  const a = fresh(),
    b = fresh();
  a.crime = { weapon: { id: "rifle", dur: 999 }, ground: [], nextId: 1, guns: { rifle: 9 }, loaded: { rifle: 3 } };
  const o = out1(a, "gun:rifle");
  ok(o && o.code === M.CODE_GUN && o.a === 9 && o.b === 3, `dropping the rifle puts it in the outbox with its rounds (${JSON.stringify(o)})`);
  ok(a.crime.guns.rifle === undefined && a.crime.weapon === null, "…and it is gone from the dropper (owned and drawn)");
  ok(Math.hypot(o.x - a.player.x, o.z - a.player.z) < 1.2, "…lying in front of the dropper");
  const save = M.deserialize(M.serialize(a));
  ok(save.crime.guns.rifle === undefined, "a save made after the drop does not have the rifle (no copy on reload)");
  const thing = { code: o.code, a: o.a, b: o.b };
  ok(M.canTake(b, thing) === null, "another player can take it");
  M.applyDropCommand(b, { a: "in", thing });
  ok(b.crime.guns.rifle === 9 && b.crime.loaded.rifle === 3, "…and gets the rifle with its 9 rounds, 3 loaded");
  ok(M.canTake(b, thing) !== null, "a second rifle is refused (already have one)");
  M.applyDropCommand(b, { a: "in", thing });
  const left = M.dropsOf(b).out.splice(0);
  ok(left.length === 1 && left[0].code === thing.code && b.crime.guns.rifle === 9, "one that no longer fits is not deleted: it stays at the feet");
  ok(/rifle/.test(M.dropsOf(b).say), `…and the prompt line says so ("${M.dropsOf(b).say}")`);
}
{
  const a = fresh(),
    b = fresh();
  a.carry = { hand: { item: "lonkero", sips: 2, total: 4 }, cigs: 0, ground: [], nextId: 1 };
  const o = out1(a, "drink");
  ok(a.carry.hand === null && o.a === 2 && o.b === 4, "a drink goes with its sips");
  b.crime = { weapon: { id: "shovel", dur: 5 }, ground: [], nextId: 1 };
  ok(M.canTake(b, o) !== null, "a hand holding a shovel cannot take a drink");
  b.crime.weapon = null;
  M.applyDropCommand(b, { a: "in", thing: o });
  ok(b.carry.hand.item === "lonkero" && b.carry.hand.sips === 2, "…an empty hand can");
  b.loot = {
    key: "",
    taken: [],
    pocket: [
      { id: "pulla", n: 1 },
      { id: "sausage", n: 1 },
    ],
  };
  ok(/full/.test(M.canTake(b, { code: M.CODE_POCKET, a: 2, b: 0 })), "full pockets: refused with a reason");
}

// ---------------------------------------------------------------- stolen stays stolen
{
  const a = fresh(),
    b = fresh();
  a.stats.hasSkis = true;
  a.drive = { skis: { itemId: 4711, label: "x", kind: "normal" }, taken: [4711], chaser: null };
  M.addHeat(a, 40, "ski theft");
  const heat = a.brawl.heat;
  const o = out1(a, "skis");
  ok(o && o.code === M.CODE_SKIS && o.a === 4711, "the stolen pair can be dropped");
  ok(a.brawl.heat === heat && a.drive.taken.includes(4711), "dropping it lowers no wanted level and returns nothing to its owner");
  M.applyDropCommand(b, { a: "in", thing: o });
  ok(b.stats.hasSkis && b.drive.skis?.itemId === 4711, "the picker wears them as the stolen pair");
  const line = M.confiscateStolenSkis(b);
  ok(!!line && !b.stats.hasSkis && !b.drive?.skis, "a booking takes them off the picker: still stolen");
  const c = fresh();
  c.stats.hasSkis = true;
  M.applyDropCommand(c, { a: "in", thing: o });
  ok(M.carriedOf(c)?.itemId === 4711 && !c.drive?.skis, "with their own pair, the picker carries them beside it (still stolen)");
  const d = fresh();
  d.stats.hasSkis = true;
  d.drive = { skis: { itemId: 9, label: "y", kind: "race" }, taken: [9], chaser: { x: 0, z: 0, t: 0, itemId: 9, shout: "" } };
  ok("why" in M.dropSource(d, "skis"), "with the owner chasing you, the pair cannot be dropped");
}

// ---------------------------------------------------------------- the room's table
{
  const T = new M.DropTable();
  const d = (nonce, x = 0, code = M.CODE_WEAPON + 3) => ({ nonce, code, x, y: 0, z: 0, yaw: 0, a: 5, b: 0 });
  const { item } = T.add(1, d(1), 1000);
  const g1 = T.grab(item[0], 50, 0, 1100),
    g2 = T.grab(item[0], 60, 0, 1100);
  ok(g1.ok && !g2.ok && g2.why === "gone", "two grabs at once: the first gets it, the second finds it gone");
  ok(T.items.length === 0, "…and it is off the table");
  const far = T.add(1, d(2), 2000).item;
  ok(!T.grab(far[0], 5000, 0, 2100).ok && T.items.length === 1, "a grab from too far away leaves it lying there");
  const T2 = new M.DropTable();
  for (let i = 0; i < M.DROP_PER_PLAYER; i++) T2.add(7, d(10 + i), 3000 + i);
  const r = T2.add(7, d(99), 4000);
  ok(r.removed.length === 1 && T2.items.length === M.DROP_PER_PLAYER, `a player's ${M.DROP_PER_PLAYER + 1}th drop clears their oldest`);
  const T3 = new M.DropTable();
  for (let i = 0; i < M.DROP_CAP; i++) T3.add(100 + i, d(i + 1), 5000 + i);
  const first = T3.items[0].id;
  const r3 = T3.add(999, d(500), 6000);
  ok(r3.removed[0] === first && T3.items.length === M.DROP_CAP, `the room keeps ${M.DROP_CAP}: the oldest goes`);
  const T4 = new M.DropTable();
  const old = T4.add(1, d(1), 0).item;
  ok(T4.sweep(M.DROP_HARD_MS - 1).length === 0, "an item lies about until its lifetime");
  ok(!T4.grab(old[0], 0, 0, M.DROP_HARD_MS + 1).ok, "…a grab after it finds it gone");
  ok(T4.sweep(M.DROP_HARD_MS + 1).length === 1 && T4.items.length === 0, "…and the room forgets it");
  ok(M.DROP_LIFE_MS < M.DROP_HARD_MS, "clients clear it away out of sight before the room forgets it");
  const T5 = new M.DropTable();
  T5.add(3, d(1, 120), 10);
  T5.add(4, d(2, 240), 20);
  const T6 = new M.DropTable();
  T6.restore(T5.snapshot());
  ok(JSON.stringify(T6.list(100)) === JSON.stringify(T5.list(100)) && T6.nextId === T5.nextId, "the table survives hibernation (snapshot / restore)");
  T6.restore([1, 1, 1, 9999, 0, 0, 0, 0, 1, 0, 0]);
  ok(T6.items.length === 0, "a restored item with a code off the list is dropped");
}

// ---------------------------------------------------------------- validation
{
  const m = ["m", 0, 5, M.CODE_GUN, 100, 0, -200, 4000, 12, 4];
  ok(!!M.validDrop(m), "a well-formed drop passes");
  ok(!M.validDrop(["m", 0, 5, M.CODE_GUN + 7, 100, 0, -200, 4000, 12, 4]), "an unknown gun is refused");
  ok(!M.validDrop(["m", 0, 5, M.CODE_WEAPON + 3, 100, 0, -200, 4000, 0, 0]), "a weapon worn to nothing is refused");
  ok(!M.validDrop(["m", 0, 5, M.CODE_DRINK, 100, 0, -200, 4000, 6, 4]), "more sips than the glass holds is refused");
  ok(!M.validDrop(["m", 0, 5, M.CODE_CIGS, 100.5, 0, -200, 4000, 3, 0]), "a fractional position is refused");
  ok(!M.validDrop(["m", 0, 0, M.CODE_CIGS, 100, 0, -200, 4000, 3, 0]), "no nonce is refused");
  ok(!M.validDrop([...m, 1]), "an extra field is refused");
}

// ---------------------------------------------------------------- old and new, both ways
{
  ok((M.helloFx(M.FX_LOOT) & M.FX_DROPS) === 0, "an old client (FX_LOOT only) is never sent dropped things");
  ok(M.helloFx(undefined) === 0 && M.helloFx("2") === 0, "a hello without bits: none");
  ok(M.helloFx(M.FX_LOOT | M.FX_DROPS | 64) === (M.FX_LOOT | M.FX_DROPS), "a new client keeps both bits, unknown bits are dropped");
  ok((M.SERVER_FX & M.FX_DROPS) !== 0, "this server announces FX_DROPS");
  const oldServer = { fx: M.FX_LOOT },
    olderServer = {};
  ok(!((oldServer.fx ?? 0) & M.FX_DROPS) && !((olderServer.fx ?? 0) & M.FX_DROPS), "a new client with an old server sends nothing (drops stay local)");
  const glue = readFileSync(new URL("../src/drops/glue.ts", import.meta.url), "utf8");
  ok(/serverFx & FX_DROPS/.test(glue) && /onWelcome[\s\S]*FX_DROPS\)\) return/.test(glue), "the glue checks the server's bit before it sends");
  const room = readFileSync(new URL("../worker/room.ts", import.meta.url), "utf8");
  ok(
    /if \(!\(c\.a\.fx! & FX_DROPS\)\) return this\.strike/.test(room) && /o\.a\.fx! & FX_DROPS/.test(room),
    "the room only takes and sends drops with the bit",
  );
}

// ---------------------------------------------------------------- the pick-up and Hold E
{
  const glue = readFileSync(new URL("../src/drops/glue.ts", import.meta.url), "utf8");
  ok(
    /PICK_PRIORITY = PRIORITY\.pickUp - 25/.test(glue) && /minor: true/.test(glue) && !/ambient: true/.test(glue),
    "the game's pick-up is minor (and not ambient)",
  );
  const s = { player: { x: 0, z: 0, yaw: 0, mode: "walk" }, interior: null, blackout: false };
  let t = 100;
  const prompt = () => {
    let l = "";
    for (let i = 0; i < 20; i++) l = promptAt((t += 0.05));
    return l.replace(/<[^>]+>/g, "");
  };
  const promptAt = (now) => M.promptFor("E", s, now);
  let doorHold = true;
  M.registerAction({
    id: "door",
    priority: M.PRIORITY.door,
    label: () => "Enter the bar",
    at: () => ({ x: 0, z: -1.5 }),
    hold: () => {},
    holdLabel: () => (doorHold ? "knock" : null),
  });
  M.registerAction({
    id: "drops:pick",
    priority: M.PRIORITY.pickUp - 25,
    minor: true,
    label: () => "Pick up a ski pole",
    at: () => ({ x: 0.3, z: -0.4 }),
    run: () => {},
  });
  const p1 = prompt();
  ok(/E: Enter the bar/.test(p1) && /Hold E: knock/.test(p1), `beside a door with its own hold, the door keeps E and Hold E ("${p1}")`);
  doorHold = false;
  const p2 = prompt();
  ok(/E: Enter the bar/.test(p2) && /Hold E: Pick up a ski pole/.test(p2), `beside a door without one, Hold E picks it up ("${p2}")`);
}

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
