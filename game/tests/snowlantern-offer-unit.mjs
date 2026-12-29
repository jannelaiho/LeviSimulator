import { loadFeature, mountFeature } from "./helpers/featureCtx.mjs";

const { M } = await loadFeature(`
export { default as feature } from "./src/snowlantern/snowlantern.feature.ts";
export { newState } from "./src/sim/state.ts";
export { current, promptFor, registerAction } from "./src/player/actions.ts";
`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const s = M.newState();
s.interior = null;
Object.assign(s.player, { mode: "walk", grounded: true, speed: 0, x: 0, z: 0, yaw: 0, onRoad: false, bench: null, butt: null });
s.crime = { ...s.crime, weapon: { id: "snowball" } };

let slope = 1;
let road = false;
let piste = null;
const world = {
  heightAt: () => 0,
  isOnRoad: () => road,
  pisteAt: () => piste,
  normalAt: (_x, _z, out) => out.set(0, slope, 0),
  collide: () => false,
  keepClear: { hit: () => false },
  placement: null,
};
const sent = [];
const net = {
  selfId: 0,
  holdSend: false,
  remotes: { map: new Map() },
  sendQuest: (op) => sent.push(op) > 0,
  sendCatchUp: (op) => sent.push(op) > 0,
  listenQuest: () => () => {},
  onWelcome: null,
};
const ticks = [];
const pushed = [];
const { handle, run } = mountFeature(M.feature, s, {
  own: {
    world,
    scene: { add() {}, remove() {} },
    onTick: (_phase, fn) => ticks.push(fn),
    onDispose() {},
    push: (c) => pushed.push(c),
    commands: [],
  },
  handles: { net, snowball: { busy: () => false } },
});
const tick = (seconds) => {
  for (let t = 0; t < seconds; t += 0.1) for (const fn of ticks) fn({ dt: 0.1 });
};

let fort = null;
let fortPacked = 0;
let give = null;
M.registerAction({ id: "snowfort:pack", priority: 108, label: () => fort, run: () => void fortPacked++ });
M.registerAction({ id: "social:give", priority: 648, where: "both", label: () => give, run: () => {} });
let now = 10;
const prompt = () => {
  M.promptFor("E", s, now);
  now += 1;
  return M.promptFor("E", s, now);
};
const top = () => M.current("E", s);

ok(prompt() === "<b>E</b>: Stack a snow lantern", `with a snowball on open snow E stacks a lantern (${prompt()})`);

fort = "Pack a snow wall";
ok(
  prompt() === "<b>E</b>: Pack a snow wall · <b>Hold E</b>: Stack a snow lantern",
  `where a fort fits, tap packs it and Hold E stacks the lantern (${prompt()})`,
);
ok(top().id === "snowlantern:stack", "one action answers both");
top().run(s, []);
ok(fortPacked === 1 && pushed.length === 0 && handle.book.list.length === 0, "the tap packs the fort and begins no lantern");
top().hold(s, []);
tick(3);
ok(
  fortPacked === 1 && pushed.length === 1 && pushed[0].cmd.a === "pack" && handle.book.list.length === 1,
  "the hold spends the snowball on a lantern and packs no wall",
);

give = "Give something to Aino";
ok(prompt() === "<b>E</b>: Give something to Aino", `beside a friend who can be given something the lantern is not offered (${prompt()})`);
ok(handle.stackLabel(s) === null && handle.stackHoldLabel(s) === null && handle.start(s) === false, "and neither a tap nor a hold begins one");
give = null;
fort = null;

s.player.x = 50;
for (const [why, set, unset] of [
  ["without a snowball", () => (s.crime.weapon = null), () => (s.crime.weapon = { id: "snowball" })],
  ["on a road", () => (road = true), () => (road = false)],
  ["on a piste", () => (piste = { id: 1 }), () => (piste = null)],
  ["on a steep slope", () => (slope = 0.8), () => (slope = 1)],
  ["on skis", () => (s.player.mode = "ski"), () => (s.player.mode = "walk")],
  ["indoors", () => (s.interior = { id: "x" }), () => (s.interior = null)],
]) {
  set();
  ok(handle.stackLabel(s) === null, `not offered ${why}`);
  unset();
}
ok(handle.stackLabel(s) === "Stack a snow lantern", "and offered again on open snow");

net.selfId = 1;
sent.length = 0;
net.onWelcome("sirkka", true);
const paused = (playing) => run(4, 0.5, { playing, paused: true });
paused(false);
ok(sent.length === 0, "at the title screen nothing is told");
paused(true);
const lanterns = handle.book.list.length;
ok(
  lanterns > 0 && sent.join() === ["join", ...Array(lanterns).fill("mark")].join(),
  `back in the room with the map or Help open, the own lanterns are told all the same (${sent})`,
);

if (bad) process.exit(1);
