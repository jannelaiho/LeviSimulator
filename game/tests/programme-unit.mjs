import { build } from "./helpers/build.mjs";
import { installBrowserStubs, installStorageStub } from "./helpers/browser.mjs";
import { readVillage } from "./helpers/village.mjs";

const out = await build({
  stdin: {
    contents: [
      `import "./src/render/flagSim.ts";`,
      `export { Rules, DERBY_GRID, grazing, startPlace } from "./src/events/rules.ts";`,
      `export { DERBY_HEAT, DERBY_HERDER, DERBY_LINEUP } from "./src/events/derbyRun.ts";`,
      `export { slalomField, bigairField, raceOrder, raceOrderOn, REINDEER_ODDS } from "./src/events/schedule.ts";`,
      `export { newState } from "./src/sim/state.ts";`,
      `export { EventJoin } from "./src/events/join.ts";`,
      `export { EventSystem } from "./src/events/index.ts";`,
      `export { DerbyScene } from "./src/events/derbyScene.ts";`,
      `export { derbyFromWire, derbyOf, JK, joinFromWire, joinToWire } from "./src/bus/wire.ts";`,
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
const g = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const happening = (kind, start, end, id = `3:${kind}:0`) => ({ id, kind, title: kind, place: "", blurb: "", x: 0, z: 0, start, end, announce: -1 });
const rulesWith = (places, h) => {
  const rules = new g.Rules(places);
  rules.around = () => [h];
  rules.plan = () => [h];
  return rules;
};
const texts = (s) => s.events.map((e) => e.text).join(" ");
const DAY3 = 2 * 1440;

{
  const gates = [{ x: 0, z: 50 }];
  const h = happening("slalom", 0, 1e9);
  const rules = rulesWith({ slalom: { gates, start: [0, 0], finish: [0, 100], path: { total: 105 } } }, h);
  const s = g.newState();
  const field = g.slalomField(h, 105);
  const race = (seconds) => {
    rules.state(s).run = { id: h.id, t: seconds, next: 1, missed: 0, still: 0 };
    Object.assign(s.player, { x: 0, z: 95, mode: "ski" });
    const before = s.stats.money;
    rules.tickSlalom(s, 0, []);
    return s.stats.money - before;
  };
  ok(race(field[1].t + 0.01) === 40, "slalom: third place pays its prize");
  ok(race(field[1].t + 0.01) === 0, "slalom: the same place again pays nothing");
  ok(race(field[0].t - 0.01) === 110, "slalom: a win after a third place pays up to the winner's prize");
  ok(race(field[0].t + 0.01) === 0 && race(1) === 0, "slalom: nothing is paid after the first prize");
}

{
  const h = happening("bigair", 0, 1e9);
  const rules = rulesWith({}, h);
  const s = g.newState();
  s.player.mode = "ski";
  const air = { id: h.id, phase: "air", tries: 1, t: 0, airT: 0, flip: 0, spin: 0, prevD: 0, best: 0, paid: false, last: null };
  const field = g.bigairField(h);
  const jump = (best) => {
    air.best = best;
    const before = s.stats.money;
    rules.scoreJump(s, h, air);
    return s.stats.money - before;
  };
  ok(jump(field[1].score - 0.25) === 50, "Big Air: third place pays its prize");
  ok(jump(field[0].score + 0.5) === 150, "Big Air: a win after a third place pays up to the winner's prize");
  ok(jump(field[0].score + 1) === 0, "Big Air: the winner is paid once");
}

{
  const wins = g.REINDEER_ODDS.map(() => 0);
  const DAYS = 20000;
  for (let day = 1; day <= DAYS; day++) wins[g.raceOrderOn(day)[0]]++;
  const back = g.REINDEER_ODDS.map((odds, i) => (wins[i] / DAYS) * odds);
  ok(
    back.every((b) => b > 0.75 && b < 1),
    `reindeer race: every bet pays back a little less than it costs over time (${back.map((b) => b.toFixed(2)).join(" ")})`,
  );
}

{
  const h = happening("reindeer", DAY3 + 840, DAY3 + 900);
  const winner = g.raceOrder(h)[0];
  const later = (deer, now) => {
    const rules = rulesWith({ field: { stand: [0, 0] } }, h);
    const s = g.newState();
    s.time = now;
    rules.state(s).bet = { id: h.id, deer, amount: 20 };
    const before = s.stats.money;
    rules.settleMissedBet(s, now);
    const paid = s.stats.money - before;
    rules.settleMissedBet(s, now);
    return { paid, twice: s.stats.money - before !== paid, bet: rules.state(s).bet, text: texts(s) };
  };
  const won = later(winner, h.end + 60);
  ok(won.paid === 20 * g.REINDEER_ODDS[winner] && !won.twice && !won.bet, "a winning bet is paid once when the clock skips the race");
  const lost = later((winner + 1) % 6, h.end + 60);
  ok(lost.paid === 0 && !lost.bet && /reindeer feed/.test(lost.text), "a losing bet is settled when the clock skips the race");
  ok(later(winner, h.start + 5).bet !== null, "a bet waits while its race is still on");

  const world = 624000;
  const online = { ...h, id: `${world + 3}:reindeer:0`, wofs: world * 1440 };
  const held = (bet, shift, now, plan) => {
    const rules = rulesWith({ field: { stand: [0, 0] } }, h);
    rules.shift = shift;
    rules.plan = plan;
    const s = g.newState();
    rules.state(s).bet = { id: bet, deer: 0, amount: 20 };
    rules.settleMissedBet(s, now);
    return !!rules.state(s).bet;
  };
  const during = h.start + 5;
  const offlinePlan = (day) => (day === 3 ? [h] : []);
  ok(
    held(online.id, world, during, () => [online]),
    "an online bet waits for its race",
  );
  ok(held(online.id, 0, during, offlinePlan), "a dropped connection does not settle an online bet");
  ok(
    held(h.id, world, during, () => [online]),
    "coming online does not settle an offline bet",
  );
  ok(!held(online.id, world, h.end + 5, () => [online]), "back online after the race the bet is settled");
  ok(!held(online.id, world + 5, during, () => []), "a bet from days ago is settled");
}

{
  const h = happening("sculpture", 0, 60);
  const rules = rulesWith(
    {
      sculptures: [
        [0, 0],
        [30, 0],
      ],
    },
    h,
  );
  const s = g.newState();
  s.time = 30;
  Object.assign(s.player, { x: 1, z: 0, mode: "walk" });
  const vote = () => {
    const fun = s.stats.fun;
    rules.act(s, []);
    return s.stats.fun - fun;
  };
  rules.attend = () => {};
  ok(vote() > 0, "the first sculpture vote is fun");
  ok(rules.action(s) === null, "the vote already given is not offered again");
  s.player.x = 30;
  ok(/Vote/.test(rules.action(s)?.label) && vote() === 0 && rules.state(s).vote.pick === 1, "a vote can be moved, for no more fun");
}

{
  const at = (kind, act, places) => {
    const h = happening(kind, 0, 1e9);
    const rules = rulesWith(places, h);
    const s = g.newState();
    s.stats.hasSkis = true;
    return [0, 1, 2, 3, 4].map((slot) => {
      rules.startSlot = (spots) => (spots.length === 5 ? slot : NaN);
      const commands = [];
      rules[act](s, h, rules.state(s), commands);
      return commands.find((c) => c.type === "teleport");
    });
  };
  const apart = (spots) => spots.every((a, i) => spots.every((b, j) => i === j || Math.hypot(a.x - b.x, a.z - b.z) > 1.3));
  ok(apart(at("bigair", "actBigair", { kicker: { start: [0, 0], dir: [0, 1] } })), "Big Air: players start side by side");
  const slalom = { start: [0, 0], gates: [], path: { at: () => [0, 3, 0, 1] } };
  ok(apart(at("slalom", "actSlalom", { slalom })), "slalom: players start side by side");
}

{
  const loop = {
    total: 100,
    pts: [
      [0, 0],
      [0, 100],
    ],
    at: (_s, o = [0, 0, 0, 0]) => Object.assign(o, [500, 500, 0, 1]),
  };
  const h = happening("derby", DAY3, DAY3 + 90);
  const rules = rulesWith({ derby: { start: [0, 0], dir: [0, 1], loop, tent: [0, 0] } }, h);
  let clock = 10 * g.DERBY_HEAT + 50;
  rules.clock = () => clock;
  const s = g.newState();
  s.time = h.end - 1;
  s.player.mode = "walk";
  let placeOf = null;
  rules.startSlot = (_places, of) => ((placeOf = of), 1);
  s.player.x = 14;
  rules.actDerby(s, h, rules.state(s), []);
  ok(typeof placeOf === "function", "the derby asks for a place no sleigh holds");
  rules.stepSled(s, 0.1);
  ok(!!rules.state(s).sled, "signing up far from the start line does not let go of the reins");
  s.time = h.end + 20;
  clock = 11 * g.DERBY_HEAT + g.DERBY_LINEUP + 1;
  rules.stepSled(s, 0.1);
  ok(!!rules.state(s).sled && rules.inHeat(s, h), "a heat signed up for in time is still run after the derby closes");
  clock = 12 * g.DERBY_HEAT;
  rules.stepSled(s, 0.1);
  ok(!rules.state(s).sled && /[Dd]id not finish/.test(texts(s)), "that heat still ends");
}

{
  const places = [
    [0, 0],
    [1.4, 0],
    [-1.4, 0],
  ];
  const on = (...spots) => spots.map(([x, z], i) => ({ id: 100 + i, x, z }));
  const place = (others, me = { id: 1, x: 60, z: 0 }) => g.startPlace(places, me, others);
  ok(place([]) === 0, "an empty start gives the first place");
  ok(place(on([20, 0], [0, 9])) === 0, "bystanders do not matter");
  ok(place(on([0.2, 0])) === 1, "a place somebody stands on is skipped");
  ok(place(on([0, 0], [1.4, 0], [-1.4, 0])) === 0, "a full start still gives a place");
  ok(place([...on([0, 0]), { id: 2, x: 61, z: 0 }], { id: 7, x: 60, z: 0 }) === 2, "friends who sign up in the same moment part, also when a place is taken");
  ok(place([{ id: 2, x: 61, z: 0 }], { id: 7, x: 60, z: 0 }) === 1, "the second of two friends takes the second place");
  const early = { id: 7, x: 0, z: 0, ready: false };
  ok(
    place([early], { id: 2, x: 5, z: 0 }) === 0 && place([{ id: 2, x: 5, z: 0, ready: false }], early) === 1,
    "one who stands on a place, but signs up only now, and a friend part",
  );
  const friend = (vcol) => new Map([[9, { cur: { x: 0, z: 0, interior: "", mode: "walk", vcol } }]]);
  const slot = (vcol, placeOf) =>
    g.EventSystem.prototype.startSlot.call(
      { lastState: { player: { x: 5, z: 0 } } },
      { selfId: 1, client: { isOnline: true }, remotes: { map: friend(vcol) } },
      places,
      placeOf,
    );
  const reins = g.joinToWire(g.JK.derby);
  ok(slot(0, () => -1) === 0 && slot(reins, () => -1) === 1 && slot(0) === 1, "only a sleigh holds a place in the derby, a skier holds one elsewhere");
  ok(slot(reins, () => 2) === 0, "a sleigh that is still on its way holds the place it drives to");
  ok(place([{ ...early, ready: true }], { id: 7, x: 5, z: 0 }) === 1, "a sleigh on a place holds it");
}

{
  const reins = g.joinToWire(g.JK.derby);
  const friend = (id, more = {}, cur = {}) => ({
    id,
    visible: true,
    muted: false,
    velocityX: 3,
    velocityZ: -4,
    ...more,
    cur: { x: id, z: 2, yaw: 0, mode: "walk", interior: "", vcol: reins, ...cur },
  });
  const room = { me: 0, friends: [], friendCount: 0 };
  const meet = (list) => {
    g.DerbyScene.prototype.meetFriends.call({ net: { selfId: 4, remotes: { list } }, rules: { sledRoom: room } });
    return room.friends.slice(0, room.friendCount).map((f) => f.id);
  };
  const seen = meet([
    friend(7),
    friend(8, { visible: false }),
    friend(9, { muted: true }),
    friend(10, {}, { vcol: 0 }),
    { ...friend(11), cur: null },
    friend(12),
  ]);
  ok(seen.join() === "7,12" && room.me === 4, "my sleigh makes room for the friends in the derby whom I see, and for nobody else");
  const [f] = room.friends;
  ok(f.x === 7 && f.z < 2 && f.vx === 3 && f.vz === -4 && f.yields, "a friend's sleigh is where it is drawn, a little ahead of them, with their speed");
  ok(meet([friend(12)]).join() === "12" && meet([]).length === 0, "a friend who lets go of the reins is no longer in the way");
}

{
  const { places } = await readVillage();
  const rules = new g.Rules(places);
  const from = -g.DERBY_LINEUP - 1;
  const wrong = [];
  for (let wait = from; wait < 0; wait += 0.05)
    for (const late of [0, 0.1, 0.25, 0.5, 0.75])
      g.DERBY_GRID.forEach((_, slot) => {
        const [x, z] = rules.derbyGrid(slot, wait - late);
        const taken = rules.derbyPlaceOf({ x, z }, wait);
        if (taken !== slot) wrong.push(`${slot} as ${taken} at ${wait.toFixed(1)} s, ${late} s late`);
      });
  ok(!wrong.length, `a sleigh that drives up is known by its place, also when it is seen late (${wrong.length} wrong: ${wrong.slice(0, 3).join("; ")})`);
  const [x, z] = rules.derbyGrid(1);
  ok(
    rules.derbyPlaceOf({ x, z }, -60) === 1 && rules.derbyPlaceOf({ x: x + 40, z }, -60) === -1,
    "one who already stands at the line holds that place, one far off none",
  );
}

{
  const places = [0, 1.4, -1.4, 2.8, -2.8].map((x) => [x, 0]);
  const SEEN_AFTER_MS = 300;
  // friends in `waiting` took their places long ago; the rest sign up `gaps` ms after one another
  const shared = (office, waiting, order, gaps) => {
    const taken = new Map();
    let now = 0;
    const signUp = (id) => {
      const others = [...waiting, ...order]
        .filter((o) => o !== id)
        .map((o) => {
          const t = taken.get(o);
          const seen = t && now - t.at > SEEN_AFTER_MS;
          return { id: o, x: seen ? places[t.place][0] : office + o * 0.5, z: 0 };
        });
      taken.set(id, { at: now, place: g.startPlace(places, { id, x: office + id * 0.5, z: 0 }, others) });
    };
    for (const id of waiting) {
      signUp(id);
      now += 10_000;
    }
    order.forEach((id, i) => {
      now += i ? gaps[(i - 1) % gaps.length] : 0;
      signUp(id);
    });
    return new Set([...taken.values()].map((t) => t.place)).size < taken.size;
  };
  const orders = (ids) => (ids.length < 2 ? [ids] : ids.flatMap((id) => orders(ids.filter((i) => i !== id)).map((rest) => [id, ...rest])));
  const all = orders([1, 2, 3, 4, 5]);
  const paces = [[0], [100], [200], [400], [100, 400], [400, 100], [200, 200, 0]];
  for (const [name, office] of [
    ["beside the start", 10],
    ["far from the start", 300],
  ])
    for (const waiting of [0, 1, 2])
      ok(
        !all.some((ids) => paces.some((gaps) => shared(office, ids.slice(0, waiting), ids.slice(waiting), gaps))),
        `five friends who sign up ${name}, ${waiting} of them long before, never share a place`,
      );
}

{
  const D = (await readVillage()).places.derby;
  const rules = new g.Rules({ derby: D });
  const grid = g.DERBY_GRID.map((_, i) => rules.derbyGrid(i));
  ok(
    grid.every(([x, z]) => rules.offCourse(x, z) < 8),
    "every derby place is on the course, so nobody starts at half speed",
  );
  const herder = [0, 1].map((k) => D.tent[k] + (D.start[k] - D.tent[k]) * g.DERBY_HERDER);
  const clear = grid.every(([x, z]) => {
    for (let d = 0; d < 25; d += 0.25) if (Math.hypot(x + D.dir[0] * d - herder[0], z + D.dir[1] * d - herder[1]) < 2) return false;
    return true;
  });
  ok(clear, "no derby place drives through the herder");
  ok(
    grid.every((a, i) => grid.every((b, j) => i === j || Math.hypot(a[0] - b[0], a[1] - b[1]) > 3.5)),
    "sleighs in one heat start apart",
  );
}

{
  const h = happening("reindeer", DAY3 + 840, DAY3 + 900);
  const bets = (old, money) => {
    const rules = rulesWith({}, h);
    const s = g.newState();
    s.stats.money = money;
    rules.state(s).bet = { id: old, deer: 2, amount: 20 };
    rules.actReindeer(s, h, rules.state(s));
    return { money: s.stats.money, bet: rules.state(s).bet, text: texts(s) };
  };
  const swapped = bets("624003:reindeer:0", 0);
  ok(swapped.money === 0 && swapped.bet.id === h.id && /back/.test(swapped.text), "a new bet gives back the one still open on the other day count");
  ok(bets(h.id, 5).money === 5, "moving a bet costs nothing");
}

{
  const { JK, joinToWire, joinFromWire, derbyFromWire } = g;
  ok(derbyFromWire(joinToWire(JK.derby)) === 0, "a friend's sleigh is told apart on the wire");
  ok(
    derbyFromWire(joinToWire(JK.derby, 60)) === 0.6 && joinFromWire(joinToWire(JK.derby, 60)).kind === JK.derby,
    "it says how far down the reindeer's head is",
  );
  const others = [0, ...[JK.bus, JK.coach, JK.torch, JK.lie, JK.sparkler].map((k) => joinToWire(k, 60)), 0x500006, 0x600006, 0x700006, 0xff0006];
  ok(
    others.every((v) => derbyFromWire(v) === -1),
    "nothing else, nor the previous client, counts as a sleigh",
  );
  const friend = (mode, vcol, interior = "") => g.derbyOf({ mode, vcol, interior });
  ok(friend("walk", joinToWire(JK.derby)) === 0 && friend("walk", joinToWire(JK.derby), "bar") === -1, "a friend's sleigh is drawn outdoors only");
  ok(derbyFromWire(0x1f2a36) >= 0 && friend("drive", 0x1f2a36) === -1, "the paint of a friend's car is not a sleigh");
  const happenings = { sled: { stop: 1.2 } };
  const join = new g.EventJoin({ getState: () => ({ happenings }), wheels: { equipExtras: [] } }, {});
  const said = join.local();
  ok(derbyFromWire(joinToWire(said.kind, said.lift * 100)) === 1, "who drives a sleigh in the derby says so, and that the reindeer eats");
  happenings.sled = null;
  ok(join.local() === null, "and stops when the drive is over");
  ok(joinToWire(JK.derby, 127) < 0x800000, "the server takes the value");
  ok(g.grazing(0) === 0 && g.grazing(1.2) === 1 && g.grazing(0.1) < 0.5 && g.grazing(2.45) < 0.5, "the reindeer lowers its head to eat and lifts it again");
}

{
  const liesAfter = (dx) => {
    const lie = { t: 0, x: 10, z: 20, yaw: 0, fun: 0, best: 0, shot: null, said: false };
    const join = Object.assign(Object.create(g.EventJoin.prototype), {
      time: 0,
      sparkUntil: 0,
      lie,
      bus: {},
      o: { rules: { active: (_t, kind) => kind === "aurora" }, lastShot: () => null, toast() {} },
    });
    const s = { time: 0, stats: { fun: 0 }, player: { mode: "walk", x: 10 + dx, z: 20 } };
    join.tick(s, 0.02);
    return { lying: !!join.lie, x: s.player.x };
  };
  const still = liesAfter(0.3);
  ok(still.lying && still.x === 10, "somebody watching the lights stays on their spot");
  const gone = liesAfter(9);
  ok(!gone.lying && gone.x === 19, "somebody moved elsewhere gets up there and is not pulled back");
}
{
  const h = happening("torch", 0, 100);
  const leaves = (seconds, change) => {
    const told = [];
    const rules = { around: () => [h], active: () => null, P: { torch: { base: [0, 900], path: { total: 1000, at: (_d, o) => o.fill(0) } } } };
    const join = Object.assign(Object.create(g.EventJoin.prototype), {
      time: 0,
      sparkUntil: 0,
      lie: null,
      bus: {},
      stats: { torchScore: -1 },
      torch: { id: h.id, lit: true, total: 0, inLine: 0, done: false },
      o: { rules, toast: (t) => told.push(t) },
    });
    const s = { time: 10, stats: { fun: 0 }, player: { mode: "ski", x: 0, z: 0 } };
    for (let t = 0; t < seconds; t++) join.tick(s, 1);
    const before = told.length;
    change(s);
    join.tick(s, 1);
    join.tick(s, 1);
    return `${before} ${told.length} ${s.stats.fun} ${join.stats.torchScore} ${join.torch.lit}`;
  };
  const indoors = (s) => (s.interior = { id: "v3" });
  ok(leaves(30, indoors) === "0 1 10 100 false", `leaving the torch run late still counts it, once (${leaves(30, indoors)})`);
  ok(leaves(30, (s) => (s.time = h.end)) === "0 1 10 100 false", "so does being on the slope when it ends");
  ok(leaves(10, indoors) === "0 0 0 -1 false", "leaving it at once does not");
}

if (bad) process.exit(1);
