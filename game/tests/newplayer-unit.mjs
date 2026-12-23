import { build } from "./helpers/build.mjs";
import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();
const out = await build({
  stdin: {
    contents: [
      `export { newState } from "./src/sim/state.ts";`,
      `export { applyCommand } from "./src/sim/commands.ts";`,
      `export { ForestGlue } from "./src/player/forestGlue.ts";`,
      `export { Meetup, tooFarToWalk } from "./src/social/meetup.ts";`,
      `export { pisteNumberAndName, pisteTitle } from "./src/world/pisteLabel.ts";`,
    ].join("\n"),
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
  define: { "import.meta.env": '{"DEV":false}' },
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

{
  const { pisteNumberAndName: name, pisteTitle } = M;
  ok(name({ name: "", ref: "N.1" }) === "N.1", "a piste without a name goes by its number");
  ok(name({ name: "", ref: "5.4;6.1" }) === "5.4", "one that is part of two runs by the first");
  ok(name({ name: "Levi Black", ref: "G.2" }) === "G.2 Levi Black", "a named one shows both");
  ok(name({ name: "Leevilandia" }) === "Leevilandia", "one without a number its name");
  ok(name({ name: "" }) === "Unnamed piste", "and only one with neither is unnamed");
  for (const p of [{ name: "", ref: "N.1" }, { name: "South Park", ref: "9.2" }, { name: "Mini Park" }])
    ok(name(p).startsWith(pisteTitle(p)), `the panel and a race both say "${pisteTitle(p)}"`);
}

{
  const npcs = { forest: {}, moose: { noise() {} } };
  const s = { player: { mode: "inside" }, stats: { warmth: 0, fun: 0, money: 0 } };
  const said = [];
  new M.ForestGlue({ npcs, drive: { honkListeners: [] }, getState: () => s, emote: () => 0, toast: (t) => said.push(t) });
  npcs.forest.onEvent("pounce");
  ok(!said.length, "a fox outside is not told about indoors");
  s.player.mode = "walk";
  npcs.forest.onEvent("pounce");
  ok(said.length === 1 && /fox/.test(said[0]), "the first one seen outdoors still is");
}

{
  const lines = { bar: "Someone is dancing.", hut: "Cold." };
  const world = {
    features: { venues: [] },
    interior: (id) => ({ name: id, greeting: lines[id], door: { x: 0, z: 0, yaw: 0 }, spawn: { x: 0, z: 0, yaw: 0 }, seats: [], floorAt: () => 0 }),
    heightAt: () => 0,
    collide: () => false,
  };
  const s = M.newState(0, 0, 1);
  s.time = 12 * 60;
  const visit = (venueId) => {
    s.player.mode = "walk";
    s.events = [];
    M.applyCommand(s, { type: "enter", venueId }, world);
    return s.events.map((e) => e.text).join();
  };
  ok(visit("bar") === lines.bar, "a bar greets on the first visit");
  ok(visit("bar") === "" && s.player.mode === "inside", "and not again the same day");
  ok(visit("hut") === "Cold.", "another place has its own greeting");
  lines.hut = "Warm.";
  ok(visit("hut") === "Warm.", "a place that has changed says so");
  s.time += 1440;
  ok(visit("bar") === lines.bar, "the next day the bar greets again");
}

{
  const s = M.newState(0, 0, 1);
  s.stats.money = 500;
  s.player.mode = "walk";
  const friend = { cur: { x: 0, z: 0, interior: "" }, nick: "Aino" };
  const meetup = new M.Meetup({
    world: {
      heightAt: () => 0,
      collide: () => false,
      isOnRoad: () => false,
      pisteAt: () => null,
      features: { roads: [], lakes: [], buildings: [], venues: [], pistes: [] },
      liftNear: () => null,
      venueNear: () => null,
    },
    net: { client: { isOnline: true }, remotes: { map: new Map([[7, friend]]) } },
    getState: () => s,
  });
  const at = (x) => {
    friend.cur.x = x;
    return meetup.plan(meetup.playerDest(7), s);
  };
  const near = at(30);
  ok(!near.beam && !near.taxi && near.beamWhy === "close enough to walk", "30 m away neither ride is offered");
  ok(!/walk/.test(meetup.offerNote(near)), "and the line does not explain the obvious");
  ok(!!at(150).beam, "a friend's ping from 150 m still offers the beam");
  ok(!M.tooFarToWalk(150) && M.tooFarToWalk(250), "joining someone asks about a ride only from 200 m");
}

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
