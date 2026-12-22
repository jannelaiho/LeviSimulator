import assert from "node:assert/strict";
import { buildArt } from "./helpers/art.mjs";
import { questNet } from "./helpers/questNet.mjs";

const clock = 100_000;
performance.now = () => clock;

const out = await buildArt({
  contents: `
export * from "./src/net/heard.ts";
export { LootNet } from "./src/loot/net.ts";
export { GiveNet } from "./src/social/give.ts";`,
});
const { senderNear, HeardLimit, firstTime, LootNet, GiveNet } = await import(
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
  assert.deepEqual(near, [true, false, false, true, false], "near means outdoors, known, and at the newest place heard");
}

{
  const l = new HeardLimit(2, 10);
  assert.deepEqual([l.ok(1, 0), l.ok(1, 1), l.ok(1, 2), l.ok(2, 2), l.ok(1, 10.5)], [true, true, false, true, true], "each sender has their own allowance");
  const seen = new Set();
  assert.deepEqual([firstTime(seen, "A", "#1"), firstTime(seen, "B", "#1"), firstTime(seen, "A", "#2")], [true, false, false]);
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
  says(3, "prog", [1, 0, 0, 0]);
  says(3, "roster", [1, 1, 0x7fffff, 0, 0, 0, 0, 0]);
  assert.deepEqual([taken, events], [[], []], "a stranger far away empties no spots and throws no firecrackers here");
  says(2, "mark", [1, 1, 4, 400]);
  says(2, "prog", [1, 0, 0, 0]);
  assert.deepEqual([taken, events], [[4], [1]], "who is there does");
  loot.flush(1, 1);
  says(3, "roster", [1, 1, 1, 0, 0, 0, 0, 0]);
  says(3, "roster", [1, 1, 2, 0, 0, 0, 0, 0]);
  assert.deepEqual(taken, [4, 0], "a newcomer believes the first answer to their question only");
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
console.log("heard-unit: ok");
