import assert from "node:assert/strict";
import { buildArt } from "./helpers/art.mjs";
import { questNet } from "./helpers/questNet.mjs";

let clock = 100_000;
performance.now = () => clock;

const out = await buildArt({
  contents: `
export * from "./src/net/heard.ts";
export { LootNet } from "./src/loot/net.ts";
export { GiveNet } from "./src/social/give.ts";
export { PlayerGive } from "./src/social/players.ts";`,
});
const { senderNear, senderAway, senderInRoom, HeardLimit, LootNet, GiveNet, PlayerGive } = await import(
  `data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`
);

{
  const map = new Map([
    [1, { cur: { x: 0, z: 0, interior: "" } }],
    [2, { cur: { x: 0, z: 0, interior: "bar" } }],
    [3, { cur: null }],
    [
      4,
      {
        cur: { x: 900, z: 0 },
        samples: [
          { x: 900, z: 0 },
          { x: 5, z: 0 },
        ],
      },
    ],
  ]);
  const near = [1, 2, 3, 4, 5].map((id) => senderNear(map, id, 0, 0, 10));
  const rooms = [senderInRoom(map, 2, "bar"), senderInRoom(map, 2, "pub"), senderInRoom(map, 1, ""), senderInRoom(map, 3, undefined)];
  assert.deepEqual(rooms, [true, false, false, false], "outdoors nobody shares a room with me, whether their place is known or not");
  assert.deepEqual(near, [true, false, false, true, false], "near means outdoors, known, and at the newest place heard");
  const away = [1, 2, 3, 4, 5].map((id) => senderAway(map, id, 0, 0, 10));
  assert.ok(senderAway(new Map([[1, { cur: { x: 50, z: 0, interior: "" } }]]), 1, 0, 0, 10), "who is seen elsewhere outdoors is");
  assert.deepEqual(away, [false, false, false, false, false], "nobody near, indoors or not placed yet is away");
}

{
  const l = new HeardLimit(2, 10);
  assert.deepEqual([l.ok(1, 0), l.ok(1, 1), l.ok(1, 2), l.ok(2, 2), l.ok(1, 10.5)], [true, true, false, true, true], "each sender has their own allowance");
}

{
  const net = { ...questNet(), selfId: 1, client: { isOnline: true }, sendQuest: () => true, remotes: { map: new Map() } };
  net.remotes.map.set(2, { cur: { x: 0, z: 0, interior: "" } });
  net.remotes.map.set(3, { cur: { x: 800, z: 0, interior: "" } });
  const loot = new LootNet(net);
  const taken = [];
  const events = [];
  loot.spotAt = (i) => (i < 9 ? { x: i, z: 0 } : undefined);
  loot.onTaken = (_d, _r, idx) => taken.push(...idx);
  loot.onEvent = (_f, kind) => events.push(kind);
  const says = (id, op, data) => net.hearQuest(id, "x", op, "loot", data);
  says(3, "mark", [1, 1, 0, 1, 2]);
  says(3, "prog", [1, 0, 80000, 100]);
  says(3, "roster", [1, 1, 0x7fffff, 0, 0, 0, 0, 0]);
  assert.deepEqual([taken, events], [[], []], "a stranger far away empties no spots and throws no firecrackers here");
  says(2, "mark", [1, 1, 4, 400]);
  says(2, "prog", [1, 0, 80000, 100]);
  assert.deepEqual([taken, events], [[4], [1]], "who is there does");
  loot.flush(1, 1);
  says(3, "roster", [1, 1, 1, 0, 0, 0, 0, 0]);
  assert.deepEqual(taken, [4, 0], "a newcomer believes the answers to their question");
  clock += 60_000;
  says(3, "roster", [1, 1, 2, 0, 0, 0, 0, 0]);
  assert.deepEqual(taken, [4, 0], "but not later");
}

{
  let near = false;
  const g = new GiveNet({ send: () => true, selfId: () => 1, getState: () => ({}), toast: () => {}, near: () => near });
  const offers = (item) => (g.receive(5, "Mallory", "open", "give", [1, 5, "drink", item, 1, 3, 4]), g.pendingLabel());
  assert.equal(offers("beer"), null, "nobody hands me a drink from across the map");
  near = true;
  assert.equal(offers("constructor"), null, "nor one that does not exist");
  assert.ok(offers("beer"), "a friend at arm's length does");
}

