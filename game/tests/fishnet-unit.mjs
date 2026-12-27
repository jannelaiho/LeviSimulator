import { WORLD_DIR } from "./helpers/world.mjs";
import { installBrowserStubs, installStorageStub } from "./helpers/browser.mjs";
import { build } from "./helpers/build.mjs";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const root = new URL("..", import.meta.url).pathname;
const dir = mkdtempSync(join(tmpdir(), "levi-fishnet-"));
const outfile = join(dir, "bundle.mjs");
await build({
  stdin: {
    contents: [
      `export * from "./src/fishnet/rules.ts";`,
      `export * from "./src/fishnet/finds.ts";`,
      `export * from "./src/fishnet/place.ts";`,
      `export { drawShelf, findModel } from "./src/fishnet/models.ts";`,
      `export { GeoBag } from "./src/interiors/geo.ts";`,
      `export { cabinLayout, SHELF_AT } from "./src/cabins/layout.ts";`,
      `export { buildInterior } from "./src/interiors/build.ts";`,
      `export { makeCollider } from "./src/interiors/layout.ts";`,
      `export { Guests, roomId, decorMask, decorMessage } from "./src/cabins/guests.ts";`,
      `export { nextOnShelf, shelfTitle } from "./src/fishnet/shelf.ts";`,
      `export { tinLine, tinToWire } from "./src/newyeartin/kept.ts";`,
      `export { shapeOf } from "./src/newyeartin/cast.ts";`,
      `export { FISHNET_QID, validNetLift, validQuest } from "./src/net/protocol.ts";`,
      `export { heardLift, liftMessage } from "./src/fishnet/wire.ts";`,
      `export { ShownFinds } from "./src/fishnet/shownFinds.ts";`,
      `export { FISH_ORDER } from "./src/minigames/molkkyWire.ts";`,
      `export { iceField, lakeAt, thicknessAt } from "./src/sim/iceField.ts";`,
      `export { applyMinigameCommand, FISH } from "./src/sim/minigames.ts";`,
      `export { newState, serialize, deserialize } from "./src/sim/state.ts";`,
      `export { dayOf } from "./src/daily/clock.ts";`,
    ].join("\n"),
    resolveDir: root,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  outfile,
  write: true,
  logLevel: "silent",
  define: { "import.meta.env": '{"DEV":false}' },
});
installStorageStub();
const g = await import(pathToFileURL(outfile).href);
rmSync(dir, { recursive: true, force: true });

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const DAY = 20_000;
const fresh = (seed = 1) => {
  const s = g.newState();
  s.rng = seed;
  return s;
};
const set = (s, today) => g.applyFishnetCommand(s, { a: "set", today });
const pull = (s, today) => g.applyFishnetCommand(s, { a: "pull", today });
const phase = (s, today) => g.netPhase(s.fishnet, today);
const liftAll = (s, today) => {
  const items = [];
  while (["ready", "lifting"].includes(phase(s, today))) {
    pull(s, today);
    items.push(s.fishnet.last);
  }
  return items;
};

{
  const s = fresh();
  g.cleanFishnet(s);
  ok(!("fishnet" in s) && phase(s, DAY) === "none" && g.findsOf(s).length === 0, "a save that never used the net stays without the field");
  set(s, DAY);
  ok(phase(s, DAY) === "waiting", "a net set today is not ready today");
  pull(s, DAY);
  ok(s.fishnet.pulls === 0 && s.fishnet.set === DAY, "pulling early does nothing");
  set(s, DAY + 1);
  ok(s.fishnet.set === DAY, "a net in the water cannot be set again");
  ok(phase(s, DAY + 1) === "ready" && phase(s, DAY + 8) === "ready", "it is ready the next day and still there a week later");
}
{
  const before = Date.UTC(2026, 11, 22, 21, 59);
  const after = Date.UTC(2026, 11, 22, 22, 1);
  const s = fresh();
  set(s, g.dayOf(before));
  ok(phase(s, g.dayOf(before)) === "waiting" && phase(s, g.dayOf(after)) === "ready", "the day turns at midnight in Helsinki");
}
{
  const s = fresh();
  set(s, DAY + 400);
  ok(phase(s, DAY) === "ready", "a net set with the clock far ahead does not stay down for ever");
  set(s, DAY);
  const t = fresh();
  set(t, DAY + 1);
  ok(phase(t, DAY) === "waiting", "a clock a little ahead does not make it ready at once");
}
{
  const s = fresh(4);
  set(s, DAY);
  liftAll(s, DAY + 1);
  set(s, DAY + 1);
  const was = { ...s.fishnet, dry: 2 };
  s.fishnet.dry = 2;
  const back = g.deserialize(g.serialize(s));
  g.cleanFishnet(back);
  ok(phase(back, DAY + 1) === "waiting" && phase(back, DAY + 2) === "ready", "a waiting net survives closing the game");
  ok(
    ["set", "pulls", "lifted", "dry"].every((k) => back.fishnet[k] === was[k]) && back.fishnet.finds.join() === was.finds.join() && was.lifted === 1,
    "and so do the finds and the count of nets",
  );
}
{
  const s = fresh(5);
  set(s, DAY);
  pull(s, DAY + 1);
  ok(phase(s, DAY + 1) === "lifting" && s.fishnet.left.length >= 3, "the first pull leaves the rest in the net");
  const left = JSON.stringify(s.fishnet.left);
  const back = g.deserialize(g.serialize(s));
  g.cleanFishnet(back);
  ok(JSON.stringify(back.fishnet.left) === left && back.fishnet.pulls === 1, "a half-lifted net comes back from a save as it was");
  const total = back.fishnet.left.length;
  const rest = liftAll(back, DAY);
  ok(rest.length === total && phase(back, DAY + 1) === "none" && back.fishnet.lifted === 1, "it can be lifted to the end whatever the date, once");
  const { cooler } = back.minigames;
  pull(back, DAY + 1);
  ok(back.minigames.cooler.length === cooler.length && back.fishnet.pulls === total + 1, "an empty net gives nothing more");
}
{
  const s = fresh(9);
  let dry = 0;
  let worst = 0;
  let nets = 0;
  let fish = 0;
  let euros = 0;
  let inRange = true;
  let fewest = 99;
  let first = null;
  while (g.findsOf(s).length < g.NETTED.length && nets < 500) {
    set(s, DAY + nets);
    const items = liftAll(s, DAY + nets + 1);
    const finds = items.filter((i) => "find" in i);
    fewest = Math.min(fewest, items.length - finds.length);
    first ??= finds.length;
    dry = finds.length ? 0 : dry + 1;
    worst = Math.max(worst, dry);
    nets++;
    for (const i of items) {
      if (!("fish" in i)) continue;
      const d = g.FISH[i.fish.sp];
      inRange &&= i.fish.kg >= d.min && i.fish.kg <= d.max;
      fish++;
      euros += i.fish.kg * d.price;
    }
  }
  ok(first === 1, "the first net holds an odd find");
  ok(worst <= g.DRY_MAX, `never more than ${g.DRY_MAX} nets in a row without a find until all are found (worst ${worst})`);
  ok(new Set(g.findsOf(s)).size === g.NETTED.length && !g.findsOf(s).includes("photo"), `every find turns up once, after ${nets} nets`);
  ok(nets >= 20 && nets <= 60, "the collection takes weeks, not days or years");
  ok(fewest >= 3, `the poorest net held ${fewest} fish: a find never takes the place of one`);
  ok(inRange, "every fish has a weight its kind can have");
  ok(fish / nets >= 3 && fish / nets <= 7, `a net holds ${(fish / nets).toFixed(1)} fish on average`);
  ok(euros / nets > 20 && euros / nets < 90, `and sells for about €${Math.round(euros / nets)}`);
  set(s, DAY);
  ok(
    liftAll(s, DAY + 1).every((i) => "fish" in i),
    "a complete collection gets fish only",
  );
  ok(
    s.minigames.cooler.length <= 30 && Object.keys(s.minigames.best).length === 0 && s.minigames.caught === 0,
    "net fish fill the cooler but set no rod record",
  );
}
{
  const s = fresh(2);
  set(s, DAY);
  const fish = liftAll(s, DAY + 1).filter((i) => "fish" in i);
  ok(JSON.stringify(s.minigames.cooler) === JSON.stringify(fish.map((i) => i.fish)), "the cooler holds exactly the fish that came up");
  s.minigames.cooler = [{ sp: "kultaahven", kg: 2.6 }, ...Array.from({ length: 29 }, () => ({ sp: "ahven", kg: 0.1 }))];
  set(s, DAY + 1);
  liftAll(s, DAY + 2);
  ok(s.minigames.cooler.length === 30 && s.minigames.cooler[0].sp === "kultaahven", "a full cooler loses its cheapest fish, never the best");
}
{
  const s = fresh(2);
  set(s, DAY);
  liftAll(s, DAY + 1);
  const money = s.stats.money;
  g.applyMinigameCommand(s, { a: "sell", where: "hut" });
  ok(s.stats.money > money && s.minigames.cooler.length === 0 && !s.minigames.pilkki, "the catch sells without renting a rod");
}
{
  const s = fresh();
  g.applyFishnetCommand(s, { a: "returnRing" });
  ok(g.findsOf(s).length === 0, "no ring, no photo");
  g.fishnetOf(s).finds.push("ring");
  g.applyFishnetCommand(s, { a: "returnRing" });
  g.applyFishnetCommand(s, { a: "returnRing" });
  ok(g.findsOf(s).join() === "photo", "Pekka swaps his ring for the photo once");
  let ringAgain = false;
  for (let i = 0; i < 200; i++) {
    set(s, DAY + i);
    ringAgain ||= liftAll(s, DAY + i + 1).some((x) => x.find === "ring");
  }
  ok(!ringAgain && g.findsOf(s).length === g.NETTED.length, "and the ring never comes up again");
}
{
  for (const junk of [null, 5, "net", [], { v: 9, set: "x", left: "y", finds: 3, pulls: -1, lifted: Number.NaN, dry: null }]) {
    const s = fresh();
    s.fishnet = junk;
    g.cleanFishnet(s);
    set(s, DAY);
    ok(phase(s, DAY + 1) === "ready" && liftAll(s, DAY + 1).length > 0, `a broken net (${JSON.stringify(junk)}) is mended and works`);
  }
  const s = fresh();
  s.fishnet = {
    v: 1,
    set: DAY,
    left: [{ fish: { sp: "shark", kg: 3 } }, { find: "crown" }, { fish: { sp: "siika", kg: 1 } }, { fish: { sp: "constructor", kg: 1 } }, null],
    last: { find: "crown" },
    pulls: 4,
    lifted: 2,
    dry: 1,
    finds: ["boot", "boot", "crown", "ski"],
  };
  g.cleanFishnet(s);
  ok(s.fishnet.left.length === 1 && s.fishnet.last === null && s.fishnet.finds.join() === "boot,ski", "unknown things are left out and the rest is kept");
  ok(s.fishnet.set === DAY && s.fishnet.pulls === 4 && s.fishnet.lifted === 2 && s.fishnet.dry === 1, "the counts are kept");
  const again = g.deserialize(g.serialize(s));
  g.cleanFishnet(again);
  ok(again.fishnet.later.join() === "crown", "a find from a newer game stays in the save for it");
  again.fishnet.left = [{ find: "crown" }];
  g.cleanFishnet(again);
  ok(phase(again, DAY + 1) === "none", "a net with only things from a newer game left is empty, not new");
  ok(g.findsOf({ fishnet: { finds: "boot" } }).length === 0, "a broken list of finds reads as empty before it is mended");
}
{
  ok(
    g.FINDS.map((f) => f.id).join() === "boot,ladle,phone,roomkey,ring,bottle,skate,teeth,gnome,clock,bell,sign,accordion,ski,photo",
    "finds keep their order: saves and the wire refer to it, so only append",
  );
  const all = g.FINDS.map((f) => f.id);
  ok(g.findsFromMask(g.findsMask(all)).join() === all.join() && g.findsMask([]) === 0, "every find survives the wire mask");
  const G = new g.Guests();
  const room = g.roomId("cabin1", "abc123");
  G.invited(7, "Anna", room);
  const sent = g.validQuest("prog", "cabin", [room, g.decorMask(["bear"]), g.findsMask(["boot", "ski"])]);
  ok(g.findsFromMask(g.validQuest("prog", "cabin", [room, 0, g.findsMask(all)]).data[2]).join() === all.join(), "a full shelf fits the relay's number limit");
  ok(sent && G.decorFrom(7, sent.data[0], sent.data[1], false, sent.data[2]), "the server passes the finds on");
  ok(G.findsOf(room).join() === "boot,ski" && G.decorOf(room).join() === "bear", "a guest sees the host's finds and decorations");
  ok(!G.decorFrom(7, room, g.decorMask(["bear"]), false, g.findsMask(["boot", "ski"])), "the same again changes nothing");
  ok(G.decorFrom(7, room, g.decorMask(["bear"]), false, undefined) && G.findsOf(room).length === 0, "an older host sends no finds and the shelf is not there");
  for (const m of [-1, 1.5, "7", null, Number.NaN]) {
    G.decorFrom(7, room, 1, false, m);
    ok(G.findsOf(room).length === 0 && G.decorOf(room).length === 1, `a broken finds mask (${m}) does not spoil the decorations`);
  }
  G.decorFrom(7, room, 1, false, g.findsMask(["boot"]) + (1 << 20));
  ok(G.findsOf(room).join() === "boot", "finds from a newer game are left out, the known ones shown");
}
{
  const net = { x: 812.37, z: -1450.02 };
  const state = [81_300, 0, -145_100, 0, 0, 0, 0, 0, 0, 0, 0, ""];
  const passOn = (item) => {
    const m = g.liftMessage(item, net);
    const q = g.validQuest(m.op, m.qid, m.data);
    return q && g.validNetLift(q.op, q.data, state) ? q : null;
  };
  const beside = { x: net.x + 6, z: net.z };
  const heard = (item, me = beside, at = net) => {
    const q = passOn(item);
    return q && g.heardLift(q.op, q.data, at, me);
  };
  const same = (item) => JSON.stringify(heard(item)) === JSON.stringify(item);
  ok(
    g.FINDS.every((f) => same({ find: f.id })),
    "a friend sees every find that comes up",
  );
  ok(
    Object.keys(g.FISH).every((sp) => g.FISH_ORDER.includes(sp) && same({ fish: { sp, kg: 1.25 } })),
    "a friend sees every kind of fish with its weight",
  );
  const boot = { find: "boot" };
  ok(heard(boot, { x: net.x + 200, z: net.z }) === null, "a friend far away sees nothing");
  ok(heard(boot, beside, { x: net.x + 40, z: net.z }) === null, "a lift somewhere else is not shown at this net");
  const at = passOn(boot).data.slice(0, 2);
  for (const [op, data, why] of [
    ["mark", [...at, 63], "a find from a newer game"],
    ["done", [...at, 15, 900], "a fish from a newer game"],
    ["done", at, "a message with nothing in it"],
    ["mark", ["a", "b", "c"], "a message of words"],
    ["open", [...at, 0], "an unknown kind of message"],
  ])
    ok(g.heardLift(op, data, net, beside) === null, `${why} is left out`);
}
{
  const all = g.FINDS.map((f) => f.id);
  const bare = g.cabinLayout("cabin1", "Kelo cabin", []);
  const lay = g.cabinLayout("cabin1", "Kelo cabin", [], all);
  const has = (l) => l.props.some((p) => p.t === "findShelf");
  ok(!has(bare) && has(lay), "the shelf goes up with the first find");
  ok(
    lay.props
      .find((p) => p.t === "findShelf")
      .s.split(" ")
      .join() === all.join(),
    "and is given every find",
  );
  installBrowserStubs();
  const { root: room3d } = g.buildInterior({ ...lay, props: lay.props.filter((p) => p.t === "findShelf") });
  const { root: bare3d } = g.buildInterior({ ...bare, props: [] });
  const verts = (o) => {
    let n = 0;
    o.traverse((q) => (n += q.geometry?.attributes.position.count ?? 0));
    return n;
  };
  ok(verts(room3d) > verts(bare3d) + 2000, "the built room shows it");
  const c = g.makeCollider(lay);
  ok(!c.collide({ x: g.SHELF_AT.x, y: 0, z: g.SHELF_AT.z }, 0.25), "there is room to stand in front of it");
  ok(!c.collide({ x: lay.spawn.x, y: 0, z: lay.spawn.z }, 0.25), "and the way in stays free");
  const tris = (finds) => {
    const b = new g.GeoBag();
    g.drawShelf(b, finds);
    let n = 0;
    b.build({}).traverse((o) => (n += o.geometry ? (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3 : 0));
    return n;
  };
  const empty = tris([]);
  let last = empty;
  ok(
    g.NETTED.every((_, i) => {
      const n = tris(g.NETTED.slice(0, i + 1));
      const more = n > last;
      last = n;
      return more;
    }),
    "every find stands on the shelf",
  );
  ok(last < 9000, `a full shelf is ${last} triangles`);
  const withTin = (() => {
    const b = new g.GeoBag();
    g.drawShelf(b, g.NETTED, 4242);
    let n = 0;
    b.build({}).traverse((o) => (n += o.geometry ? (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3 : 0));
    return n;
  })();
  ok(withTin > last && withTin < last + 4400, `a kept New Year's tin stands on it too, for ${withTin - last} triangles`);
  const ys = (tin) => {
    const b = new g.GeoBag();
    g.drawShelf(b, [], tin);
    const out = [];
    b.build({}).traverse((o) => {
      const p = o.geometry?.attributes.position;
      for (let i = 0; p && i < p.count; i++) out.push(p.getY(i));
    });
    return out;
  };
  const footTop = Math.max(...ys(null)) + 0.016;
  const gaps = {};
  for (let seed = 0; seed < 400; seed++) {
    const gap = Math.min(...ys(seed).filter((y) => y > footTop + 1e-4)) - footTop;
    const shape = g.shapeOf(seed);
    gaps[shape] = Math.max(gaps[shape] ?? 0, gap);
  }
  const worst = Object.entries(gaps).sort((a, b) => b[1] - a[1])[0];
  ok(
    Object.keys(gaps).length === 11 && worst[1] < 0.012,
    `every shape of lump stands on its foot (the ${worst[0]} is furthest off, ${(worst[1] * 1000).toFixed(1)} mm)`,
  );
  const depths = (finds, tin, from) => {
    const b = new g.GeoBag();
    g.drawShelf(b, finds, tin);
    const out = [];
    b.build({}).traverse((o) => {
      const p = o.geometry?.attributes.position;
      for (let i = 0; p && i < p.count; i++) if (p.getY(i) > from) out.push(p.getZ(i));
    });
    return out;
  };
  const boardTop = Math.max(...ys(null));
  const skiAlone = Math.min(...depths(["ski"], null, boardTop + 1e-4));
  const moved = Math.max(...depths(["ski"], 0, boardTop + 1e-4)) - Math.max(...depths(["ski"], null, boardTop + 1e-4));
  const skiFront = skiAlone + moved;
  let deepest = -9;
  for (let seed = 0; seed < 400; seed++) deepest = Math.max(deepest, ...depths([], seed, footTop + 1e-4));
  ok(skiAlone < -0.03 && moved > 0.05 && skiFront + 0.075 < 0.12, "a ski that shares the board with a lump lies nearer the wall");
  ok(deepest < skiFront, `and no shape of lump reaches into it (${((skiFront - deepest) * 1000).toFixed(0)} mm to spare)`);
  const tinOnly = g.cabinLayout("cabin1", "Kelo cabin", [], [], false, 4243);
  ok(has(tinOnly) && tinOnly.props.find((p) => p.t === "findShelf").s === "tin4243", "the shelf goes up for a lump alone");
  ok(
    g.cabinLayout("cabin1", "Kelo cabin", [], ["boot"], false, 4243).props.find((p) => p.t === "findShelf").s === "boot tin4243",
    "and carries it beside the finds",
  );
  ok(
    verts(g.buildInterior({ ...tinOnly, props: tinOnly.props.filter((p) => p.t === "findShelf") }).root) > verts(bare3d) + 500,
    "the built room shows the lump",
  );
  ok(JSON.stringify(g.cabinLayout("cabin1", "Kelo cabin", [], all, false, 0)) === JSON.stringify(lay), "no lump leaves the room as it was");
  {
    const G = new g.Guests();
    const room = g.roomId("cabin1", "k3x9q2");
    G.invited(7, "Host", room);
    const relayed = g.validQuest("prog", "cabin", [room, 1, 1, 10_000_000]);
    ok(relayed?.data[3] === 10_000_000, "the largest lump fits the relay's number limit");
    ok(G.decorFrom(7, room, 1, false, 1, 4243) && G.tinOf(room) === 4243, "a guest sees the host's lump");
    ok(!G.decorFrom(7, room, 1, false, 1, 4243), "the same again changes nothing");
    ok(
      G.decorFrom(7, room, 1, false, 1) && G.tinOf(room) === 0 && G.findsOf(room).join() === "boot",
      "a host of an older version sends three things, and the shelf has no lump",
    );
    for (const odd of [-1, 0.5, "9", 1e9, null]) G.decorFrom(7, room, 1, false, 1, odd);
    ok(G.tinOf(room) === 0, "nothing odd is taken for a lump");
    ok(G.tinOf("cabin2:zzzzzz") === 0, "a room never heard of has none");
    const host = { tin: { v: 1, winter: 2026, seed: 4242 } };
    const told = g.decorMessage(room, 1, 1, g.tinToWire(host));
    ok(told.join() === `${room},1,1,4243` && g.validQuest("prog", "cabin", told) !== null, "a host with a lump tells four things");
    ok(G.decorFrom(7, ...told.slice(0, 2), false, ...told.slice(2)) && G.tinOf(room) === 4243, "which a guest takes as sent");
    ok(g.decorMessage(room, 1, 1, g.tinToWire({})).join() === `${room},1,1`, "and a host without one tells three, as before");
  }
  {
    const tin = { v: 1, winter: 2026, seed: 4242 };
    const shelfOf = (finds, kept) => ({ fishnet: { finds }, ...(kept ? { tin } : {}) });
    const walk = (s, n) => {
      const seen = [];
      let at = -1;
      for (let i = 0; i < n; i++) {
        const next = g.nextOnShelf(s, at);
        at = next.at;
        seen.push(next.thing.find ?? next.thing.line);
      }
      return seen;
    };
    ok(g.shelfTitle(shelfOf([], false)) === null && g.nextOnShelf(shelfOf([], false), -1) === null, "an empty shelf offers nothing");
    ok(g.shelfTitle({}) === null && g.nextOnShelf({}, -1) === null, "nor does a save from before the net");
    ok(g.shelfTitle(shelfOf([], true)) === "Look at your New Year's tin", "a lump alone is offered by its own name");
    ok(walk(shelfOf([], true), 2).join("|") === `${g.tinLine(tin)}|${g.tinLine(tin)}`, "and every look reads its fortune");
    ok(/^Look at the finds \(2 of \d+\)$/.test(g.shelfTitle(shelfOf(["gnome", "boot"], true))), "with finds the shelf keeps its name and its count of finds");
    ok(walk(shelfOf(["gnome", "boot"], true), 4).join("|") === `boot|gnome|${g.tinLine(tin)}|boot`, "the finds come first, then the lump, then round again");
    ok(walk(shelfOf(["gnome", "boot"], false), 3).join("|") === "boot|gnome|boot", "without a lump the finds go round as before");
    ok(g.nextOnShelf(shelfOf(["boot"], true), 7).at < 2, "a place left over from a fuller shelf does not run past the end");
  }
}
{
  const f = JSON.parse(readFileSync(`${WORLD_DIR}features.json`, "utf8"));
  const L = g.iceField(f).lakes.find((q) => q.camp);
  const hut = { x: L.camp.x + 9, z: L.camp.z };
  const taken = L.camp.holes.map(([x, z]) => ({ x, z }));
  const p = g.netPlace(f, hut, taken);
  ok(p && [p.near, p.far].every((q) => g.lakeAt(f, q.x, q.z) === L && g.thicknessAt(L, q.x, q.z).t >= 25), "both holes are on thick ice of the hut's lake");
  ok(p && Math.hypot(p.near.x - hut.x, p.near.z - hut.z) < 20, "near the hut");
  ok(p && taken.every((q) => Math.hypot(q.x - p.near.x, q.z - p.near.z) > 3), "and clear of the fishing holes");
  const line = (q, k) => ({ x: q.near.x + (q.far.x - q.near.x) * k, z: q.near.z + (q.far.z - q.near.z) * k });
  for (const k of [0, 0.5, 1]) {
    const seat = line(p, k);
    const moved = g.netPlace(f, hut, [...taken, seat]);
    const gap = Math.min(...[0, 0.25, 0.5, 0.75, 1].map((j) => Math.hypot(line(moved, j).x - seat.x, line(moved, j).z - seat.z)));
    ok(gap > 2.5, `a fisher sitting ${k * 100}% along the line moves the net (${gap.toFixed(1)} m clear)`);
  }
  ok(g.netPlace(f, { x: 1e6, z: 1e6 }, []) === null, "no lake, no net");
}

{
  const s = fresh();
  const line = (today) => g.netLine(g.serialize(s), today);
  ok(g.netLine(null, DAY) === null && g.netLine("broken", DAY) === null, "no save, or a broken one, says nothing in the menu");
  ok(line(DAY) === null, "a character without a net has no menu line");
  set(s, DAY);
  ok(line(DAY) === null, "a net set today has no menu line yet");
  ok(line(DAY + 1) === "Something is in your net" && line(DAY + 30) === line(DAY + 1), "a ready net has a menu line, however long it waits");
  pull(s, DAY + 1);
  ok(line(DAY + 1) === "Something is in your net", "a half-lifted net still has its menu line");
  liftAll(s, DAY + 1);
  ok(line(DAY + 1) === null, "an emptied net has no menu line");
}

{
  const gone = [];
  const finds = new g.ShownFinds((m) => gone.push(m));
  ok(finds.show(7, "boot") === 0, "a friend's find lies by the net");
  finds.update(4);
  ok(finds.show(8, "phone") === 1 && gone.length === 0, "another friend's find lies beside it");
  finds.update(4.9);
  ok(gone.length === 0, "both lie there");
  finds.update(0.2);
  ok(gone.join() === "boot", "the first goes when its nine seconds are up");
  ok(finds.show(9, "ring") === 0 && finds.show(8, "sock") === 1, "a free place is used again, and a friend's next find takes the place of the last");
  ok(gone.join() === "boot,phone", "the find it replaced is freed");
  for (let i = 20; i < 30; i++) ok(finds.show(i, `m${i}`) < 3, "a crowd's finds stay by the net");
  finds.dispose();
  ok(gone.length === 14 && new Set(gone).size === 14, "every find is freed once");
}

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
