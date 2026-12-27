import { build } from "./helpers/build.mjs";
import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();
const ROOT = new URL("..", import.meta.url).pathname;
const out = await build({
  stdin: {
    contents: `export { BarGames } from "./src/interiors/bargames.ts";
export { BarFight } from "./src/interiors/fight.ts";
export { promptFor } from "./src/player/actions.ts";`,
    resolveDir: ROOT,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
  define: { "import.meta.env": '{"DEV":false}' },
});
const { BarGames, BarFight, promptFor } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let failures = 0;
const check = (c, name) => {
  console.log(`${c ? "PASS" : "FAIL"} ${name}`);
  if (!c) failures++;
};

const games = new BarGames({}, null);
const core = {
  busy: false,
  darts: { available: () => false, offer: () => "301" },
  arm: { available: () => true, invited: () => false, offer: () => "Arm wrestle Seppo" },
};
games.core = core;
const pushed = [];
const fight = new BarFight({
  push: (c) => pushed.push(c),
  say() {},
  seatTaken: () => false,
  basePrompt: (s) => games.prompt(s) ?? "<b>E</b>: Sit down",
  busy: () => games.busy,
});
fight.lay = { seats: [{ type: "chair", x: 0.5, z: 0 }] };
fight.kind = "bar";
const s = { interior: { id: "v0", x: 0, z: 0, seat: -1, yaw: 0 }, player: { mode: "inside" }, stats: {} };
let now = 0;
const prompt = () => {
  for (let i = 0; i < 8; i++) promptFor("E", s, (now += 0.1));
  return promptFor("E", s, now);
};

check(/Arm wrestle Seppo.*Grab the chair/.test(prompt()), `beside the arm table's chair the prompt names the game (${prompt()})`);
core.darts.available = () => true;
check(/Darts: 301/.test(prompt()), "and darts where E starts darts");
core.busy = true;
check(prompt() === "", "a running game or its menu shows no prompt under it");
core.busy = false;
core.darts.available = core.arm.available = () => false;
check(/Sit down.*Grab the chair/.test(prompt()), "a chair away from the games still says what it is for");

fight.s = { interior: { id: "v3:cellar" } };
fight.thrownIn();
check(
  JSON.stringify(pushed) === '[{"type":"brawl","cmd":{"a":"rowdy","venueId":"v3"}}]',
  `a thing thrown indoors tells the round which bar it was in (${JSON.stringify(pushed)})`,
);

fight.calmDown();
const guest = (role) => ({ staff: role === "bartender", cheer: false, spot: { role } });
fight.list.push(guest("bartender"), guest("local"));
check(!fight.celebrate(9) && fight.list.every((b) => !b.cheer), "one guest alone does not celebrate");
fight.list.push(guest("tourist"));
check(fight.celebrate(9) && fight.list.map((b) => b.cheer).join() === "false,true,true", "the guests celebrate and the staff works on");
const spots = fight.list.map((b) => {
  fight.bodies.set(b.spot, Object.assign(b, { x: 5, z: 5, y: 0, yaw: 0, fight: null }));
  return b.spot;
});
fight.col = {};
const after = { ...s, interior: { ...s.interior, y: 0 } };
fight.update(8, after, spots);
const still = fight.list.filter((b) => b.cheer).length;
fight.update(2, after, spots.slice(0, 2));
check(still === 2 && [...fight.bodies.values()].every((b) => !b.cheer), `they stop after the time asked for, also who has left meanwhile (${still} at 8 s)`);
if (failures) process.exit(1);