{
  const state = { player: { x: 0, z: 0 }, interior: null };
  const sent = [];
  let mute;
  const net = {
    ...questNet(),
    selfId: 1,
    client: { isOnline: true },
    sendQuest: (op, _qid, data) => !!sent.push([op, data[0]]),
    remotes: { map: new Map() },
    onMute: (f) => (mute = f),
  };
  const { give } = new PlayerGive({ net, getState: () => state, toast: () => {}, commands: [], choice: {} });
  const offered = (cur, heard = cur) => {
    give.inc = null;
    net.remotes.map.set(5, { id: 5, nick: "Friend", cur, samples: heard ? [heard] : [] });
    net.hearQuest(5, "Friend", "open", "give", [1, 5, "drink", "beer", 1, 3, 4]);
    return !!give.pendingLabel();
  };
  const outdoors = [offered({ x: 5, z: 0, interior: "" }), offered({ x: 50, z: 0, interior: "" }), offered({ x: 1, z: 0, interior: "bar" }), offered(null)];
  assert.deepEqual(outdoors, [true, false, false, false], "a hand-over needs a giver beside me in the same place");
  const far = { x: 50, z: 0, interior: "" };
  const inBar = { x: 4, z: 3, interior: "bar" };
  assert.ok(offered(far, { x: 1, z: 0, interior: "" }), "a giver who came while my page stood still is beside me, though still drawn far off");
  assert.ok(!offered(far, inBar), "one heard in a room I am not in is not");
  state.interior = { id: "bar", x: 3, z: 3 };
  assert.ok(offered(far, inBar), "a giver who has just come in to me is beside me too");
  assert.deepEqual([offered({ x: 4, z: 3, interior: "bar" }), offered({ x: 4, z: 3, interior: "pub" })], [true, false], "indoors too");
  offered({ x: 4, z: 3, interior: "bar" });
  sent.length = 0;
  mute(7, true);
  mute(5, false);
  assert.ok(give.pendingLabel() && !sent.length, "muting somebody else, or unmuting the giver, leaves the offer");
  mute(5, true);
  assert.deepEqual([give.pendingLabel(), sent], [null, [["leave", 5]]], "muting the giver declines what they hold out");
}
{
  let t = 0;
  const said = { 1: [], 2: [] };
  const queue = [];
  const player = (id, state) =>
    new GiveNet({
      send: (op, _qid, data) => !!queue.push([id, op, data]),
      selfId: () => id,
      getState: () => state,
      toast: (text) => said[id].push(text),
      now: () => t,
    });
  const giver = { time: 0, stats: { money: 50, fun: 0 } };
  const taker = { time: 0, stats: { money: 0, fun: 0 } };
  const players = { 1: player(1, giver), 2: player(2, taker) };
  const deliver = () => {
    for (let m = queue.shift(); m; m = queue.shift()) players[3 - m[0]].receive(m[0], `P${m[0]}`, m[1], "give", m[2]);
  };
  assert.ok(players[1].offer(2, "P2", { kind: "eur", n: 10 }));
  const { oid } = players[1].out;
  t = 11;
  players[1].update();
  deliver();
  assert.ok(players[2].accept(), "a page that slept past the offer still shows it");
  deliver();
  assert.equal(said[2].at(-1), "Too slow: P1 kept it.", "and is told at once that it is over");
  assert.deepEqual([players[2].inc, giver.stats.money, taker.stats.money], [null, 50, 0], "nothing changes hands");
  const again = (oid) => [[1], [1, oid], [1, oid]].forEach((data) => void players[1].receive(2, "P2", "join", "give", data));
  again(oid + 1);
  assert.equal(queue.length, 0, "reaching for what was never held out gets no answer, however often");
  again(oid);
  assert.equal(queue.length, 0, "nor does reaching again for what was over and answered once");
}
console.log("heard-unit: ok");
