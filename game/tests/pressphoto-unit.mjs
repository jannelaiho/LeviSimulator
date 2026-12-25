// Pictures sold to the village paper: what the camera finds, what it pays, and that nobody can sell the same thing twice a day.
import { installBrowserStubs } from "./helpers/browser.mjs";
installBrowserStubs();
const { bundleWorld } = await import("./helpers/world.mjs");
const M = await bundleWorld(`
export * from "./src/pressphoto/rules.ts";
export { inPicture } from "./src/pressphoto/frame.ts";
export { weather } from "./src/render/weather.ts";
export { newState, day } from "./src/sim/state.ts";
export { turnClockBack } from "./src/net/clockBack.ts";
export * as THREE from "three";
`);
const { THREE } = M;

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

ok(M.quality(0.4, 0, 0) === 1, "a close picture in the middle is as good as it gets");
ok(M.quality(0.1, 0, 0) < 0.5 && M.quality(0.1, 0, 0) > 0, "a small one is worse");
ok(M.quality(0.3, 0.8, 0) < 1, "so is one near the edge");
ok(M.quality(0.8, 0, -1) > 0.8, "something big that fills the picture may have its middle outside it");
ok(M.quality(0.01, 0, 0) === 0 && M.quality(0.1, 1, 0) === 0, "a speck or something cut off is nothing");

const plain = [1, 2, 3, 4, 5].find((d) => M.wantedOn(d) !== "reindeer");
const wish = [1, 2, 3, 4, 5].find((d) => M.wantedOn(d) === "reindeer");
ok(M.priceOf("reindeer", "", 1, wish) === 3 * M.priceOf("reindeer", "", 1, plain), "the picture wanted today pays three times as much");
ok(M.priceOf("bear", "", 0.1, plain) < M.priceOf("bear", "", 0.9, plain), "a better picture pays more");
ok(new Set([1, 2, 3, 4, 5].map(M.wantedOn)).size === M.WANTED.length, "every wish gets its day");
ok(
  [1, 2, 3, 4, 5, 6].every((d) => M.wantedOn(d) !== M.wantedOn(d + 1)),
  "and never two days running",
);

