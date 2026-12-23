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

/** Plays a match to its end, quits to the title before the result, and goes on as `next`. */
const paidTo = (next) => {
  let character = "aino";
  let serverNow = 1_700_000_000_000.7;
  const commands = [];
  const sent = [];
  const state = { interior: null, player: { x: 0, y: 0, z: 0, yaw: 0, mode: "walk" }, stats: { fun: 0, intox: 0 } };
  const glue = new M.SnowballGlue(
    anything({
      world,
      places,
      getState: () => state,
      commands,
      character: () => character,
      clockOffset: () => 0,
      active: () => null,
      net: anything({
        client: { isOnline: true },
        selfId: 3,
        remotes: { serverNow: () => serverNow, map: new Map(), list: [] },
        sendQuest: (op) => (sent.push(op), true),
      }),
    }),
  );
  glue.hudPanel = () => {};
  glue.update(0.05, false);
  const m = glue.fight.open(glue.fight.spots[0]);
  glue.fight.join(m);
  glue.update(0.05, false);
  serverNow = glue.fight.endT(m) + 100;
  glue.update(0.05, false);
  character = next;
  serverNow += 5000;
  for (let i = 0; i < 3; i++) glue.update(0.05, false);
  return { payments: commands.filter((c) => c.cmd?.a === "gain").length, left: sent.includes("leave") };
};

const same = paidTo("aino");
ok(same.payments === 1 && !same.left, "who comes back as the same character still gets the prize, once");
const other = paidTo("ville");
ok(other.payments === 0 && other.left, "another character does not get the prize of the one who played");

process.exit(bad ? 1 : 0);
