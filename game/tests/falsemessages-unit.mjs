import assert from "node:assert/strict";
import { installBrowserStubs, installStorageStub } from "./helpers/browser.mjs";
import { buildArt } from "./helpers/art.mjs";
import { anything } from "./helpers/featureCtx.mjs";
import { questNet } from "./helpers/questNet.mjs";

installStorageStub();
installBrowserStubs();
const clock = 100_000;
performance.now = () => clock;

const out = await buildArt({
  contents: `
export { PeeGlue } from "./src/player/pee.ts";
export { CongaGlue } from "./src/player/conga.ts";
export { FootKnock } from "./src/props/footKnock.ts";
export { SnowballGlue } from "./src/snowball/index.ts";
export { modT } from "./src/snowball/proto.ts";
export { Sitters } from "./src/npc/sitters.ts";
export { initNpcSitSync } from "./src/player/npcSitSync.ts";
export { HeardLimit } from "./src/net/heard.ts";
export { ACTS, actOf } from "./src/social/index.ts";
export { propsRegistry } from "./src/world/props.ts";
export { propPhysicsRegistry } from "./src/world/propPhysics.ts";
export * as THREE from "three";`,
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
const at = (x, interior = "") => ({ cur: { x, y: 0, z: 0, interior } });
/** a glue without its scene, with only what the message under test touches */
const bare = (Glue, fields) => Object.assign(Object.create(Glue.prototype), fields);

{
  const pushed = [];
  const pee = bare(M.PeeGlue, { o: { push: (c) => pushed.push(c) }, contested: new Set(), myDone: { t: 5000, x: 0, z: 0, reach: 2 } });
  for (let i = 0; i < 10; i++) pee.contest({ id: 2, nick: "x", t: 5000 + i * 10, x: 0, z: 0, reach: 9 });
  assert.equal(pushed.length, 1, "one finish of mine is one contest with a player");
  pee.contest({ id: 3, nick: "y", t: 5000, x: 0, z: 0, reach: 1 });
  pee.myDone = { t: 60_000, x: 0, z: 0, reach: 2 };
  pee.contest({ id: 2, nick: "x", t: 60_000, x: 0, z: 0, reach: 9 });
  assert.equal(pushed.length, 3, "another player or another time is another contest");
}

{
  const toasts = [];
  const conga = bare(M.CongaGlue, {
    o: { net: { selfId: 1, remotes: { map: new Map([[2, at(0)]]) } }, getState: () => ({}), toast: (t) => toasts.push(t) },
    joinToasts: new M.HeardLimit(2, 60),
    mode: 1,
    run: 7,
    roster: [],
    heads: new Map(),
    pos: () => ({ x: 0, z: 0 }),
  });
  for (let i = 0; i < 10; i++) {
    conga.roster.length = 0;
    conga.receive(2, "x", "join", [1, 7]);
  }
  assert.equal(toasts.length, 2, "in and out of the line again does not fill the screen");
  assert.deepEqual(conga.roster, [2], "but they are in it");
}

{
  const knocked = [];
  M.propPhysicsRegistry.current = { knock: (k) => knocked.push(k.id), collapse: (id) => knocked.push(id) };
  M.propsRegistry.current = { knockables: () => [{ id: 0, x: 0, z: 0 }] };
  const map = new Map([
    [2, at(190)],
    [3, at(3000)],
  ]);
  const knock = bare(M.FootKnock, { o: { net: { remotes: { map } } }, stats: { remote: 0 } });
  knock.receive(3, [1, 0, 0, 50]);
  assert.deepEqual(knocked, [], "nobody knocks over things on the other side of the fell");
  knock.receive(2, [1, 0, 0, 50]);
  knock.receive(4, [1, 0, 0, 50]);
  assert.deepEqual(knocked, [0, 0], "who is near does, and who is not placed yet");
  M.propPhysicsRegistry.current = M.propsRegistry.current = null;
}

{
  const now = 5_000_000;
  const toasts = [];
  const remotes = { map: new Map(), list: [], serverNow: () => now };
  const snow = new M.SnowballGlue(
    anything({
      net: anything({ client: { isOnline: true }, selfId: 1, isMuted: () => false, remotes }),
      getState: () => ({ interior: null, player: { x: 0, y: 0, z: 0 } }),
      clockOffset: () => 0,
      world: anything({ features: { lifts: [], spawns: [], venues: [] } }),
      places: { square: [0, 0], sculptures: [], santa: [500, 500], hotels: [], torch: { base: [300, 300] } },
      scene: new M.THREE.Scene(),
      toast: (t) => toasts.push(t),
    }),
  );
  const { list } = snow.balls;
  const thrown = (from, t0) => {
    const before = list.length;
    snow.recvSnow(from, "prog", [1, 0, 100, 0, 0, 0, 0, M.modT(t0)]);
    return list.length - before;
  };
  assert.equal(thrown(2, now + 60_000) + thrown(2, now - 60_000), 0, "no snowball from another minute");
  for (let i = 0; i < 40; i++) thrown(2, now - i);
  assert.equal(list.length, 12, "nor a sky full of them from one player");
  assert.equal(thrown(3, now + 500), 1, "a clock half a second ahead is no lie");
  for (const b of list) b.done = true;
  assert.equal(thrown(2, now), 1, "balls that have landed do not count");
  assert.equal(thrown(3, now - 2000), 1, "somebody else's is seen, also when it comes late");

  list.length = 0;
  const hits = (local, lastThrow, by = 1) => {
    Object.assign(snow, { local, lastThrow });
    const before = snow.stats.recvHits;
    snow.recvSnow(2, "mark", [3, by, M.modT(now), 0, 0, 0, 0, 0]);
    return snow.stats.recvHits - before;
  };
  assert.equal(hits(60_000, -1e9) + hits(60_000, 30_000), 0, "who has thrown nothing lately has hit nobody");
  assert.equal(toasts.length, 0);
  assert.equal(hits(60_000, 50_000), 1, "a ball that is gone from the list still hit");
  assert.equal(toasts.length, 1);
  assert.equal(hits(3000, -1e9), 1, "so did one thrown before a reload");
  assert.equal(hits(60_000, -1e9, 9), 1, "somebody else's hit is no business of mine");
}

{
  const visit = { seat: "a", slot: 0, k: 7 };
  const seats = bare(M.Sitters, {
    list: [{ x: 0, z: 0, st: { visit, phase: 3 } }],
    sched: { received: 0 },
    cancelled: new Map(),
    vst: new Map(),
    nowW: 0,
    lastC: null,
  });
  const [hash, slot, k] = seats.cid(visit).split("|").map(Number);
  seats.onRemote([k, 0, hash, slot], () => true);
  assert.equal(seats.cancelled.size, 0, "a villager stays on the bench when somebody far away says otherwise");
  seats.onRemote([k, 0, hash, slot], () => false);
  assert.equal(seats.cancelled.size, 1, "and leaves when somebody near does");
}

{
  assert.equal(M.actOf("constructor"), undefined, "an invitation to what every object has is no activity");
  assert.equal(M.actOf("darts"), M.ACTS.darts);
}

{
  const map = new Map([
    [2, at(20)],
    [3, at(3000)],
  ]);
  const net = { ...questNet(), selfId: 1, client: { isOnline: true }, remotes: { map } };
  const heard = [];
  M.initNpcSitSync({ npcs: { sitters: { onRemote: (_d, away) => heard.push(away(0, 0)) } }, net, getState: () => ({}) });
  for (const id of [2, 3, 4]) net.hearQuest(id, "x", "mark", "npcsit", [1, 2, 3, 0]);
  assert.deepEqual(heard, [false, true, false], "only somebody known to be elsewhere is kept from chasing a villager off a bench");
}

console.log("falsemessages-unit: ok");
