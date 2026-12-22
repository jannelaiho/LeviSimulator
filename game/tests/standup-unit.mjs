import assert from "node:assert/strict";
import { buildArt } from "./helpers/art.mjs";
import { installBrowserStubs, installStorageStub } from "./helpers/browser.mjs";
import { questNet } from "./helpers/questNet.mjs";

installStorageStub();
installBrowserStubs();
globalThis.location.search = "";
const clock = 100_000;
performance.now = () => clock;

const out = await buildArt({
  contents: `
export { Standup } from "./src/interiors/meetroom.ts";
export { Achievements } from "./src/achievements/index.ts";
export { ACHIEVEMENTS } from "./src/achievements/catalogue.ts";`,
  define: { "import.meta.env": '{"DEV":false}' },
});
const { Standup, Achievements, ACHIEVEMENTS } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

const lines = [];
const net = {
  ...questNet(),
  selfId: 1,
  id: { nick: "Me" },
  client: { isOnline: true },
  remotes: { map: new Map() },
  chat: { line: (_k, t) => lines.push(t) },
  sendQuest: () => true,
};

{
  const toasts = [];
  const s = new Standup({ net, getState: () => ({ interior: { id: "meetroom" } }), toast: (t) => toasts.push(t), choice: {} });
  const says = (id, op, data) => net.hearQuest(id, `P${id}`, op, "standup", data);
  says(9, "open", [9, 5, 0]);
  assert.equal(s.debug, null, "nobody unseen starts a meeting");
  net.remotes.map.set(9, { id: 9, nick: "P9", cur: { interior: "meetroom" } });
  says(9, "open", [2, 5, 0]);
  assert.equal(s.debug, null, "nor in another player's name");
  says(9, "prog", [9, 5, 60_000]);
  assert.deepEqual([s.debug.run, s.debug.elapsed], [5, 60_000], "a newcomer hears of the meeting under way");
  says(9, "open", [9, 6, 0]);
  assert.equal(s.debug.run, 6, "who missed the end of a meeting still hears the next one start");
  toasts.length = 0;
  for (let i = 10; i < 60; i++) {
    says(9, "done", [9, s.debug.run, 1]);
    says(9, "open", [9, i, 0]);
  }
  assert.ok(toasts.length <= 8, "starting and ending over and over is not told each time");
}

{
  new Achievements({ net, world: { features: { pistes: [], spawns: [], venues: [], lifts: [] } }, commands: [], hud: { toast() {} }, char: () => null });
  const rare = ACHIEVEMENTS.filter((d) => d.hidden || d.n.length > 2).map((d) => [d.id, d.hidden ? 0 : 2]);
  for (let i = 0; i < 50; i++) net.hearQuest(9, "Mallory", "mark", "achv", rare[0]);
  assert.equal(lines.length, 1, "an achievement is told once");
  for (const r of rare) net.hearQuest(9, "Mallory", "mark", "achv", r);
  assert.ok(lines.length <= 5, "and nobody earns them all in a minute");
}
console.log("standup-unit: ok");
