import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();
const { bundleWorld } = await import("./helpers/world.mjs");
const { readVillage } = await import("./helpers/village.mjs");
const M = await bundleWorld(`
export { easterSunday, easterDay } from "./src/season/easter.ts";
export { seasonAt } from "./src/season/calendar.ts";
export { seasonFrame } from "./src/season/index.ts";
export { dayPlan } from "./src/events/schedule.ts";
export { doneEncounters } from "./src/events/done.ts";
export * from "./src/trulli/rules.ts";
export { Trulli } from "./src/trulli/trulli.late.feature.ts";
export { WitchGear } from "./src/trulli/gear.ts";
`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const sunday = (y) => new Date(M.easterSunday(y)).toISOString().slice(0, 10);
ok(
  [2026, 2027, 2028, 2029, 2030, 2038].map(sunday).join() === "2026-04-05,2027-03-28,2028-04-16,2029-04-01,2030-04-21,2038-04-25",
  "Easter Sunday is right for 2026 to 2030 and for the latest one there is",
);
const at = (mo, d, y = 2027) => M.seasonAt(Date.UTC(y, mo - 1, d, 10));
ok(at(3, 21).easter === "palm" && at(3, 20).easter === null && at(3, 22).easter === null, "Palm Sunday stands alone");
ok([25, 26, 27, 28, 29, 30].map((d) => at(3, d).easter ?? "-").join() === "-,weekend,weekend,weekend,weekend,-", "the weekend is Good Friday to Easter Monday");
ok(at(3, 28).name === "Easter" && at(3, 28).id === "spring" && at(3, 28).crowd > at(3, 30).crowd, "it is a busy weekend of the spring season");
ok(at(3, 31, 2029).easter === "weekend" && at(4, 2, 2029).easter === "weekend", "a weekend across two months is whole");

const r = await readVillage();
const plansOn = (mo, d) => {
  M.seasonFrame(Date.UTC(2027, mo - 1, d, 10), 1);
  return Array.from({ length: 40 }, (_, i) => M.dayPlan(i + 2, r.places));
};
const usual = plansOn(3, 24);
const easter = plansOn(3, 28);
const witches = (p) => p.filter((h) => h.kind === "trulli");
ok(usual.every((p) => !witches(p).length) && easter.every((p) => witches(p).length === 1), "the witches are on every game day of Easter and on no other");
ok(
  easter.every((p) => !p.some((h) => h.kind === "santa")),
  "and Joulupukki does not sit in their place",
);
const W = r.world;
const [sx, sz] = r.places.square;
const [hx, hz] = r.places.santa;
const spots = M.standing({ x: hx, z: hz }, Math.atan2(hx - sx, hz - sz));
ok(
  spots.length === M.WITCHES && spots.every((p, i) => i === 0 || Math.hypot(p.x - spots[i - 1].x, p.z - spots[i - 1].z) > 0.9),
  "they stand side by side with room between them",
);
ok(
  r.town.doors.every((d) => spots.every((p) => Math.hypot(p.x - d.x, p.z - d.z) > 4)),
  "and not in front of a door",
);

ok(M.dealFor(100, true) === "food" && M.dealFor(2, false) === "money" && M.dealFor(1.5, false) === "credit", "food first, then money, else credit");

const said = [];
const pushed = [];
const toasts = [];
const happening = { ...witches(easter[0])[0] };
let running = happening;
let state = null;
const extras = [];
const ctx = {
  scene: { add() {}, remove() {} },
  world: W,
  npcs: { extras, bubbles: { say: (t) => said.push(t) } },
  state: () => state,
  push: (c) => pushed.push(c),
  toast: (t) => toasts.push(t),
  get: () => ({ rules: { active: () => running }, places: r.places }),
};
const player = (x, z, money = 50, more = {}) => ({
  time: happening.start + 30,
  interior: null,
  player: { x, z, y: W.heightAt(x, z), yaw: 0, mode: "walk" },
  stats: { money, fun: 10 },
  ...more,
});
const trulli = new M.Trulli(ctx);
const sight = { dt: 0, cam: { x: hx, y: W.heightAt(hx, hz), z: hz }, frustum: { intersectsSphere: () => true }, world: W, fill: false };
const run = (s, secs, watched = false) => {
  state = s;
  for (let t = 0; t < secs; t += 0.1) {
    trulli.update(0.1, s);
    if (!watched && trulli.near) trulli.here = true;
  }
};
const far = player(sx + 60, sz);
run(far, 5);
ok(!said.length && trulli.label(far) === null, "nothing is said to somebody far away");
const s = player(hx, hz);
trulli.here = false;
run(s, 3, true);
ok(!said.length && trulli.label(s) === null, "nobody is asked to pay before they have come");
sight.dt = 5;
const seen = [1, 2, 3, 4, 5].map(() => trulli.arrived(sight, happening));
ok(seen.join() === "false,false,false,false,true", "they do not pop up in view, but come after 20 seconds of staring");
run(s, 8);
ok(said.join("|") === M.RHYME.join("|"), "the four say the rhyme, a line each");
ok(trulli.label(s) === "Pay the witches €2", "the prompt names the price");
ok(
  trulli.deal(s) && pushed.length === 1 && pushed[0].cmd.a === "pay" && pushed[0].cmd.amount === 2 && s.stats.fun === 18,
  "a blessing costs two euros and cheers you up",
);
ok(trulli.label(s) === null && !trulli.deal(s) && pushed.length === 1 && M.doneEncounters.has(happening.id), "once a day is enough");
running = { ...happening, id: "624001:trulli:0" };
run({ ...s, time: s.time + 5 }, 1);
ok(trulli.label(state) === null && M.doneEncounters.has(running.id), "also when the shared clock gives the day another number, or after a reload");
const other = player(hx, hz, 0);
run(other, 1);
ok(!M.doneEncounters.has(running.id) && trulli.label(other) === "Tell the witches you have no money", "another character is asked anew");
ok(trulli.deal(other) && pushed.length === 1 && other.stats.fun === 13, "somebody with no money gets the twig on credit");
const fed = player(hx, hz, 50, { carry: { hand: { item: "coffee", sips: 2 } } });
run(fed, 1);
ok(
  /^Give the witches your /.test(trulli.label(fed)) && trulli.deal(fed) && fed.carry.hand === null && pushed.length === 1,
  "what is in the hand will do instead of money",
);
for (const id of ["beer", "flask", "teraglogi", "smokes"]) {
  const drinker = player(hx, hz, 50, { carry: { hand: { item: id, sips: 2 } } });
  run(drinker, 1);
  ok(trulli.label(drinker) === "Pay the witches €2" && trulli.deal(drinker) && drinker.carry.hand.item === id, `children are not given a ${id}`);
}
const driving = player(hx, hz, 50);
driving.player.mode = "drive";
run(driving, 1);
ok(trulli.label(driving) === null, "nobody is blessed through a car window");
running = null;
run({ ...s, time: happening.end + 5, twig: undefined }, 1);
ok(trulli.label(state) === null, "when the day is over they are gone");
trulli.dispose();
ok(!extras.length, "nothing is left behind");

const gear = new M.WitchGear();
const tris = gear.group.children.reduce((n, m) => n + ((m.geometry.index?.count ?? m.geometry.attributes.position.count) / 3) * m.instanceMatrix.count, 0);
ok(tris < 9000 && gear.group.children.length === 7, `their clothes cost ${Math.round(tris)} triangles in 7 draws`);

console.log(bad ? `${bad} FAILED` : "ALL OK");
process.exit(bad ? 1 : 0);