{
  const s = M.newState();
  const m0 = s.stats.money;
  ok(M.keepShot(s, { key: "hare", title: "", pay: 20 }) === "new", "a first picture is kept");
  ok(M.keepShot(s, { key: "hare", title: "", pay: 15 }) === "worse" && M.rollPay(s) === 20, "a worse one of the same is not");
  ok(M.keepShot(s, { key: "hare", title: "", pay: 30 }) === "better" && s.press.roll.length === 1 && M.rollPay(s) === 30, "a better one takes its place");
  M.keepShot(s, { key: "bear", title: "", pay: 100 });
  const sold = M.sellRoll(s);
  ok(sold[0].key === "bear" && s.stats.money === m0 + 130 && !s.press.roll.length, "all are sold at once, the dearest first");
  ok(!M.sellRoll(s).length && s.stats.money === m0 + 130, "selling again pays nothing");
  ok(M.keepShot(s, { key: "hare", title: "", pay: 35 }) === "sold" && !s.press.roll.length, "the paper takes no second hare today");
  s.time += 600;
  M.turnClockBack(s, 500);
  ok(M.soldToday(s, "hare"), "joining a room does not let it be sold again");
  s.time += 1440 - 600 - 1;
  ok(M.soldToday(s, "hare"), "nor does it before a whole day has gone");
  s.time += 2;
  ok(!M.soldToday(s, "hare") && M.keepShot(s, { key: "hare", title: "", pay: 35 }) === "new", "a day later it does");
}
{
  const s = M.newState();
  s.time = 1440 * (plain - 1) + 600;
  const both = [
    { key: "bear", title: "", good: 1 },
    { key: "fox", title: "", good: 1 },
  ];
  ok(M.bestShot(s, both).key === "bear" && M.bestShot(s, []) === null, "of two animals in a picture the dearer counts");
  M.keepShot(s, M.bestShot(s, both));
  ok(M.bestShot(s, both).key === "fox", "but not when it waits to be sold already");
  M.sellRoll(s);
  ok(M.bestShot(s, both).key === "fox", "nor when the paper has it");
}
{
  const s = M.newState();
  s.time = 1440 * (plain - 1) + 600;
  const poor = M.bestShot(s, [{ key: "bear", title: "", good: 0.1 }]);
  M.keepShot(s, poor);
  const next = M.bestShot(s, [
    { key: "bear", title: "", good: 1 },
    { key: "fox", title: "", good: 1 },
  ]);
  ok(next.key === "bear" && next.pay > poor.pay, "a much better bear beats a first fox");
}
for (let d = 1; d <= 5; d++) {
  const s = M.newState();
  s.time = 1440 * (d - 1) + 600;
  const key = M.wantedOn(M.day(s));
  ok(M.bestShot(s, [{ key, title: "", good: 1 }]).pay === 3 * M.subjectOf(key, "").pay, `day ${d} pays three times for what the case asks for`);
}
{
  const s = M.newState();
  const eve = [5, 6, 7, 8, 9].find((d) => M.wantedOn(d + 1) === "hare");
  s.time = 1440 * eve - 60;
  for (const key of ["hare", "bear"]) M.keepShot(s, { key, title: "", pay: 20 });
  M.sellRoll(s);
  ok(M.soldToday(s, "hare") && M.soldToday(s, "bear"), "both are sold for the evening");
  s.time += 120;
  ok(!M.soldToday(s, "hare") && M.soldToday(s, "bear"), "after midnight the paper takes what the new day wants, and nothing else");
  M.keepShot(s, { key: "hare", title: "", pay: 60 });
  M.sellRoll(s);
  s.time += 1200;
  ok(M.soldToday(s, "hare"), "but once that day");
}
{
  const s = M.newState();
  const eve = [5, 6, 7, 8, 9].find((d) => M.wantedOn(d + 1) === "hare");
  const hare = { key: "hare", title: "", good: 1 };
  const plainPay = M.subjectOf("hare", "").pay;
  s.time = 1440 * eve - 60;
  M.keepShot(s, M.bestShot(s, [hare]));
  ok(M.rollPay(s) === plainPay, "the evening before, a hare pays the usual");
  s.time += 120;
  const back = JSON.parse(JSON.stringify(s));
  M.cleanPress(back);
  const m0 = back.stats.money;
  ok(M.rollPay(back) === 3 * plainPay, "kept until its day, it pays three times, also after a reload");
  M.sellRoll(back);
  ok(back.stats.money === m0 + 3 * plainPay && M.soldToday(back, "hare"), "and that is the day's hare");
  M.keepShot(s, M.bestShot(s, [hare]));
  s.time += 1440;
  ok(M.rollPay(s) === 3 * plainPay, "nothing promised is taken back the day after");
}
{
  const s = M.newState();
  const d = [5, 6, 7, 8, 9].find((d) => M.wantedOn(d) === "hare");
  s.time = 1440 * (d - 1) + 30;
  M.keepShot(s, M.bestShot(s, [{ key: "hare", title: "", good: 1 }]));
  M.sellRoll(s);
  s.time += 270;
  M.turnClockBack(s, 120);
  const back = JSON.parse(JSON.stringify(s));
  M.cleanPress(back);
  ok(M.soldToday(s, "hare") && M.soldToday(back, "hare"), "a clock set back does not open the day's offer again, nor does a reload");
}
{
  const s = M.newState();
  const wish = (key) => M.bestShot(s, [{ key, title: "", good: 1 }]);
  const [first, second] = [M.wantedOn(8), M.wantedOn(9)];
  s.time = 1440 * 8 - 60;
  M.keepShot(s, wish(first));
  M.sellRoll(s);
  s.time += 70;
  M.keepShot(s, wish(second));
  M.turnClockBack(s, 40);
  M.sellRoll(s);
  ok(M.soldToday(s, first), "set back over midnight, the day before does not buy its picture twice");
  s.time += 40;
  ok(M.soldToday(s, second), "nor does the new day, whose picture was sold before midnight");
  s.time += 1440;
  ok(!M.soldToday(s, M.wantedOn(10)), "the day after has its own");
}
{
  const s = M.newState();
  M.sellRoll(s);
  ok(!s.press.sales, "nothing sold is no sale");
  M.keepShot(s, { key: "hare", title: "", pay: 20 });
  M.sellRoll(s);
  const back = JSON.parse(JSON.stringify(s));
  M.cleanPress(back);
  ok(s.press.sales === 1 && back.press.sales === 1, "a sale is counted, also after a reload");
}
{
  const s = M.newState();
  M.keepShot(s, { key: "event:slalom", title: "Slalom race", pay: 60 });
  const back = JSON.parse(JSON.stringify(s));
  M.cleanPress(back);
  ok(M.rollPay(back) === 60, "unsold pictures survive a reload");
  back.press = {
    roll: [null, { key: "hare", title: "", pay: 1e9 }, { key: "x", title: "", pay: 5 }, { key: "fox", title: "", pay: 9 }, { key: "fox", title: "", pay: 9 }],
    sold: { hare: "x", bear: 1e9 },
    sales: "a",
  };
  M.cleanPress(back);
  ok(M.rollPay(back) === 9 && back.press.sold.bear === back.time && !("hare" in back.press.sold) && back.press.sales === 0, "a broken save is put right");
  back.press = 5;
  M.cleanPress(back);
  ok(M.rollPay(back) === 0, "even one that is no list at all");
}

