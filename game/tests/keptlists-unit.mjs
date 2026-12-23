import { build } from "./helpers/build.mjs";
import { bodiesNear } from "./helpers/bodiesNear.mjs";
import { installBrowserStubs, installStorageStub } from "./helpers/browser.mjs";

const out = await build({
  stdin: {
    contents: [
      `import "./src/render/flagSim.ts";`,
      `export { Rules } from "./src/events/rules.ts";`,
      `export { Vehicles } from "./src/npc/vehicles.ts";`,
      `export { NpcSystem } from "./src/npc/index.ts";`,
      `export { QuestSystem } from "./src/quests/index.ts";`,
      `export { newState } from "./src/sim/state.ts";`,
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
installBrowserStubs();
installStorageStub();
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const at = (id, x) => ({ id, x, z: 0, r: 0.3 });
const ids = (list) => list.map((e) => e.id).join();

{
  const rules = new M.Rules({});
  const DAY = 1440;
  const days = new Map();
  const happening = (day, k) => ({ id: `${day}:${k}`, kind: k % 2 ? "storm" : "aurora", start: day * DAY + k * 170, end: day * DAY + k * 170 + 130 + k * 25 });
  rules.plan = (day) => {
    if (!days.has(day)) days.set(day, day < 0 ? [] : Array.from({ length: 9 }, (_, k) => happening(day, k)));
    return days.get(day);
  };
  const plain = (now) => {
    const d = Math.floor(now / DAY) + 1;
    return [...rules.plan(d - 1).filter((h) => h.end > now - 60), ...rules.plan(d)];
  };
  let wrong = 0,
    lists = new Set();
  const look = (now) => {
    const list = rules.around(now);
    lists.add(list);
    if (ids(list) !== ids(plain(now))) wrong++;
    const live = plain(now).find((h) => now >= h.start && now < h.end && h.kind === "storm") ?? null;
    if (rules.active(now, "storm") !== live) wrong++;
  };
  for (let now = 0; now < 3 * DAY; now += 0.25) look(now);
  ok(wrong === 0, `three days of the programme, looked at every quarter of a minute (${wrong} wrong)`);
  ok(lists.size < 30, `out of few lists (${lists.size})`);
  for (const now of [2 * DAY + 200, 2 * DAY + 5, DAY + 700, DAY + 1, 2 * DAY + 30]) look(now);
  ok(wrong === 0, "also when the clock is set back");
  days.get(2).push(happening(2, 9));
  look(2 * DAY + 30);
  days.set(1, [happening(1, 8)]);
  look(2 * DAY + 30);
  ok(wrong === 0, "and when a day's plan changes");
}

{
  const car = (id, active = true) => ({ id, active });
  const traffic = Object.assign(Object.create(M.Vehicles.prototype), {
    list: [car("a"), car("b", false), car("c")],
    groomers: [car("g")],
    police: car("p"),
    props: [car("x"), car("y")],
  });
  const mine = [];
  ok(ids(traffic.activeTrafficCars(mine)) === "a,c,g,p,x,y", "the cars about, in order");
  traffic.list[0].active = traffic.props[1].active = false;
  traffic.police = null;
  ok(ids(traffic.activeTrafficCars(mine)) === "c,g,x" && mine.length === 3, "a kept list forgets those that left");
}

{
  const npcs = Object.assign(Object.create(M.NpcSystem.prototype), {
    enabled: true,
    ctx: {
      bodies: [
        { id: "a", r: 0.3 },
        { id: "car", r: 2 },
        { id: "b", r: 0.3 },
      ],
    },
    skiers: { moving: (l) => l.push({ id: "s" }) },
  });
  const mine = [];
  ok(ids(npcs.hittables(mine)) === "a,b,s", "people who can be hit, and skiers after them");
  npcs.ctx.bodies.length = 1;
  ok(ids(npcs.hittables(mine)) === "a,s", "a kept list forgets those that left");
  const seen = (reach) => ids(near.hittablesNear(0, 0, reach, mine));
  const near = Object.assign(Object.create(M.NpcSystem.prototype), {
    enabled: true,
    close: [],
    ctx: { bodies: [at("far", 40), at("near", 3), { ...at("driver", 1), role: "driver" }, at("next", 2)] },
    skiers: { moving: (l) => l.push({ id: "s" }) },
  });
  near.bodiesNear = bodiesNear(near.ctx.bodies);
  ok(seen(4) === "near,next,s" && seen(50) === "far,near,next,s", "or only those near a point, in the same order");
  npcs.enabled = false;
  ok(npcs.hittables(mine).length === 0, "and is empty without people");
}

{
  const giver = (id, x) => ({ id, x, z: 0, rx: x, rz: 0 });
  const open = new Set(["guide", "herder", "tourist"]);
  const q = Object.assign(Object.create(M.QuestSystem.prototype), {
    givers: [giver("tourist", 90), giver("guide", 10), giver("herder", 40)],
    offers: { t: 0, of: null, quests: 0, list: [] },
    offered: (_s, def) => open.has(def.giver),
  });
  const s = M.newState(0, 0);
  s.player.x = s.player.z = 0;
  const offers = (dt = 0.05, who = s) => ids(q.nearestOffers(dt, who));
  ok(offers() === "guide,herder", "the two nearest who offer something");
  open.delete("guide");
  let late = 0;
  while (offers() !== "herder,tourist" && late < 100) late++;
  ok(late <= 5, `a mark follows within a quarter of a second (${late} frames of 50 ms)`);
  s.quests.active.push({ id: "avanto" });
  open.delete("herder");
  ok(offers(0) === "tourist", "and at once when a quest is taken");
  open.add("guide");
  ok(offers(0, structuredClone(s)) === "guide,tourist", "or another character is played");
}

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
