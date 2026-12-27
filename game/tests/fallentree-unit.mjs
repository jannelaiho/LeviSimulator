import { build } from "./helpers/build.mjs";
import { questNet } from "./helpers/questNet.mjs";
import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();

const out = await build({
  stdin: {
    contents: `export { TreeJob } from "./src/fallentree/job.ts"; export * from "./src/fallentree/rules.ts"; export { validTree, TREE_QID } from "./src/fallentree/proto.ts"; export { validQuest } from "./src/net/protocol.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const glue = await build({
  stdin: {
    contents: `export { FallenTree, default as feature } from "./src/fallentree/fallentree.late.feature.ts"; export { KnockNet } from "./src/props/knockNet.ts"; export { missedRenames } from "./src/net/renames.ts"; export { seedDay } from "./src/events/schedule.ts"; export { doneEncounters } from "./src/events/done.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  mainFields: ["module", "main"],
  write: false,
  logLevel: "silent",
});
const R = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
const { validQuest, TREE_QID, validTree, TreeJob, WORK, STROKE, WINDOW, JAM, bonus, sawPhase, HELPED, trunkDistance, trunkEnds, blockers, fee, REACH, TRUNK } =
  R;

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const beat = (n) => n * STROKE;
const j = new TreeJob(600);
ok(j.press(beat(10)) === "hit", "a press on the beat counts");
const mash = new TreeJob(1);
mash.press(beat(4));
ok(mash.press(beat(4) + 0.02) === "jam", "a second press on the same beat jams the saw");
ok(mash.jamLeft(beat(4) + 0.02) > 0 && mash.press(beat(5)) === "none", "a jammed saw ignores presses");
ok(mash.press(beat(4) + 0.02 + JAM + 0.01 + STROKE) !== "none", "the saw frees itself after the jam");
const early = new TreeJob(2);
ok(early.press(beat(3) + STROKE / 2) === "jam" && early.mine === 0, "a press between the ends jams and counts nothing");
const edge = new TreeJob(3);
ok(edge.press(beat(3) + WINDOW - 0.01) === "hit" && edge.press(beat(4) - WINDOW + 0.01) === "hit", "the window is generous at both sides of a turnaround");
ok(j.press(beat(11)) === "hit" && j.work === 2 && j.mine === 2, "the next beat counts");
ok(j.receive("p7", 600, 5) && j.work === 7 && j.mine === 2, "a friend's presses add to mine");
ok(!j.receive("p7", 600, 3) && j.work === 7, "a friend's lower count changes nothing");
ok(j.receive("p8", 600, 4) && j.work === 11, "a second friend adds again");
ok(!j.receive("p9", 601, 15) && j.work === 11, "a message for another tree is ignored");
ok(!j.receive("p9", 600, Number.NaN), "NaN is ignored");
ok(j.receive("p9", 600, 1e9) && j.work === WORK, "the total is capped at the work needed");
ok(j.cleared && j.progress === 1, "friends can clear it");
ok(!j.due(), "two strokes are not enough to be thanked");
ok(j.press(beat(50)) === "none", "a cleared tree cannot be sawn");

ok(sawPhase(0) === 0 && Math.abs(sawPhase(STROKE) - 1) < 1e-9 && Math.abs(sawPhase(STROKE * 2)) < 1e-9, "the saw reaches an end exactly on each beat");

const alone = () => {
  const x = new TreeJob(5);
  let n = 1;
  while (!x.cleared) x.press(beat(n++));
  return n * STROKE;
};
ok(alone() > 10 && alone() < 30, "a lone sawyer needs ten to thirty seconds");
let masher = new TreeJob(6),
  tm = 0;
for (; tm < 30; tm += 0.1) masher.press(tm);
ok(!masher.cleared && masher.mine < 10, "mashing the key gets nowhere");

const race = (n) => {
  const jobs = Array.from({ length: n }, () => new TreeJob(5));
  let t = 0;
  let b = 1;
  while (!jobs[0].cleared && t < 100) {
    t = beat(b++);
    jobs.forEach((x) => x.press(t));
    jobs.forEach((x, i) => {
      const m = x.outgoing(1);
      if (m >= 0) jobs.forEach((y, k) => k !== i && y.receive(`p${i + 1}`, 5, m));
    });
  }
  return t;
};
ok(race(2) < race(1) && race(4) < race(2), "two players clear it faster than one, four faster than two");

const rs = new TreeJob(10);
rs.restore(7);
ok(rs.mine === 7 && rs.work === 7 && rs.outgoing(0.1) === 7, "after a reload my earlier strokes still count here and are told to the others again");
rs.restore(2);
ok(rs.mine === 7, "restoring twice changes nothing");
rs.receive("p3", 10, WORK);
ok(rs.due(), "restored strokes still earn the thanks");
{
  const friend = new TreeJob(10);
  friend.receive("anna", 10, 7);
  const anna = new TreeJob(10);
  anna.restore(7);
  anna.press(beat(1));
  friend.receive("anna", 10, anna.outgoing(1));
  ok(friend.work === 8 && anna.work === 8, "a stroke after a reload counts at once on a friend's screen, and nothing counts twice");
}
{
  const back = new TreeJob(10);
  back.restore(20);
  let heardAt = -1;
  for (let i = 1; i <= 300 && heardAt < 0; i++) {
    const n = back.outgoing(0.1);
    if (n >= 0 && validTree("prog", [10, n], i * 100)) heardAt = i / 10;
  }
  ok(heardAt > 0 && heardAt < 15, "a high count restored right after connecting gets past the room's limit within seconds of it being allowed");
}

const k = new TreeJob(700);
let t = 0;
for (let i = 0; i < HELPED; i++) k.press(beat((t += 1)));
ok(!k.due(), "three presses alone do not clear it");
k.receive("p3", 700, WORK);
ok(k.due(), "enough presses and the road clear earns the thanks");
k.paid = true;
ok(!k.due(), "paid once");
const idle = new TreeJob(701);
idle.receive("p3", 701, WORK);
ok(idle.cleared && !idle.due(), "a bystander is not paid");

const m = new TreeJob(800);
ok(m.outgoing(1) === -1, "nothing to say at first");
m.press(beat(2));
ok(m.outgoing(0.016) === 1, "a press is reported");
m.press(beat(4));
ok(m.outgoing(0.1) === -1, "but not again within the gap");
ok(m.outgoing(1) === 2, "the latest count goes out after it");
ok(m.outgoing(1) === -1, "and is not sent again at once");
m.unsent();
ok(m.outgoing(0.016) === -1, "but not on the very next frame");
ok(m.outgoing(1) === 2, "a refused send is tried again a little later");
ok(m.outgoing(5) === -1 && m.outgoing(20) === 2, "my count is repeated every so often");
const q = new TreeJob(900);
q.receive("p4", 900, 3);
ok(q.outgoing(1) === -1 && q.outgoing(60) === -1, "what I hear is never echoed or repeated");

const [ax, az, bx, bz] = trunkEnds(100, 50, 1, 0);
ok(Math.abs(ax - 100) < 1e-9 && Math.abs(Math.hypot(bx - ax, bz - az) - TRUNK) < 1e-9, "the trunk crosses the road at right angles, TRUNK long");
ok(trunkDistance(100, 50, ax, az, bx, bz) < 1e-9 && trunkDistance(100 + REACH + 1, 50, ax, az, bx, bz) > REACH, "distance to the trunk");
ok(trunkDistance(100, 50 + TRUNK + 1, ax, az, bx, bz) > REACH, "beyond the trunk's end is out of reach");
const pts = [];
blockers(100, 50, 1, 0, pts);
ok(pts.length === 14 && pts.every((v) => Number.isFinite(v)), "blockers come in x, z pairs");
let gap = 0;
for (let i = 2; i < pts.length; i += 2) gap = Math.max(gap, Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]));
ok(gap <= 2 * 1.8, "blockers are close enough for a lane to hit one");
ok(
  [0, 0.3, 0.99].every((r) => fee(r) >= 25 && fee(r) <= 40),
  "the thanks is a few tens of euros",
);
ok(bonus(0) === 0 && bonus(8) === 8 && bonus(99) === 20, "more strokes earn a little more, up to a cap");

