import { besideCamera, CASES, CELL, checkSetup, readCase } from "./e2e/helpers/filmCase.mjs";

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const refusal = (spec) => {
  try {
    readCase(spec);
    return "";
  } catch (e) {
    return e.message;
  }
};

for (const name of Object.keys(CASES)) ok(refusal(name) === "", `case ${name} reads`);

const me = readCase("me");
ok(me.cam === null && me.fov === 20 && me.cell === CELL, "a case without cam follows a person");

const fixed = readCase("road@cam=10,220,20&look=10,210,0");
ok(fixed.cam.at.join() === "10,220,20" && fixed.look.at.join() === "10,210,0", "cam and look are read");
ok(!fixed.cam.overGround && !fixed.look.overGround, "a plain y is a height in the world");
ok(fixed.fov === 45 && fixed.cell.width > CELL.width, "a fixed camera sees wider");
const [place] = fixed.places;
ok(place.x === 10 && place.z === 26 && place.yaw === 0, "the player stands behind the camera, facing its way");
ok(readCase("road@at=1,2,3").places[0].x === 1, "at moves the player of a fixed camera");
ok(readCase("road@fov=30").fov === 30, "fov can be given");
ok(readCase("deck@cam=1,2,3&look=4,5,6").places[0].x === -1362, "a case keeps its own place");

ok(refusal("me@cam=1,2,3").includes("go together"), "cam without look is refused");
ok(refusal("road@cam=1,2").includes("x,y,z"), "a short point is refused");
ok(refusal("road@cam=1,2,3&look=1,2,3").includes("same place"), "a camera that looks at itself is refused");
ok(refusal("road@angle=90").includes("angle"), "angle is refused with a fixed camera");
ok(refusal("villager@cam=1,2,3&look=4,5,6").includes("who=villager"), "a villager case is refused with a fixed camera");

const plough = readCase("plough");
ok(plough.who === "traffic" && plough.kind === "plow" && plough.speed === 7 && plough.turn === 0, "traffic is a plough driving straight unless told");
ok(plough.cell.width > CELL.width && plough.fov === 30, "traffic is filmed wide");
const bus = readCase("plough@kind=bus&speed=12&turn=-90");
ok(bus.kind === "bus" && bus.speed === 12 && Math.abs(bus.turn + Math.PI / 2) < 1e-9, "kind, speed and turn are read, the turn in degrees");
ok(refusal("me@speed=5").includes("who=traffic"), "speed without traffic is refused");
ok(refusal("plough@keys=0:W").includes("who=traffic"), "traffic takes no keys");
ok(refusal("plough@kind=Snow plough").includes("kind="), "a kind that is no word is refused");
ok(refusal("plough@cam=1,2,3&look=4,5,6").includes("who=traffic"), "traffic is refused with a fixed camera");
const waits = besideCamera({ x: 10, z: 20, yaw: 0 }, { angle: Math.PI / 2, dist: 13 });
ok(Math.abs(waits.x - 29) < 1e-9 && Math.abs(waits.z - 20) < 1e-9, "the player waits behind the camera, on its side of the vehicle");

const over = readCase("road@cam=10,+3,20&look=10,+0,0");
ok(over.cam.overGround && over.look.overGround && over.cam.at.join() === "10,3,20" && over.look.at[1] === 0, "a y with + is above the ground");
ok(refusal("road@cam=1,+3,2&look=1,3,2") === "", "the same number above the ground and above the sea are two places");
ok(refusal("road@cam=1,+3,2&look=1,+3,2").includes("same place"), "a camera that looks at itself above the ground is refused");

const steps = (script) => [...script].map(([at, codes]) => `${at}:${codes.join("+")}`).join();
ok(me.before.size === 0, "nothing is pressed before the film unless asked");
ok(steps(readCase("me@before=E,60:W,520:").before) === "0:KeyE,4:,60:KeyW,520:", "a key without a step is tapped, then the steps follow");
ok(steps(readCase("me@before=0:W+Shift,60:").before) === "0:KeyW+ShiftLeft,60:", "before is written as keys are");
ok(steps(readCase("road@before=E").before) === "0:KeyE,4:", "a lone tap lasts until the key is let go");
ok(refusal("me@before=E,3:W").includes("after step 4"), "a step inside the tap is refused");
ok(refusal("me@before=60:W,E").includes("before="), "a key without a step comes first");
ok(refusal("villager@before=E").includes("who=villager"), "a villager case takes no keys before the film");

const refused = (answer) => {
  try {
    checkSetup(answer);
    return "";
  } catch (e) {
    return e.message;
  }
};
ok(refused("skis go on while walking").includes("skis go on while walking"), "a refused setup fails with its reason");
ok(
  [true, undefined, null, 3, {}].every((answer) => refused(answer) === ""),
  "any other answer of do passes",
);

process.exit(bad ? 1 : 0);
