import { anything, loadFeature } from "./helpers/featureCtx.mjs";

const { M } = await loadFeature(
  `export { GunGlue } from "./src/player/guns.ts"; export { CrimeGlue } from "./src/player/crime.ts"; export { weaponFromBits } from "./src/combat/weapons.ts"; export { newState } from "./src/sim/state.ts";`,
);

const canvas = document.createElement;
document.createElement = (name) => (name === "canvas" ? canvas(name) : anything());
document.createElementNS = () => anything();
document.head = anything();

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const state = M.newState(0, 0, 1);
state.player.mode = "walk";
state.crime = { ...state.crime, guns: { rifle: 5 }, weapon: { id: "rifle", hp: 1 } };
const hold = {};
const guns = new M.GunGlue(anything({ getState: () => state, busy: () => false, avatar: { hold, root: {} } }));
guns.probeShot = () => {};
const net = anything({});
M.CrimeGlue.prototype.connectNet.call({ guns, throwing: null, o: { getState: () => state } }, net);
const sent = () => M.weaponFromBits(net.weaponBits());
const wait = (seconds) => {
  for (let t = 0; t < seconds; t += 0.02) guns.update(0.02, false);
};

wait(0.2);
ok(sent().id === "rifle" && !sent().aiming, "a rifle held low is sent as not aimed");
guns.setAim(true);
wait(0.3);
ok(sent().aiming, "aiming is sent within 0.3 s");
guns.probe.lowered = true;
wait(1);
ok(!sent().aiming && hold.aim < 0.5, "a gun that a wall pushes down is sent as low, as my own screen shows it");
guns.probe.lowered = false;
wait(1);
ok(sent().aiming && hold.aim > 0.5, "and as aimed again away from the wall");
guns.setAim(false);
wait(0.3);
ok(!sent().aiming, "letting go is sent within 0.3 s");
guns.setAim(true);
wait(0.3);
state.crime.weapon = { id: "shovel", hp: 1 };
ok(sent().id === "shovel" && !sent().aiming, "a shovel taken in hand while aiming is not aimed");

console.log(bad ? `SOME FAILED (${bad})` : "ALL OK");
if (bad) process.exit(1);
