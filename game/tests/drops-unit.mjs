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
      `export { WEAPON_IDS, GUN_IDS, GUNS, WEAPONS, weaponAt } from "./src/combat/weapons.ts";`,
      `export { STOLEN_MODELS } from "./src/sim/vehicle.ts";`,
      `export { SIPS } from "./src/sim/carry.ts";`,
      `export { POCKET, POCKET_IDS, POCKET_MAX } from "./src/loot/defs.ts";`,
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
// the glue in a bundle of its own, with a plain stand-in for its models (the real ones pull in the avatar and NPC
// graph, whose module cycles only settle in the game's own import order)
const stubModels = {
  name: "stub-models",
  setup(b) {
    b.onResolve({ filter: /^\.\/models$/ }, (a) => (a.importer.endsWith("glue.ts") ? { path: "models", namespace: "stub" } : undefined));
    b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({
      contents: `import { Group } from "three"; export const dropModel = (_t, patch = true) => Object.assign(new Group(), { userData: { patch } });`,
      resolveDir: new URL("..", import.meta.url).pathname,
    }));
  },
};
const glueOut = await build({
  plugins: [stubModels],
  stdin: {
    contents: [`export { DropGlue } from "./src/drops/glue.ts";`, `export { PerspectiveCamera, Scene } from "three";`].join("\n"),
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const GL = await import("data:text/javascript;base64," + Buffer.from(glueOut.outputFiles[0].text).toString("base64"));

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
  ok(M.STOLEN_MODELS.length === M.SKI_MODEL_N, `SKI_MODEL_N = the stolen makes (${M.STOLEN_MODELS.length})`);
  // a robbed pair's make is picked at random (src/crime/skirob.ts), not from its id: it must travel with it
  for (const [label, kind] of [
    ["Little Lumi kid's skis, 90 cm", "kids"],
    ["Atomik Redsterr GS race skis", "race"],
    ["Nitroo banana snowboard", "board"],
  ]) {
    const e = fresh(),
      f = fresh();
    e.stats.hasSkis = true;
    e.drive = { skis: { itemId: 900003, label, kind }, taken: [], chaser: null };
    const t = out1(e, "skis");
    M.applyDropCommand(f, { a: "in", thing: { code: t.code, a: t.a, b: t.b } });
    ok(
      f.drive.skis?.kind === kind && f.drive.skis.label === label && f.drive.skis.itemId === 900003,
      `robbed ${kind} skis stay ${kind} for the picker (${f.drive.skis?.label})`,
    );
  }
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
  T6.restore({ v: [1, 1, 1, 1, 9999, 0, 0, 0, 0, 1, 0, 0], k: [] });
  ok(T6.items.length === 0, "a restored item with a code off the list is dropped");
}

// ---------------------------------------------------------------- validation
{
  const m = ["m", 0, 5, M.CODE_GUN, 100, 0, -200, 4000, 12, 4];
  ok(!!M.validDrop(m), "a well-formed drop passes");
  ok(!M.validDrop(["m", 0, 5, M.CODE_GUN + 7, 100, 0, -200, 4000, 12, 4]), "an unknown gun is refused");
  ok(M.validDrop(["m", 0, 5, M.CODE_WEAPON + 3, 100, 0, -200, 4000, 0, 0])?.a === 1, "a weapon's wear comes up to 1 (the room clamps, not trusts)");
  const dr = M.validDrop(["m", 0, 5, M.CODE_DRINK, 100, 0, -200, 4000, 6, 4]);
  ok(dr?.a === 4 && dr.b === 4, "more sips than the glass holds come down to the glass");
  ok(!M.validDrop(["m", 0, 5, M.CODE_DRINK, 100, 0, -200, 4000, "6", 4]), "a sip count that is no number is refused");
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
  ok(/serverFx & FX_DROPS/.test(glue) && /const fx = \(w\.fx \?\? 0\) & FX_DROPS;\s*if \(fx\)/.test(glue), "the glue checks the server's bit before it sends");
  const room = readFileSync(new URL("../worker/room.ts", import.meta.url), "utf8");
  ok(
    /if \(!\(c\.a\.fx! & FX_DROPS\)\) return this\.strike/.test(room) && /o\.a\.fx! & FX_DROPS/.test(room),
    "the room only takes and sends drops with the bit",
  );
}

// ---------------------------------------------------------------- caps on what the room takes
{
  const off = [];
  for (let i = 1; i <= M.WEAPON_N; i++) if (!M.NO_WEAPON.includes(i) && M.WEAPON_DUR[i] !== M.WEAPONS[M.weaponAt(i)].dur) off.push(M.weaponAt(i));
  ok(off.length === 0, `WEAPON_DUR = each weapon's durability when new${off.length ? ` (not: ${off})` : ""}`);
  ok(
    M.GUN_IDS.every((g, i) => M.GUN_ROUNDS[i] === 3 * M.GUNS[g].box && M.GUN_MAG[i] === M.GUNS[g].mag),
    `a gun carries at most three boxes (${M.GUN_ROUNDS}) and a full magazine (${M.GUN_MAG})`,
  );
  ok(
    M.DROP_DRINKS.every((d, i) => M.DROP_SIPS[i] === M.SIPS[d]),
    "a drink holds at most its full glass of sips",
  );
  ok(
    M.POCKET_IDS.every((p, i) => M.POCKET_USES[i] === Math.max(1, M.POCKET[p].uses)) && M.POCKET_IDS[M.WALLET_INDEX] === "wallet",
    "pocket things carry at most their uses",
  );
  // a wallet never lies about: a modified client could mint one a second for a partner (money by the back door)
  ok(!M.dropCodeOk(M.CODE_POCKET + M.WALLET_INDEX), "a wallet is not on the list of things that can lie about");
  ok(!M.validDrop(["m", 0, 9, M.CODE_POCKET + M.WALLET_INDEX, 0, 0, 0, 0, 1, 3]), "the room refuses a dropped wallet");
  {
    const w = fresh();
    w.loot = {
      key: "",
      taken: [],
      pocket: [
        { id: "wallet", n: 1, owner: 2 },
        { id: "pulla", n: 1 },
      ],
    };
    ok(M.dropSource(w, "pocket:0") === null && "thing" in M.dropSource(w, "pocket:1"), "the wheel offers no drop for a wallet (the pulla, yes)");
    ok(M.canTake(w, { code: M.CODE_POCKET + M.WALLET_INDEX, a: 1, b: 0 }) !== null, "…and nobody picks one up");
  }
  const g = M.validDrop(["m", 0, 9, M.CODE_GUN, 0, 0, 0, 0, 400, 30]);
  ok(g?.a === 30 && g.b === 5, `a minted rifle with 400 rounds lands with 30, 5 loaded (${g?.a}, ${g?.b})`);
  const c = M.validDrop(["m", 0, 9, M.CODE_CIGS, 0, 0, 0, 0, 60, 0]);
  ok(c?.a === M.DROP_CIGS, `a pack of 60 lands with ${M.DROP_CIGS}`);
  const p = M.validDrop(["m", 0, 9, M.CODE_POCKET + 1, 0, 0, 0, 0, 9, 3]);
  ok(p?.a === 1 && p.b === 0, "a sausage with 9 bites and a stray number lands as one sausage");
  ok(M.validDrop(["m", 0, 9, M.CODE_SKIS, 0, 0, 0, 0, 5, 40])?.b === M.SKI_MODEL_N - 1, "a ski make off the list comes down to the list");
  // the honest client already sends within the caps, and keeps what does not go
  const s = fresh();
  s.crime = { weapon: null, ground: [], nextId: 1, guns: { rifle: 50 }, loaded: { rifle: 5 } };
  s.carry = { hand: null, cigs: 35, ground: [], nextId: 1 };
  const o = out1(s, "gun:rifle");
  ok(
    o.a === 30 && s.crime.guns.rifle === undefined && /20 spare rounds/.test(M.dropsOf(s).say),
    `a rifle with 50 rounds goes down with 30 and says so ("${M.dropsOf(s).say}")`,
  );
  const k = out1(s, "cigs");
  ok(k.a === M.DROP_CIGS && s.carry.cigs === 35 - M.DROP_CIGS, `35 cigarettes: a pack of ${k.a} goes down, ${s.carry.cigs} stay in the pocket`);
  ok(M.dataOk(o.code, o.a, o.b) && M.dataOk(k.code, k.a, k.b), "what the game sends passes the room's check unchanged");
}

// ---------------------------------------------------------------- waking up: the newest copy, live sockets only
{
  const d = (nonce) => ({ nonce, code: M.CODE_WEAPON + 3, x: 0, y: 0, z: 0, yaw: 0, a: 5, b: 0 });
  const T = new M.DropTable();
  const it = T.add(1, d(1), 10, "tokA").item;
  const stale = T.snapshot();
  T.grab(it[0], 0, 0, 20);
  const fresh2 = T.snapshot();
  ok(fresh2.v[0] > stale.v[0], `every change bumps the version (${stale.v[0]} -> ${fresh2.v[0]})`);
  const W = new M.DropTable();
  const h = W.wake([
    { id: 2, dp: stale },
    { id: 3, dp: fresh2 },
  ]);
  ok(h === 1 && W.items.length === 0, "two live copies: the newer wins (the picked-up item does not come back)");
  const W2 = new M.DropTable();
  W2.wake([
    { id: 3, dp: fresh2 },
    { id: 2, dp: stale },
  ]);
  ok(W2.items.length === 0, "…whatever order the sockets are listed in");
  const W3 = new M.DropTable();
  const h3 = W3.wake([
    { id: 0, dp: { v: [99, 5, ...stale.v.slice(2)], k: [] } },
    { id: 2, dp: fresh2 },
  ]);
  ok(h3 === 1 && W3.items.length === 0, "a replaced or reaped socket (id 0) never counts, even with a higher version");
  const W4 = new M.DropTable();
  ok(W4.wake([{ id: 0, dp: stale }, null]) === -1 && W4.items.length === 0, "only dead copies: an empty table");
  ok(JSON.stringify(W.vouch("tokA")) === "[1,1,1]" && W.vouch("tokB") === null, "what the room vouches for about a page token survives the wake-up");
  const room = readFileSync(new URL("../worker/room.ts", import.meta.url), "utf8");
  ok(
    (room.match(/serializeAttachment\(\{ \.\.\.o\.a, id: 0, dp: undefined \}\)/g) ?? []).length === 2,
    "the ghost and the reaped socket are saved without the table",
  );
  ok(/\["M", OP_NOGRAB, id\]/.test(room), "a grab from too far away (or not on foot) gets an answer");
  ok(/if \(!\(c\.a\.id > 0\)\) return;/.test(room), "a late message on a replaced socket is not handled (the room vouches for what it handled)");
  ok(/!this\.drops\.empty\) c\.a\.dp = this\.drops\.snapshot\(\)/.test(room), "the drop records are stashed even with nothing on the ground");
  ok(/this\.drops\.wake\(atts\)/.test(room) && !/a\?\.dp && !this\.dpHolder/.test(room), "the room restores through wake()");
}

// ---------------------------------------------------------------- the glue: late answers, lost lines, fading
{
  const sent = [];
  let sendOk = true;
  const net = {
    client: { isOnline: true, send: (m) => (sendOk ? (sent.push(m), true) : false) },
    serverFx: M.FX_DROPS,
    selfId: 7,
  };
  const camera = new GL.PerspectiveCamera(60, 16 / 9, 0.1, 500);
  camera.position.set(0, 1.6, 4);
  camera.lookAt(0, 0, 0);
  const commands = [];
  let saves = 0;
  const s = fresh();
  s.carry = { hand: null, cigs: 12, ground: [], nextId: 1 };
  const G = new GL.DropGlue({
    scene: new GL.Scene(),
    camera,
    world: { heightAt: () => 0, normalAt: (_x, _z, o) => o.set(0, 1, 0) },
    net,
    commands,
    getState: () => s,
    save: () => saves++,
  });
  const run = () => {
    for (const c of commands.splice(0)) if (c.type === "drops") M.applyDropCommand(s, c.cmd);
  };
  const tick = () => {
    G.update(0.3);
    run();
  };
  tick();
  const wire = (id, code = M.CODE_CIGS, a = 5) => ["M", 0, 0, id, 2, code, 0, 0, 0, 0, a, 0, 0];

  // (2) the room's answer after our wait ran out
  G.onWire(wire(41));
  const g41 = G.items.find((q) => q.id === 41);
  s.carry.cigs = 0;
  ok(G.grab(s, g41) === true && sent.at(-1)?.[1] === M.OP_GRAB, "E on it asks the room");
  g41.grabT = performance.now() - 6000;
  tick();
  ok(g41.grabT === 0, "no answer for 5 s: the wait is given up");
  G.onWire(["M", M.OP_GONE, 41, 7]);
  run();
  ok(s.carry.cigs === 5 && !G.items.includes(g41), "the room's late answer still hands it over (it does not vanish for everyone)");

  // (3) the line goes while a drop is on its way
  s.carry.cigs = 12;
  M.applyDropCommand(s, { a: "out", what: "cigs" });
  sendOk = false;
  tick();
  ok(s.carry.cigs === 12 && saves >= 1, "a drop that could not be sent comes straight back");
  sendOk = true;
  M.applyDropCommand(s, { a: "out", what: "cigs" });
  tick();
  ok(sent.at(-1)[1] === M.OP_DROP && s.carry.cigs === 0, "a sent drop has left the inventory");
  ok(M.deserialize(M.serialize(s)).carry.cigs === 0, "…and the save made then has it out (a reload cannot copy it)");
  net.client.isOnline = false;
  tick();
  ok(s.carry.cigs === 0, "the line goes: it waits (the room may have it)");
  net.client.isOnline = true;
  G.onWelcome({ fx: M.FX_DROPS, room: "sirkka" });
  run();

  // Back in a room after the line went with a drop on its way. Whatever happened, at most one copy exists: the
  // dropper's (given back), the room's (lying there) or a picker's. Given back only when the room vouches it never
  // took it; anything it cannot vouch for is lost.
  const TOK = "tok12345";
  const limbo = (label, room, want) => {
    s.carry.cigs = 12;
    commands.length = 0;
    M.applyDropCommand(s, { a: "out", what: "cigs" });
    tick();
    const m = sent.at(-1);
    net.client.isOnline = false;
    tick();
    net.client.isOnline = true;
    const r = room(M.validDrop(m));
    G.onWelcome({ fx: M.FX_DROPS, room: r.room ?? "sirkka", ...(r.dv ? { dv: r.dv } : {}) });
    // the next case's drop goes to the room this one ended in: start each from the same room
    if (r.room) G.onWelcome({ fx: M.FX_DROPS, room: "sirkka" });
    run();
    const back = s.carry.cigs === 12 ? 1 : 0;
    ok(back + r.elsewhere <= 1 && back === (want === "back" ? 1 : 0), `${label}: ${back ? "given back" : "not given back"}, ${r.elsewhere} elsewhere`);
  };
  const roomWith = () => {
    const T = new M.DropTable();
    T.note(TOK, 1, true); // this page dropped something here before: the room's record of it starts there
    return T;
  };
  limbo(
    "the room took it",
    (d) => {
      const T = roomWith();
      T.add(1, d, 0, TOK);
      return { dv: T.vouch(TOK), elsewhere: T.items.length };
    },
    "kept",
  );
  limbo(
    "it never reached the room (above what the room handled: it may still be on its way)",
    () => {
      const T = roomWith();
      return { dv: T.vouch(TOK), elsewhere: 0 };
    },
    "lost",
  );
  limbo(
    "the room refused it (the answer was lost)",
    (d) => {
      const T = roomWith();
      T.note(TOK, d.nonce, false);
      return { dv: T.vouch(TOK), elsewhere: 0 };
    },
    "back",
  );
  limbo(
    "taken, picked up by someone, then the room slept with an empty table",
    (d) => {
      const T = roomWith();
      const it = T.add(1, d, 0, TOK).item;
      T.grab(it[0], 0, 0, 10);
      const W = new M.DropTable();
      W.wake([{ id: 3, dp: T.snapshot() }]);
      return { dv: W.vouch(TOK), elsewhere: 1 };
    },
    "kept",
  );
  limbo(
    "taken, picked up, and the room lost its memory",
    (d) => {
      const T = roomWith();
      const it = T.add(1, d, 0, TOK).item;
      T.grab(it[0], 0, 0, 10);
      const W = new M.DropTable();
      return { dv: W.vouch(TOK), elsewhere: 1 };
    },
    "lost",
  );
  limbo(
    "taken, then many more drops from the page pushed it out of the record",
    (d) => {
      const T = roomWith();
      T.add(1, d, 0, TOK);
      for (let k = 1; k <= 12; k++) T.note(TOK, d.nonce + k, true);
      return { dv: T.vouch(TOK), elsewhere: 1 };
    },
    "lost",
  );
  limbo(
    "taken by one room, back in another",
    (d) => {
      const T = roomWith();
      T.add(1, d, 0, TOK);
      return { dv: new M.DropTable().vouch(TOK), elsewhere: 1 };
    },
    "lost",
  );
  limbo(
    "taken, back with a new page token (after a 4003)",
    (d) => {
      const T = roomWith();
      T.add(1, d, 0, TOK);
      return { dv: T.vouch("tokNEW99"), elsewhere: 1 };
    },
    "lost",
  );
  limbo(
    "taken from a page with no token",
    (d) => {
      const T = new M.DropTable();
      T.add(1, d, 0, undefined);
      return { dv: T.vouch(undefined), elsewhere: 1 };
    },
    "lost",
  );
  limbo(
    "taken by one room, back in a second room that has its own record for the page",
    (d) => {
      const T = roomWith();
      T.add(1, d, 0, TOK);
      const T2 = new M.DropTable();
      T2.note(TOK, 1, true);
      return { room: "sirkka-2", dv: T2.vouch(TOK), elsewhere: 1 };
    },
    "lost",
  );
  limbo(
    "refused by one room, back in a second room whose record has the same numbers",
    (d) => {
      const T2 = roomWith();
      T2.note(TOK, d.nonce, false);
      return { room: "sirkka-2", dv: T2.vouch(TOK), elsewhere: 0 };
    },
    "lost",
  );
  limbo("a garbled answer", () => ({ dv: ["x", 1], elsewhere: 0 }), "lost");
  limbo(
    "a nonce older than the room's record",
    (d) => {
      const T = new M.DropTable();
      T.note(TOK, d.nonce + 5, true);
      return { dv: T.vouch(TOK), elsewhere: 0 };
    },
    "lost",
  );

  // offline, or a room without the drops bit: nothing can be dropped, and nothing becomes a thing the save lost
  for (const [label, set, unset] of [
    ["offline", () => (net.client.isOnline = false), () => (net.client.isOnline = true)],
    ["a server without drops", () => (net.serverFx = 0), () => (net.serverFx = M.FX_DROPS)],
  ]) {
    set();
    tick();
    s.carry.cigs = 12;
    commands.length = 0;
    const before = G.items.length;
    ok(G.wheel.label(s, "cigs") === "can't drop", `${label}: the wheel says can't drop`);
    G.wheel.run("cigs");
    tick();
    ok(s.carry.cigs === 12 && commands.length === 0 && G.items.length === before && /keep/.test(G.prompt() ?? ""), `${label}: G keeps it ("${G.prompt()}")`);
    M.applyDropCommand(s, { a: "out", what: "cigs" });
    tick();
    ok(s.carry.cigs === 12 && G.items.length === before, `${label}: a drop already on its way out comes straight back, not onto the ground`);
    unset();
    tick();
  }
  ok(G.wheel.label(s, "cigs") === "drop it", "online again: drop it");

  // a grab the room will not hand over from there: answered, and the thing is there to try again
  G.onWire(wire(70));
  const g70 = G.items.find((q) => q.id === 70);
  s.carry.cigs = 0;
  G.grab(s, g70);
  ok(g70.grabT > 0, "asked for it");
  G.onWire(["M", M.OP_NOGRAB, 70]);
  ok(
    g70.grabT === 0 && G.debug().some((q) => q.id === 70) && /closer|Step/.test(G.prompt() ?? ""),
    `not from there: it stays, and the line says so ("${G.prompt()}")`,
  );
  G.onWire(["M", M.OP_GONE, 70, 3]);

  // (4) cleared away by the room: off the screen only out of sight
  commands.length = 0;
  G.onWire(wire(60));
  tick();
  const g60 = G.items.find((q) => q.id === 60);
  ok(!!g60?.obj, "a thing in front of the camera is drawn");
  G.onWire(["M", M.OP_GONE, 60, 0]);
  tick();
  ok(G.items.includes(g60) && !!g60.obj && !G.debug().some((q) => q.id === 60), "cleared away in plain view: still drawn, no longer there to pick up");
  let listed = 0;
  G.forEachDrop(() => listed++);
  ok(listed === G.items.filter((q) => !q.gone).length, "forEachDrop lists only what can be picked up");
  camera.position.set(0, 1.6, 400);
  camera.lookAt(0, 0, 800);
  tick();
  ok(!G.items.includes(g60), "…and gone once the camera looks away");
  camera.position.set(0, 1.6, 4);
  camera.lookAt(0, 0, 0);
  G.onWire(wire(61));
  tick();
  G.onWire(["M", M.OP_GONE, 61, 3]);
  ok(!G.items.some((q) => q.id === 61), "picked up by someone else: it goes with them");
  G.dispose();

  // low graphics: no pressed patch, and only the nearest few drawn
  const L = new GL.DropGlue({
    scene: new GL.Scene(),
    camera,
    world: { heightAt: () => 0, normalAt: (_x, _z, o) => o.set(0, 1, 0) },
    net,
    commands,
    getState: () => s,
    save: () => {},
    low: () => true,
  });
  s.player.x = 0;
  s.player.z = 0;
  for (let k = 0; k < 14; k++) L.onWire(["M", 0, 0, 200 + k, 2, M.CODE_CIGS, k * 200, 0, -k * 150, 0, 5, 0, 0]);
  L.onWire(["M", 0, 0, 299, 2, M.CODE_CIGS, 0, 0, -5000, 0, 5, 0, 0]);
  L.update(0.3);
  const drawn = L.items.filter((q) => q.obj);
  const far = Math.max(...drawn.map((q) => Math.hypot(q.x, q.z)));
  ok(
    drawn.length === 8 && L.items.filter((q) => !q.obj).every((q) => Math.hypot(q.x, q.z) >= far),
    `low graphics: the 8 nearest of 15 drawn (${drawn.length})`,
  );
  ok(
    drawn.every((q) => q.obj.userData.patch === false),
    "low graphics: no snow patch under them",
  );
  ok(!L.items.find((q) => q.id === 299).obj, "low graphics: nothing past 35 m");
  L.dispose();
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
