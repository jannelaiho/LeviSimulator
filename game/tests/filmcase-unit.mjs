import { CASES, CELL, checkSetup, readCase } from "./e2e/helpers/filmCase.mjs";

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
ok(fixed.cam.join() === "10,220,20" && fixed.look.join() === "10,210,0", "cam and look are read");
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