{
  const G = await import(`data:text/javascript;base64,${Buffer.from(glue.outputFiles[0].text).toString("base64")}`);
  const mk = (players = new Map()) => {
    const rec = { fixed: [], sent: [], paid: [], moved: [], said: 0, ok: true };
    const scene = { add() {}, remove() {} };
    const tree = new G.FallenTree({
      scene,
      height: () => 0,
      tangent: () => [1, 0],
      fixed: rec.fixed,
      players,
      send: (op, d) => (rec.sent.push([op, ...d]), rec.ok),
      say: () => rec.said++,
      pay: (e) => rec.paid.push(e),
      move: (...to) => rec.moved.push(to),
      free: () => true,
    });
    return { tree, rec };
  };
  const h = { id: "2:tree:0", kind: "tree", x: 100, z: 50, start: 600, end: 780 };
  const { tree, rec } = mk();
  tree.update(1, null, 590);
  ok(rec.fixed.length === 0 && !tree.job, "no tree, no block");
  tree.update(1, h, 610);
  ok(rec.fixed.length === 14 && tree.job.day === 1, "a live tree blocks the road");
  tree.receive(2, "p5", "prog", [1, 24]);
  ok(rec.fixed.length === 0 && tree.job.cleared, "friends clearing it frees the road");
  tree.update(1, h, 611);
  ok(rec.paid.length === 0, "a bystander is not paid");
  tree.update(1, null, 781);
  ok(!tree.job && rec.fixed.length === 0, "the event's end removes it");
  const b = mk();
  b.tree.update(1, h, 610);
  b.tree.receive(2, "p5", "nope", [1, 20]);
  b.tree.receive(2, "p5", "prog", [1]);
  ok(!b.tree.job.cleared, "other ops and short data are ignored");
  for (let i = 1; i <= 3; i++) b.tree.job.press(beat(i));
  b.tree.receive(2, "p5", "prog", [1, 24]);
  b.tree.update(1, h, 612);
  b.tree.update(1, h, 613);
  ok(b.rec.paid.length === 1, "a helper is paid exactly once");
  const c = mk();
  c.rec.ok = false;
  c.tree.update(1, h, 610);
  c.tree.job.press(beat(1));
  c.tree.update(1, h, 611);
  c.rec.ok = true;
  c.tree.update(1.1, h, 612.1);
  ok(c.rec.sent.length === 2 && c.rec.sent[1][2] === 1, "a count the relay refused is sent again");

  {
    const worldStart = 899_000_000;
    const online = { ...h, start: 700, end: 880, wofs: worldStart - 700 };
    const later = { ...h, start: 1900, end: 2080, wofs: worldStart - 1900 };
    const anna = mk();
    const ben = mk();
    anna.tree.update(1, online, 710);
    ben.tree.update(1, later, 1910);
    const relay = (from, to, nick) => {
      const [op, ...data] = from.rec.sent.at(-1);
      const q = validQuest(op, TREE_QID, data);
      if (q && validTree(q.op, q.data, 9e5)) to.tree.receive(2, nick, q.op, q.data);
    };
    for (let i = 1; i <= 4; i++) anna.tree.job.press(beat(i));
    for (let i = 1; i <= 3; i++) ben.tree.job.press(beat(i));
    anna.tree.update(1, online, 711);
    ben.tree.update(1, later, 1911);
    relay(anna, ben, "Anna");
    relay(ben, anna, "Ben");
    ok(anna.tree.job.work === 7 && ben.tree.job.work === 7, "two players online today see one shared total, although their own clocks differ");
    ok(anna.tree.job.day === G.seedDay(online), "the message names the world day");
  }

  {
    const world = { ...h, start: 700, end: 880, wofs: 898_999_300 };
    const alone = { ...h, id: "2:tree:0", start: 700, end: 880 };
    const v = mk();
    v.tree.welcome("levi-1");
    v.tree.update(1, world, 710);
    v.tree.receive(2, "Ben", "prog", [G.seedDay(world), 9]);
    v.tree.job.press(beat(1));
    v.tree.update(1, world, 710.5);
    v.tree.renamed("Ben", "Benny");
    ok(v.tree.job.work === 10, "a rename keeps the strokes at once");
    v.tree.receive(2, "Benny", "prog", [G.seedDay(world), 9]);
    ok(v.tree.job.work === 10, "a friend who renames is not counted twice");
    v.tree.receive(2, "Benny", "prog", [G.seedDay(world), 10]);
    ok(v.tree.job.work === 11, "and goes on adding under the new name");
    v.tree.update(1, null, 711);
    v.tree.update(1, alone, 712);
    ok(v.tree.job.work === 0, "the offline tree starts from nothing");
    v.tree.job.press(beat(2));
    v.rec.sent.length = 0;
    v.tree.welcome("levi-1");
    v.tree.update(1, world, 713);
    ok(
      v.tree.job.work === 11 && String(v.rec.sent) === `prog,${G.seedDay(world)},1`,
      "after a lost connection all strokes are still there, and mine are told again",
    );
    for (let i = 0; i < 4; i++) v.tree.update(1, world, 714);
    ok(v.rec.sent.length === 2, "soon repeated, in case the room refused them");
    v.tree.welcome("levi-2");
    ok(v.tree.job.work === 1, "in another room only my own strokes count");
    v.tree.receive(2, "Benny", "prog", [G.seedDay(world), 9]);
    ok(v.tree.job.work === 10, "and a friend met there again counts from the start");
    v.tree.receive(2, "Benny", "done", [G.seedDay(world)]);
    const open = v.rec.fixed.length === 0;
    v.tree.update(1, world, 715);
    ok(G.doneEncounters.has(world.id), "an open road counts as dealt with");
    v.tree.welcome("levi-3");
    v.tree.update(1, world, 716);
    ok(!G.doneEncounters.has(world.id), "and no longer does in a room where the tree still lies there");
    ok(open && !v.tree.job.cleared && v.rec.fixed.length === 14, "a road opened in one room is still blocked in the next");
  }
  {
    const day = G.seedDay(h);
    const gone = mk();
    gone.tree.update(1, h, 610);
    gone.tree.job.press(beat(1));
    gone.tree.receive(2, "Ben", "prog", [day, 23]);
    gone.tree.update(1, h, 611);
    ok(gone.rec.sent.at(-1).join() === `done,${day}`, "a helper tells the room that the road is open");
    const same = mk();
    same.tree.update(1, h, 610);
    same.tree.receive(2, "Ben", "prog", [day, 14]);
    same.tree.receive(2, "Cia", "prog", [day, 10]);
    same.tree.renamed("Cia", "Ben");
    ok(same.tree.job.cleared, "a rename never closes an open road again");
    const shy = mk();
    shy.tree.update(1, h, 610);
    shy.tree.job.press(beat(1));
    shy.tree.receive(2, "Ben", "prog", [day, 23]);
    shy.tree.o.send = (op) => (shy.rec.sent.push([op]), op !== "done");
    shy.tree.update(1, h, 611);
    shy.tree.update(1.1, h, 612);
    ok(shy.rec.sent.filter(([op]) => op === "done").length === 2, "news of the open road that the relay refused is sent again");
    const late = mk();
    late.tree.update(1, h, 612);
    late.tree.receive(2, "Anna", "prog", [day, 1]);
    late.tree.receive(2, "Anna", "done", [day + 1]);
    ok(!late.tree.job.cleared, "news of another tree opens nothing");
    late.tree.receive(2, "Anna", "done", [day]);
    ok(late.tree.job.cleared && late.rec.fixed.length === 0, "so a late joiner finds it open although Ben has left");
    late.tree.update(1, h, 640);
    ok(late.rec.paid.length === 0 && late.rec.sent.length === 0, "without pay, and without telling others");
  }

  {
    const known = new Map([
      [1, { nick: "Ben" }],
      [2, { nick: "Cia" }],
    ]);
    const missed = (...nicks) =>
      G.missedRenames(
        nicks.map((nick, i) => ({ id: i + 1, nick })),
        known,
      ).join();
    ok(missed("Benny", "Cia") === "Ben,Benny", "a friend who renamed while I was offline is found in the roster");
    ok(missed("Cia", "Ben") === "" && missed("Cia") === "" && missed("Ben", "Cia", "Dan") === "", "friends given each other's ids after a restart are not");
    const net = { remotes: { map: new Map() }, client: { isOnline: true, watch: false }, selfId: 1, sendQuest: () => true, ...questNet() };
    let frame = null;
    const services = { net, events: { places: { bus: { path: { at: () => {} }, stop: 0 } }, rules: { active: () => null } } };
    const ctx = {
      scene: { add() {}, remove() {} },
      world: { heightAt: () => 0 },
      npcs: { traffic: { fixed: [] }, bubbles: {} },
      get: (k) => services[k],
      onFrame: (_when, f) => (frame = f),
      debug() {},
      onDispose() {},
      avatar: { look: { scale: 1, bulk: 1 } },
    };
    const tree = G.feature.mount(ctx);
    new G.KnockNet(net);
    {
      const st = {};
      const paid = [];
      ctx.npcs.bubbles.say = () => {};
      Object.assign(ctx, { state: () => st, push: (c) => paid.push(c) });
      const own = { ...h, id: "9:tree:0", start: 5000, end: 5180 };
      tree.update(1, own, 5010);
      for (let i = 1; i <= 3; i++) tree.job.press(beat(i));
      tree.job.open(tree.job.day);
      tree.update(1, own, 5011);
      tree.update(1, own, 5012);
      ok(st.deeds?.tree === 1 && paid.length === 1, "helping to clear the tree pays once and counts towards the achievement once");
    }
    tree.update(1, h, 610);
    const day = G.seedDay(h);
    net.onWelcome("levi-1", false);
    net.hearQuest(2, "Ben", "prog", TREE_QID, [day, 9]);
    net.onRename("Ben", "Benny");
    net.hearQuest(2, "Benny", "prog", TREE_QID, [day, 9]);
    ok(tree.job.work === 9, "the game passes a rename on to the tree");
    net.onWelcome("levi-2", false);
    ok(tree.job.work === 0, "and a new room, also when the knock relay listens after it");

    const realNow = performance.now;
    let secs = 5000;
    performance.now = () => secs * 1000;
    const next = { ...h, start: 700, end: 880 };
    tree.update(1, next, 700);
    net.remotes.map.set(2, { cur: { x: h.x + 300, z: h.z } });
    for (let i = 0; i < 40; i++) {
      secs += 0.25;
      frame({ paused: true, playing: true });
    }
    net.hearQuest(2, "Benny", "prog", TREE_QID, [day, 9]);
    ok(tree.job.work === 0, "the game watches the other players, also while the map is open");
    performance.now = realNow;
  }

  {
    const realNow = performance.now;
    let secs = 1000;
    performance.now = () => secs * 1000;
    const day = G.seedDay(h);
    const bar = { cur: { x: h.x + 300, z: h.z } };
    const beside = { cur: { x: h.x + 3, z: h.z } };
    const watching = (from, people) => {
      const w = mk(new Map(people));
      w.wait = (n) => {
        for (let i = 0; i < n * 4; i++) {
          secs += 0.25;
          w.tree.look();
          w.tree.update(0.25, h, from + (secs - w.t0) / 2);
        }
      };
      w.t0 = secs;
      w.tree.update(0.25, h, from);
      return w;
    };
    const w = watching(600, [
      [4, { ...bar }],
      [5, { ...beside }],
      [6, { cur: { ...beside.cur } }],
    ]);
    w.wait(20);
    w.tree.receive(4, "Liar", "prog", [day, 9]);
    w.tree.receive(4, "Liar", "done", [day]);
    ok(w.tree.job.work === 0 && !w.tree.job.cleared, "strokes and news from a player who was never near the tree are ignored");
    w.tree.receive(5, "Ben", "prog", [day, 9]);
    ok(w.tree.job.work === 9, "those of a player beside it count");
    w.tree.o.players.get(6).cur.x += 500;
    w.wait(20);
    w.tree.receive(6, "Cia", "prog", [day, 4]);
    ok(w.tree.job.work === 13, "so do those of a player who has left it since");
    w.tree.welcome("levi-1");
    w.tree.receive(4, "Liar", "prog", [day, 2]);
    ok(w.tree.job.work === 2, "after a lost connection everybody is believed again");
    const later = watching(620, [[4, { ...bar }]]);
    later.wait(20);
    later.tree.receive(4, "Dan", "prog", [day, 5]);
    ok(later.tree.job.work === 5, "a player who came after the tree fell cannot know who sawed, and believes them");
    performance.now = realNow;
  }

  const kept = new Map();
  globalThis.localStorage = { getItem: (key) => kept.get(key) ?? null, setItem: (key, v) => kept.set(key, String(v)) };
  const s = { interior: null, player: { mode: "walk", x: 100, z: 50 } };
  const realNow = performance.now;
  let clock = 0;
  performance.now = () => clock;
  const ours = { ...h, id: "620000:tree:0" };
  const grip = (tree) => {
    tree.o.move = (x, z) => Object.assign(s.player, { x, z });
    tree.saw(s);
  };
  const visit = (strokes) => {
    const v = mk();
    v.tree.update(1, ours, 610);
    if (strokes) grip(v.tree);
    for (let i = 0; i < strokes; i++) {
      clock += STROKE * 1000;
      v.tree.saw(s);
    }
    return v.tree.job.work;
  };
  ok(visit(5) === 5 && visit(3) === 8 && visit(0) === 8, "strokes add up over two reloads");
  {
    const walk = (x, z) => ({ interior: null, player: { mode: "walk", x, z } });
    const me = walk(99, 48);
    const friends = new Map();
    const g = mk(friends);
    g.tree.o.move = (x, z) => Object.assign(me.player, { x, z });
    g.tree.update(1, h, 610, me);
    clock += STROKE * 1500;
    ok(g.tree.emote(me) === 0, "nobody saws before the first press");
    g.tree.saw(me);
    ok(g.tree.sawing(me) && g.tree.job.work === 0 && g.tree.job.jamLeft(clock / 1000) === 0, "the first press takes hold of the saw, and never jams it");
    const mine = { ...me.player };
    const first = g.tree.emote(me);
    friends.set(7, { cur: { x: mine.x, z: mine.z } });
    const you = walk(mine.x, mine.z);
    const f = mk(friends);
    f.tree.o.move = (x, z) => Object.assign(you.player, { x, z });
    f.tree.update(1, h, 610, you);
    f.tree.saw(you);
    ok(Math.hypot(you.player.x - mine.x, you.player.z - mine.z) > 2 && f.tree.emote(you) !== first && f.tree.emote(you) > 0, "a friend gets the other end");
    friends.set(8, { cur: { x: you.player.x, z: you.player.z } });
    const third = walk(mine.x + 0.5, mine.z);
    const x = mk(friends);
    x.tree.o.move = () => ok(false, "a third player is not moved");
    x.tree.update(1, h, 610, third);
    clock = Math.ceil(clock / 1000 / STROKE) * STROKE * 1000;
    x.tree.saw(third);
    ok(x.tree.job.work === 1 && !x.tree.sawing(third), "with both ends taken a third player still counts, standing where they are");
    {
      const stuck = walk(99, 48);
      const c = mk();
      let steps = 0;
      c.tree.o.free = () => false;
      c.tree.o.move = () => steps++;
      c.tree.update(1, h, 610, stuck);
      const had = c.tree.job.work;
      c.tree.saw(stuck);
      ok(steps === 0 && c.tree.job.work === had + 1, "with a car parked over both ends the press counts where the player stands");
      const shoved = mk();
      shoved.tree.o.move = () => steps++;
      shoved.tree.update(1, h, 610, stuck);
      shoved.tree.saw(stuck);
      clock += STROKE * 1000;
      const held = shoved.tree.job.work;
      shoved.tree.saw(stuck);
      ok(steps === 1 && shoved.tree.job.work === held + 1, "somebody pushed off their end still saws with the next press");
    }
    {
      const gone = mk(new Map([[7, { cur: { x: h.x, z: h.z, mode: "ski" } }]]));
      gone.tree.update(1, h, 610, walk(300, 300));
      ok(!gone.tree.othersSawing(), "a friend on skis moves no saw");
    }
    const before = clock;
    clock += 60_000;
    ok(!g.tree.sawing(me), "somebody who stops sawing lets go after a while");
    clock = before;
    me.player.x += 1;
    ok(!g.tree.sawing(me) && g.tree.emote(me) === 0, "stepping away lets go");
  }
  const other = { ...h, id: "3:tree:0", start: 700, end: 880 };
  const off = mk();
  off.tree.update(1, other, 710);
  grip(off.tree);
  clock += STROKE * 1000;
  off.tree.saw(s);
  ok(off.tree.job.work === 1 && visit(0) === 8, "sawing the offline tree during a lost connection does not lose the saved strokes");
  const paidTwice = (id, start) => {
    const p = mk();
    const at = { ...h, id, start, end: start + 180 };
    p.tree.update(1, at, start + 10);
    for (let i = 1; i <= 3; i++) p.tree.job.press(beat(i));
    p.tree.receive(2, "Ben", "prog", [1, 24]);
    p.tree.update(1, at, start + 11);
    return p.rec.paid.length;
  };
  ok(
    paidTwice("620000:tree:0", 40) === 1 && paidTwice("8:tree:0", 50) === 1 && paidTwice("620000:tree:0", 40) === 0 && paidTwice("8:tree:0", 50) === 0,
    "a reload pays neither the online nor the offline tree again",
  );
  kept.set("levi.fallentree.mine", "600:6");
  ok(visit(0) === 6, "strokes saved by the previous version are read");
  performance.now = realNow;
  delete globalThis.localStorage;
}

