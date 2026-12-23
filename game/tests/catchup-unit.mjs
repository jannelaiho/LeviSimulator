import assert from "node:assert/strict";
import { installBody } from "./helpers/body.mjs";
import { buildArt } from "./helpers/art.mjs";
import { installNetPage, stopTimers } from "./helpers/netPage.mjs";

const node = installNetPage({ getItem: () => null, setItem() {}, removeItem() {}, key: () => null, length: 0 });
let clock = 100_000;
performance.now = () => clock;

const out = await buildArt({
  contents: `
export { installBody } from "./src/npc/body/mesh.ts";
export { Net } from "./src/net/index.ts";
export { QUEST_BURST, QUEST_RATE } from "./src/net/protocol.ts";
export { LootNet } from "./src/loot/net.ts";
export { FiresNet } from "./src/things/net.ts";
export { SledShare } from "./src/ownsled/share.ts";
export { IceShare } from "./src/player/iceShare.ts";
export { TokkaShare } from "./src/tokkatutka/share.ts";
export { LeftCars } from "./src/drive/leftCars.ts";
export { Standup } from "./src/interiors/meetroom.ts";
export { GiveNet } from "./src/social/give.ts";
export { Scene } from "three";`,
  define: { "import.meta.env": '{"DEV":false}' },
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
installBody(M);

const LOOK = [1, 2, 3, 4, 5, 0, 0];
const online = () => {
  const world = { features: { lifts: [] }, heightAt: () => 0 };
  const net = new M.Net({ scene: new M.Scene(), world, hudRoot: node(), bubbles: { say() {} }, controls: {}, toast() {} });
  const sent = [];
  net.client.send = (m) => (m[0] === "q" && sent.push({ op: m[1], qid: m[2], at: clock }), true);
  net.client.status = "online";
  const get = (...m) => net.client.message(JSON.stringify(m));
  const players = [{ id: 2, nick: "Friend", look: LOOK, s: null }];
  get("w", { id: 1, nick: "Me", room: "sirkka", cap: 40, players, chat: [], t: Date.now() });
  return { net, sent, get };
};

/** Never more in any stretch of time than the server takes from one player. */
const assertServerTakes = (sent) => {
  let left = M.QUEST_BURST;
  let at = sent[0].at;
  for (const m of sent) {
    left = Math.min(M.QUEST_BURST, left + ((m.at - at) / 1000) * M.QUEST_RATE) - 1;
    at = m.at;
    assert.ok(left >= 0, "the server takes every message");
  }
};

{
  const { net, sent } = online();
  const state = { time: 600, interior: { id: "meetroom" }, player: {}, carry: { cigs: 3 }, stats: { money: 50 } };
  const send = (qid) => (op, data) => net.sendCatchUp(op, qid, data);
  const sled = new M.SledShare(send("ownsled"));
  const ice = new M.IceShare(send("icehole"), () => true);
  const tokka = new M.TokkaShare({ all: [], forgetOthers() {} }, send("tokka"));
  const cars = new M.LeftCars(send("leftcar"), Math.random, () => true);
  const loot = new M.LootNet(net);
  const fires = new M.FiresNet(net, () => state);
  const meeting = new M.Standup({ net, getState: () => state, toast() {}, choice: {} });
  sled.welcome();
  ice.welcome(state, false, clock);
  tokka.welcome(false, clock);
  cars.welcome(false);
  const frame = () => {
    loot.flush(1, 0);
    fires.update(0.016);
    sled.tick(null, clock);
    ice.tick(state, clock);
    tokka.tick(clock);
    cars.tick([], -1, 1, clock);
    meeting.tick();
    clock += 16;
  };
  const askers = ["ownsled", "icehole", "tokka", "leftcar", "loot", "fires", "standup"];
  const waiting = () => askers.filter((qid) => !sent.some((m) => m.op === "join" && m.qid === qid));

  for (let i = 0; i < 3; i++) frame();
  assert.ok(waiting().length > 0, "the asks do not all fit at once");

  const told = [];
  const give = new M.GiveNet({ send: (op, qid, data) => net.sendQuest(op, qid, data), selfId: () => 1, getState: () => state, toast: (t) => told.push(t) });
  assert.ok(give.offer(2, "Friend", { kind: "cig", n: 1 }), "a gift held out just after somebody joined goes out");
  assert.ok(!told.some((t) => /server/.test(t)), "and nothing is said of the server");
  assert.equal(sent.at(-1).qid, "give");

  for (let i = 0; i < 250; i++) frame();
  assert.deepEqual(waiting(), [], "every refused ask is sent again within seconds");
  for (const qid of askers) assert.equal(sent.filter((m) => m.op === "join" && m.qid === qid).length, 1, `${qid} asks once`);
  assertServerTakes(sent);
}

{
  const { net, sent } = online();
  for (let i = 0; i < 60 * 60; i++) {
    net.sendCatchUp("mark", "a", []);
    if (i % 60 === 0) assert.ok(net.sendQuest("mark", "b", []), "however much there is to catch up on, the player's own action goes out");
    clock += 16;
  }
  assertServerTakes(sent);
  for (let i = 0; i < 60 * 60; i++) {
    net.sendQuest("mark", "b", []);
    clock += 16;
  }
  assertServerTakes(sent);
  net.client.status = "offline";
  clock += 60_000;
  assert.ok(!net.sendCatchUp("mark", "a", []) && !net.sendQuest("mark", "b", []), "nothing goes out offline");
}

{
  const { net, sent, get } = online();
  const state = { time: 600, interior: { id: "meetroom" } };
  const meeting = new M.Standup({ net, getState: () => state, toast() {}, choice: {} });
  net.remotes.map.get(2).cur = { interior: "meetroom" };
  meeting.tick();
  get("Q", 2, "Friend", "open", "standup", [2, 5, 0]);
  assert.equal(meeting.debug?.run, 5);
  get("Q", 2, "Friend", "join", "standup", [0, 0]);
  const replies = () => sent.filter((m) => m.qid === "standup" && m.op === "prog").length;
  clock += 1490;
  while (net.sendQuest("mark", "b", []));
  meeting.tick();
  assert.equal(replies(), 0);
  for (let i = 0; i < 4; i++) {
    clock += 400;
    meeting.tick();
  }
  assert.equal(replies(), 1, "a refused answer about the meeting is sent again, once");
}
{
  const { net, sent } = online();
  const loot = new M.LootNet(net);
  loot.flush(1, 0);
  clock += 4000;
  while (net.sendCatchUp("mark", "a", []));
  loot.event(3, [1, 2]);
  loot.flush(1, 0);
  assert.equal(sent.at(-1).qid, "loot", "a thing the player picks up is told at once, also while catching up");
}
stopTimers();
console.log("catchup-unit: ok");
