import { installBrowserStubs } from "./helpers/browser.mjs";
import { bundleWorld } from "./helpers/world.mjs";

installBrowserStubs();
const M = await bundleWorld(`
export { CrimeGlue } from "./src/player/crime.ts";
export { BodyIndex } from "./src/npc/bodyIndex.ts";
export { newState } from "./src/sim/state.ts";
export { actionById } from "./src/player/actions.ts";
`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const person = (dz, more = {}) => ({ x: 0, y: 0, z: dz, yaw: 0, r: 0.35, role: "ped", kind: "adult", ...more });
const DOWN = { fight: { mode: "down" } };
function look(bodies, { mode = "walk", drawn = true, robbed = [] } = {}) {
  const s = M.newState();
  Object.assign(s.player, { x: 0, y: 0, z: 0, yaw: 0, vx: 0, vz: 0, mode });
  s.interior = null;
  s.crime = { ...s.crime, ground: [] };
  const glue = Object.create(M.CrimeGlue.prototype);
  Object.assign(glue, {
    o: { npcs: { bodiesNear: (x, z, reach, out) => new M.BodyIndex().near(bodies, x, z, reach, out), drawnNear: () => drawn } },
    robbed: new Set(robbed),
    spots: { weapons: [], litter: [], busk: [] },
    net: null,
    fence: null,
    nearBodies: [],
  });
  const t = glue.target(s);
  return t && { k: t.k, b: t.b };
}
const is = (t, k, b) => t?.k === k && t.b === b;

const near = person(-1, DOWN),
  far = person(-2, DOWN);
ok(is(look([far, near]), "robNpc", near), "of two people down, the nearer is robbed");
ok(look([person(-2.3, DOWN)]) === null, "somebody down out of reach is not");
ok(look([near], { robbed: [near] }) === null, "nor somebody robbed already");
ok(look([person(-1, { ...DOWN, role: "driver" }), person(-1, { ...DOWN, kind: "moose" })]) === null, "nor a driver or a moose");
ok(look([person(-1, { fight: { mode: "chase" } })]) === null, "somebody up and fighting is neither robbed nor pickpocketed");

const back = person(-1.7),
  closer = person(-1);
ok(is(look([back]), "pickpocket", back), "somebody turned away is pickpocketed");
ok(is(look([closer, back]), "pickpocket", closer) && is(look([back, closer]), "pickpocket", closer), "of two, the nearer, whichever comes first");
ok(look([person(-1.9)]) === null && look([person(-0.1)]) === null, "too far off or right on top, nobody is");
ok(look([person(-1, { yaw: Math.PI })]) === null, "nor somebody who faces you");
ok(look([person(1)]) === null, "nor somebody behind you");
ok(look([person(-1, { y: 2 })]) === null && look([back], { drawn: false }) === null, "nor somebody on another floor or not drawn");
ok(look([person(-1, { kind: "kid" }), person(-1, { role: "police" })]) === null, "nor a child or the police");
ok(look([back], { mode: "ski" }) === null, "nor anybody from skis");

M.CrimeGlue.prototype.registerActions.call({});
for (const id of ["crime:rob", "crime:pickpocket"]) ok(M.actionById(id)?.afterPause === true, `${id} waits after another E action`);
ok(!M.actionById("crime:fence").afterPause, "the fence does not");

process.exit(bad ? 1 : 0);