{
  const re = new TreeJob(5);
  re.receive("anna", 5, 10);
  re.receive("anna", 5, 10);
  ok(re.work === 10, "a repeat of the same count adds nothing");
  ok(!re.receive("anna", 5, 8) && re.work === 10, "a friend reconnecting under a new id is still one friend when keyed by nick");
}
ok(validTree("prog", [600, 3], 5000), "a plausible stroke count is relayed");
ok(!validTree("prog", [600, 25], 1e9), "more than the work needed is refused");
ok(!validTree("prog", [600, 24], 1000), "clearing the tree seconds after connecting is refused");
ok(validTree("prog", [600, 24], 24 * STROKE * 1000 + 1500), "a full tree sawn in time is accepted");
ok(
  !validTree("prog", [600, 1.5], 9e5) && !validTree("prog", [600, -1], 9e5) && !validTree("prog", ["a", 1], 9e5),
  "fractions, negatives and strings are refused",
);
ok(!validTree("prog", validQuest("prog", TREE_QID, [899_000_000, 3]).data, 9e5), "a number the relay had to clamp is refused");
ok(validTree("done", [600], 0) && !validTree("done", [600, 1], 9e5) && !validTree("done", [1e7], 9e5), "the news that the road is open names only the day");
ok(!validTree("nope", [600, 1], 9e5) && !validTree("prog", [600], 9e5) && !validTree("prog", [600, 1, 2], 9e5), "other ops and wrong lengths are refused");

