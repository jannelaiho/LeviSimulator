import { anything, loadFeature } from "./helpers/featureCtx.mjs";

const { M } = await loadFeature(`export { SnowballGlue } from "./src/snowball/index.ts";`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const world = anything({
  heightAt: () => 0,
  collide: () => false,
  pisteAt: () => null,
  isOnRoad: () => false,
  features: { lifts: [], spawns: [], venues: [] },
});
const places = { square: [0, 0], sculptures: [], santa: [500, 500], hotels: [], torch: { base: [300, 300] } };

/** Plays a match to its end, stops before the result, and goes on as `next`, with the connection `lost` meanwhile or not. */
const paidTo = (next, lost = false) => {
  let characterId = "aino";
  let serverNow = 1_700_000_000_000;
  const client = { isOnline: true };
  const commands = [];
  const sent = [];
  const state = { interior: null, player: { x: 0, y: 0, z: 0, yaw: 0, mode: "walk" }, stats: { fun: 0, intox: 0 } };
  const net = anything({
    client,
    selfId: 3,
    remotes: { serverNow: () => serverNow, map: new Map(), list: [] },
    sendQuest: (op) => (sent.push(op), true),
  });
  const glue = new M.SnowballGlue(
    anything({ world, places, getState: () => state, commands, characterId: () => characterId, clockOffset: () => 0, active: () => null, net }),
  );
  glue.hudPanel = () => {};
  net.onWelcome("sirkka", false);
  glue.update(0.05, false);
  const { x, z } = glue.fight.spots[0];
  Object.assign(state.player, { x, z });
  glue.fightRun(state);
  const [m] = glue.fight.matches.values();
  glue.update(0.05, false);
  serverNow = glue.fight.endT(m) + 100.7;
  glue.update(0.05, false);
  glue.update(0.05, true);
  if (lost) {
    client.isOnline = false;
    net.selfId = 0;
  }
  characterId = next;
  serverNow += 5000;
  if (lost) {
    glue.update(0.05, false);
    client.isOnline = true;
    net.selfId = 3;
    net.onWelcome("sirkka", true);
  }
  for (let i = 0; i < 3; i++) glue.update(0.05, false);
  return { payments: commands.filter((c) => c.cmd?.a === "gain").length, left: sent.includes("leave") };
};

const same = paidTo("aino");
ok(same.payments === 1 && !same.left, "who goes on as the same character gets the prize, once");
const other = paidTo("ville");
ok(other.payments === 0 && other.left, "another character does not get the prize of the one who played");
const sameLater = paidTo("aino", true);
ok(sameLater.payments === 1 && !sameLater.left, "the same character still gets it after a lost connection");
const otherLater = paidTo("ville", true);
ok(otherLater.payments === 0 && otherLater.left, "nor does another character when the connection comes back");

process.exit(bad ? 1 : 0);