const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 4000);
camera.position.set(0, 1.6, 0);
let bodies = [];
let animals = [];
let stage = [];
let wall = () => false;
let ground = () => 0;
let friends = [];
const ctx = {
  camera,
  scene: { fog: null },
  world: { heightAt: (x, z) => ground(x, z), shotBlocked: (x, z, h) => h < 2.2 && wall(x, z, 0), collide: (p, _r, y) => wall(p.x, p.z, y) },
  npcs: { shootable: () => bodies, forest: { eachAnimal: (see) => animals.forEach((a) => see(...a)) } },
  get: (n) => (n === "net" ? { remotes: { map: new Map(friends.map((f, i) => [i, f])) } } : { eachOnStage: (_t, see) => stage.forEach((e) => see(...e)) }),
  maybe: () => undefined,
};
const s = M.newState();
s.interior = null;
const keys = () =>
  M.inPicture(ctx, s)
    .map((f) => f.key)
    .sort()
    .join();
M.weather.aurora = 0;
const deer = { kind: "deer", x: 0, y: 0, z: -6, r: 0.6, h: 1.5 };
const skier = (o) => ({ kind: "person", x: 1, y: 0, z: -7, r: 0.4, h: 1.8, v: 8, fallT: 0, plough: false, ...o });
ok(keys() === "", "an empty picture sells nothing");
bodies = [deer];
ok(keys() === "reindeer", "a reindeer ahead is in the picture");
bodies = [{ ...deer, z: 6 }];
ok(keys() === "", "one behind the camera is not");
bodies = [deer];
wall = (_x, z) => z < -2 && z > -3;
ok(keys() === "", "nor one behind a wall");
wall = (_x, z, h) => z < -2 && z > -3 && h < 1;
ok(keys() === "reindeer", "a low fence does not hide it");
wall = (_x, z) => z < -5.6;
ok(keys() === "reindeer", "nor does the room it takes itself");
wall = () => false;
ground = (_x, z) => (z < -2 && z > -3 ? 5 : 0);
ok(keys() === "", "a hill does");
ground = () => 0;
bodies = [{ ...deer, kind: "bear" }];
ok(keys() === "bear", "a bear counts");
bodies = [
  { ...deer, kind: "person", role: "dog" },
  { kind: "person", x: 0, y: 0, z: -4, r: 0.4, h: 1.8, fight: { mode: "stagger" } },
];
ok(keys() === "", "a dog of the village and somebody who only staggers do not");
bodies = [];
friends = [{ visible: true, head: { x: 0, y: 1.7, z: -5 } }];
ok(keys() === "friend", "another player counts");
friends = [{ visible: false, head: { x: 0, y: 1.7, z: -5 } }];
ok(keys() === "", "but not one that is not drawn");
friends = [];
bodies = [skier({}), skier({ x: -1, v: 0, fallT: 3 }), skier({ x: 0, v: 0 }), { kind: "person", x: 0, y: 0, z: -4, r: 0.4, h: 1.8 }];
ok(keys() === "crash,skier", "a skier at speed and one in the snow count, somebody standing about does not");
bodies = [{ kind: "person", x: 0, y: 0, z: -4, r: 0.4, h: 1.8, fight: { mode: "angry" } }];
ok(keys() === "fight", "a fight counts");
bodies = [];
animals = [["hare", 0, 0.3, -30]];
const far = M.inPicture(ctx, s)[0]?.good ?? 0;
camera.fov = 15;
camera.updateProjectionMatrix();
ok((M.inPicture(ctx, s)[0]?.good ?? 0) > far * 2, "zooming in makes a better picture");
camera.fov = 60;
camera.updateProjectionMatrix();
animals = [];
stage = [[{ id: "3:slalom:0", kind: "slalom", title: "Slalom race" }, 0, 1.5, -40, 3, 90]];
ok(keys() === "event:slalom", "a happening on stage counts");
ctx.scene.fog = new THREE.Fog(0, 1, 30);
ok(keys() === "", "not in a fog that hides it");
stage = [[{ id: "3:fireworks:0", kind: "fireworks", title: "Fireworks" }, 0, 1.5, -400, 30, 2000]];
ok(keys() === "event:fireworks", "fireworks shine through");
ctx.scene.fog = null;
M.weather.aurora = 0.9;
stage = [];
ok(keys() === "", "northern lights need the camera pointed up");
camera.rotation.x = 0.5;
M.weather.aurora = 0.05;
ok(keys() === "", "a faint glow is nothing");
M.weather.aurora = 0.9;
ok(keys() === "aurora", "and then they count");
s.interior = { id: "v12", x: 0, z: 0, yaw: 0 };
ok(keys() === "", "not from inside a room");

process.exit(bad ? 1 : 0);
