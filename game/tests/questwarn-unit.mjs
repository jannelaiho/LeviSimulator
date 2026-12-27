import assert from "node:assert/strict";
import { installBody } from "./helpers/body.mjs";
import { installNetPage, stopTimers } from "./helpers/netPage.mjs";
import { buildArt } from "./helpers/art.mjs";

const node = installNetPage({ getItem: () => null, setItem() {}, removeItem() {}, key: () => null, length: 0 });

const load = async (dev) => {
  const out = await buildArt({
    contents: `
export { installBody } from "./src/npc/body/mesh.ts";
export { Net } from "./src/net/index.ts";
export { droppedQuestReason } from "./src/net/questWarn.ts";
export { QUEST_OPS, validQuest } from "./src/net/protocol.ts";
export { Scene } from "three";`,
    define: { "import.meta.env": `{"DEV":${dev}}` },
  });
  const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
  installBody(M);
  return M;
};

const online = (M) => {
  const world = { features: { lifts: [] }, heightAt: () => 0 };
  const net = new M.Net({ scene: new M.Scene(), world, hudRoot: node(), bubbles: { say() {} }, controls: {}, toast() {} });
  net.client.send = () => true;
  net.client.status = "online";
  const players = [{ id: 2, nick: "Friend", look: [1, 2, 3, 4, 5, 0, 0], s: null }];
  net.client.message(JSON.stringify(["w", { id: 1, nick: "Me", room: "sirkka", cap: 40, players, chat: [], t: Date.now() }]));
  return net;
};

const warned = [];
const warn = console.warn;
console.warn = (text) => String(text).startsWith("Quest message") && warned.push(String(text));

const BAD = [
  ["put", "lantern", [1]],
  ["mark", "Lantern", [1]],
  ["mark", "lantern", [1, 2, 3, 4, 5, 6, 7, 8, 9]],
  ["mark", "lantern", [Number.NaN]],
  ["mark", "lantern", ["two words"]],
];

{
  const M = await load(true);
  for (const op of M.QUEST_OPS) assert.equal(M.droppedQuestReason(op, "lantern", [1, "a:b"]), null, `${op} is sent`);
  for (const m of BAD) {
    assert.equal(M.validQuest(...m), null, "the server drops it");
    assert.match(M.droppedQuestReason(...m), /dropped/);
  }
  const net = online(M);
  net.sendQuest("mark", "lantern", [1]);
  net.sendCatchUp("join", "lantern", []);
  assert.equal(warned.length, 0, "a good message is quiet");
  for (const m of BAD) net.sendQuest(...m);
  net.sendCatchUp(...BAD[0]);
  assert.equal(warned.length, BAD.length + 1, "a development build names every message that would be dropped");
  assert.ok(warned[0].includes('"put"') && warned[0].includes("roster"), "the warning shows the message and the allowed words");
}

{
  warned.length = 0;
  const M = await load(false);
  const net = online(M);
  for (const m of BAD) net.sendQuest(...m);
  assert.deepEqual(warned, [], "a released build says nothing");
}

console.warn = warn;
stopTimers();
console.log("questwarn-unit: ok");
