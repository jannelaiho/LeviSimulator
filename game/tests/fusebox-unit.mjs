import { build } from "esbuild";
import { questNet } from "./helpers/questNet.mjs";
import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();

const out = await build({
  stdin: {
    contents: `export * from "./src/fusebox/rules.ts";
export * from "./src/fusebox/share.ts";
export { validQuest } from "./src/net/protocol.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const seen = new Set();
for (let i = 0; i < 100; i++) {
  const b = M.blownFuse(i / 100);
  if (!(b >= 0 && b < M.FUSES.length)) ok(false, `roll ${i / 100} gives a valid fuse`);
  seen.add(b);
}
ok(seen.size === M.FUSES.length, "every fuse can be the blown one");
ok(M.blownFuse(0.9999999) === M.FUSES.length - 1 && M.blownFuse(0) === 0, "rolls at the edges stay in range");
ok(M.payFor(0) === M.BASE_PAY, "a clean fix pays the full fee");
ok(M.payFor(1) < M.payFor(0) && M.payFor(2) < M.payFor(1), "each wrong fuse cuts the fee");
ok(M.payFor(99) === M.MIN_PAY && M.MIN_PAY > 0, "the fee never drops below the floor");
const clues = M.FUSES.map((_, i) => M.LINES.clue(i));
ok(new Set(clues).size === M.FUSES.length, "each fuse has its own clue");
ok(
  clues.every((c, i) => !c.includes(M.FUSES[i])),
  "a clue describes the circuit without naming it",
);
ok(M.LINES.fixed(65).includes("65"), "the thank-you names the payout");
ok(M.decodeFixed("done", M.encodeFixed("3:blackout:0")) === "3:blackout:0", "a fix message round-trips the happening id");
ok(M.decodeFixed("open", ["3:blackout:0"]) === null, "other quest ops are ignored");
ok(
  M.decodeFixed("done", []) === null && M.decodeFixed("done", [5]) === null && M.decodeFixed("done", ["a b"]) === null,
  "a missing or malformed id is ignored",
);
ok(M.decodeFixed("done", undefined) === null, "a message with no data keeps the old behaviour");

const timers = new Map();
let clock = 0;
let nextTimer = 1;
globalThis.setTimeout = (fn, ms) => (timers.set(nextTimer, { fn, at: clock + ms }), nextTimer++);
globalThis.clearTimeout = (id) => timers.delete(id);
const run = (ms) => {
  const end = clock + ms;
  for (;;) {
    const due = [...timers].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
    if (!due) break;
    timers.delete(due[0]);
    clock = due[1].at;
    due[1].fn();
  }
  clock = end;
};

const CUT = { id: "620000:blackout:0", start: 100 };
const OTHER = { id: "3:blackout:0", start: 100 };
const room = [];
const wire = [];
const player = (nick, knows = "", where = "main") => {
  const p = { nick, online: true, where, refuse: 0, toasts: [], news: 0 };
  p.share = new M.FixShare(
    {
      send: (op, data) => {
        if (!p.online) return false;
        if (p.refuse > 0) return (p.refuse--, false);
        const q = M.validQuest(op, M.FUSEBOX_QID, data);
        if (!q) return (ok(false, `the server accepts ${op} ${JSON.stringify(data)}`), true);
        wire.push([nick, op, ...q.data]);
        for (const o of room) if (o.online && o.where === p.where) o.share.receive(q.op, q.data, nick, o === p);
        return true;
      },
      online: () => p.online,
      heard: (_id, by) => {
        p.news++;
        if (by !== null) p.toasts.push(by);
      },
    },
    { id: knows, room: where },
  );
  p.share.welcome(where);
  room.push(p);
  return p;
};
const reset = () => {
  for (const p of room) p.share.dispose();
  room.length = wire.length = 0;
};
const sent = (op) => wire.filter((w) => w[1] === op).length;

{
  const [fixer, a, b, c] = ["Fixer", "A", "B", "C"].map((n) => player(n));
  for (const p of room) p.share.tick(CUT, 100.2);
  for (const p of room) p.share.tick(CUT, 130);
  ok(wire.length === 0, "players who saw the cut start do not ask");
  fixer.share.fix(CUT.id);
  fixer.share.tick(CUT, 131);
  ok(a.share.knows(CUT.id) && a.toasts[0] === "Fixer" && a.news === 1, "a fix reaches a player in the room and names the fixer");
  ok(fixer.news === 0, "the fixer is not told of their own fix");
  fixer.online = false;
  const late = player("Late");
  late.share.tick(CUT, 140);
  late.share.tick(CUT, 140.1);
  ok(sent("join") === 1, "a late joiner asks once");
  run(2000);
  ok(late.share.knows(CUT.id) && late.news === 1, "a late joiner hears of the fix within two seconds, after the fixer left");
  ok(late.toasts.length === 0, "an answer does not credit the player who passed it on");
  ok(sent("done") === 2 && timers.size === 0, "only one of the players who know answers");
  ok(
    [a, b, c].every((o) => o.news === 1),
    "those who knew hear nothing new",
  );
}
reset();
{
  const [knower, late] = [player("Knower", CUT.id), player("Late")];
  knower.online = false;
  late.share.tick(CUT, 130);
  run(5000);
  ok(sent("done") === 0 && !late.share.knows(CUT.id), "nobody answers while nobody knows of a fix");
  knower.online = true;
  knower.share.welcome("main");
  knower.share.tick(CUT, 140);
  run(2000);
  ok(late.share.knows(CUT.id), "a player who knows tells the room when they come back");
}
reset();
{
  const [knower, late] = [player("Knower", CUT.id), player("Late")];
  late.refuse = 1;
  knower.refuse = 1;
  late.share.tick(CUT, 120);
  late.share.tick(CUT, 120.1);
  run(4000);
  ok(late.share.knows(CUT.id), "a question and an answer held back by the rate limit are sent again");
  const next = player("Next");
  late.online = false;
  next.share.tick(CUT, 121);
  knower.online = false;
  run(4000);
  ok(timers.size === 0 && !next.share.knows(CUT.id), "a player who drops out stops trying to answer");
}
reset();
{
  const [solo, friend, late] = [player("Solo"), player("Friend"), player("Late")];
  solo.online = false;
  solo.share.tick(OTHER, 110);
  solo.share.fix(OTHER.id);
  solo.share.tick(OTHER, 111);
  solo.online = true;
  solo.share.welcome("main");
  solo.share.tick(CUT, 100.5);
  run(3000);
  ok(sent("done") === 0, "a fix made offline is not told to a room with another cut");
  friend.share.tick(CUT, 100.5);
  late.share.tick(CUT, 100.5);
  friend.share.receive("done", M.encodeFixed(CUT.id), "Fixer", false);
  friend.share.receive("done", M.encodeFixed(OTHER.id), "Solo", false);
  ok(friend.share.knows(CUT.id), "a fix of another cut does not bring the darkness back");
}
reset();
{
  const mover = player("Mover", CUT.id, "main");
  mover.where = "main-2";
  mover.share.welcome("main-2");
  mover.share.tick(CUT, 130);
  const other = player("Other", "", "main-2");
  other.share.tick(CUT, 130);
  run(3000);
  ok(mover.share.knows(CUT.id) && !other.share.knows(CUT.id), "a fix from one room does not end the cut in another");
  const listener = player("Listener", "", "main");
  listener.share.tick(CUT, 100.5);
  listener.share.receive("done", M.encodeFixed(CUT.id), "Fixer", false);
  listener.where = "main-2";
  listener.share.welcome("main-2");
  listener.share.tick(CUT, 131);
  other.share.welcome("main-2");
  other.share.tick(CUT, 132);
  run(3000);
  ok(listener.share.knows(CUT.id) && !other.share.knows(CUT.id), "nor does one that was only heard of there");
}
reset();
ok(M.decodeFixed("join", M.encodeFixed(CUT.id)) === null, "the previous client does not take a question for a fix");
ok(M.decodeFixed("done", M.encodeAnswer(CUT.id)) === CUT.id, "the previous client reads an answer as a fix");
{
  const glue = await build({
    stdin: {
      contents: `export { default as feature } from "./src/fusebox/fusebox.feature.ts";`,
      resolveDir: new URL("..", import.meta.url).pathname,
      loader: "ts",
    },
    bundle: true,
    format: "esm",
    platform: "neutral",
    mainFields: ["module", "main"],
    nodePaths: [new URL("../node_modules", import.meta.url).pathname],
    write: false,
    logLevel: "silent",
  });
  const G = await import(`data:text/javascript;base64,${Buffer.from(glue.outputFiles[0].text).toString("base64")}`);
  const cut = { id: "620000:blackout:0", kind: "blackout", x: 100, z: 50, start: 600, end: 700 };
  const box = { x: 92, z: 44 };
  const realNow = performance.now;
  let secs = 1000;
  performance.now = () => secs * 1000;
  const game = (from) => {
    const people = new Map();
    const state = { time: from };
    let frame = null;
    const net = { client: { isOnline: true }, selfId: 1, remotes: { map: people }, sendQuest: () => true, ...questNet() };
    const services = { net, events: { rules: { active: () => cut }, setErrand() {} } };
    G.feature.mount({
      scene: { add() {}, remove() {} },
      world: { heightAt: () => 0 },
      get: (k) => services[k],
      onFrame: (_when, f) => (frame = f),
      state: () => state,
      toast: () => {},
      debug() {},
      onDispose() {},
      push() {},
    });
    net.onWelcome("levi-1", false);
    const wait = (n) => {
      for (let i = 0; i < n * 4; i++) {
        secs += 0.25;
        state.time += 0.125;
        frame({ state, dt: 0.25, paused: true, playing: true });
      }
    };
    return { net, people, wait, news: () => net.hearQuest(4, "Ben", "done", M.FUSEBOX_QID, [cut.id]) };
  };
  const known = async (g) => {
    let asked = 0;
    g.net.sendQuest = (op) => (op === "done" && asked++, true);
    g.net.hearQuest(9, "Dan", "join", M.FUSEBOX_QID, [cut.id]);
    run(3000);
    return asked > 0;
  };
  const far = game(600);
  far.people.set(4, { cur: { x: box.x + 400, z: box.z } });
  far.wait(20);
  far.news();
  far.wait(5);
  ok(!(await known(far)), "a fix told by a player who was never near the box is ignored");
  const lag = game(600);
  const ben = { cur: { x: box.x + 400, z: box.z } };
  lag.people.set(4, ben);
  lag.wait(20);
  lag.news();
  ok(!(await known(lag)), "one by a player still drawn far away is not believed at once");
  ben.cur.x = box.x + 1;
  lag.wait(4);
  ok(await known(lag), "but it is as soon as they are seen at the box");
  const quit = game(600);
  quit.people.set(4, { cur: { x: box.x + 400, z: box.z } });
  quit.wait(20);
  quit.news();
  quit.people.delete(4);
  quit.wait(5);
  ok(!(await known(quit)), "nor one by a player who was far away and left at once");
  const back = game(600);
  back.people.set(4, { cur: { x: box.x + 400, z: box.z } });
  back.wait(20);
  back.net.onWelcome("levi-1", true);
  back.net.hearQuest(4, "Ben", "done", M.FUSEBOX_QID, [cut.id, 1]);
  ok(await known(back), "after a lost connection anyone may pass the news on");
  const joined = game(630);
  joined.people.set(4, { cur: { x: box.x + 400, z: box.z } });
  joined.wait(20);
  joined.news();
  ok(await known(joined), "a player who came during the power cut believes anyone");
  performance.now = realNow;
}

process.exit(bad ? 1 : 0);