{
  const co = await build({
    stdin: {
      contents: `export { Coop } from "./src/quests/coop.ts"; export { QUESTS } from "./src/quests/defs.ts"; export { STEP_QUESTS } from "./src/legend/steps.ts"; export { FINALES } from "./src/legend/finales.ts"; export { FINALES_MORE } from "./src/legend/finales-more.ts";`,
      resolveDir: new URL("..", import.meta.url).pathname,
      loader: "ts",
    },
    bundle: true,
    format: "esm",
    platform: "neutral",
    mainFields: ["module", "main"],
    write: false,
    logLevel: "silent",
  });
  const { Coop, QUESTS, STEP_QUESTS, FINALES, FINALES_MORE } = await import(
    `data:text/javascript;base64,${Buffer.from(co.outputFiles[0].text).toString("base64")}`
  );
  const net = { client: { isOnline: false }, selfId: 1, chat: { line() {} }, remotes: { map: new Map() }, ...questNet() };
  const coop = new Coop(net, { toast() {} });
  const together = QUESTS.filter((q) => q.coop);
  for (const q of together) net.hearQuest(2, "Anna", "open", q.id, [2]);
  ok(together.length > 4 && together.every((q) => coop.groups.has(`2:${q.id}`)), "the quest system hears every quest that is played together");
  ok(![...STEP_QUESTS, ...FINALES, ...FINALES_MORE].some((q) => q.coop), "and none is added later, when it no longer starts listening");
}

process.exit(bad ? 1 : 0);
