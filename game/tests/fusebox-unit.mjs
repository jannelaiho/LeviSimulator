import { build } from "esbuild";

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

const CUT = { id: "3:blackout:0", start: 100 };
const room = [];
const wire = [];
const player = (nick, known = "") => {
  const p = { nick, known, online: true, refuse: 0, toasts: [] };
  p.share = new M.FixShare({
    send: (op, data) => {
      if (!p.online) return false;
      if (p.refuse > 0) return (p.refuse--, false);
      const q = M.validQuest(op, M.FUSEBOX_QID, data);
      if (!q) return (ok(false, `the server accepts ${op} ${JSON.stringify(data)}`), true);
      wire.push([nick, op, ...q.data]);
      for (const o of room) if (o.online) o.share.receive(q.op, q.data, nick, o === p);
      return true;
    },
    online: () => p.online,
    knows: (id) => p.known === id,
    heard: (id, by) => {
      if (p.known === id) return;
      p.known = id;
      if (by !== null) p.toasts.push(by);
    },
  });
  room.push(p);
  return p;
};
const reset = () => {
  for (const p of room) p.share.dispose();
  room.length = wire.length = 0;
};
const sent = (op) => wire.filter((w) => w[1] === op).length;

{
  const [fixer, friend] = [player("Fixer", CUT.id), player("Friend")];
  fixer.share.fixed(CUT.id);
  fixer.share.tick(CUT, 110);
  ok(friend.known === CUT.id && friend.toasts[0] === "Fixer", "a fix reaches a player in the room and names the fixer");
  const others = ["A", "B", "C"].map((n) => player(n, CUT.id));
  room.splice(room.indexOf(fixer), 1);
  const late = player("Late");
  late.share.welcome();
  late.share.tick(CUT, 120);
  late.share.tick(CUT, 120.1);
  ok(sent("join") === 1, "a late joiner asks once");
  run(2000);
  ok(late.known === CUT.id, "a late joiner hears of the fix within two seconds, after the fixer left");
  ok(late.toasts.length === 0, "an answer does not credit the player who passed it on");
  ok(sent("done") === 2, "only one of the players who know answers");
  ok(timers.size === 0 && others.every((o) => o.toasts.length === 0), "the other answers are dropped");
}
reset();
{
  const [one, two] = [player("One"), player("Two")];
  one.share.tick(CUT, 100.2);
  one.share.tick(CUT, 130);
  ok(wire.length === 0, "a player who saw the cut start does not ask");
  two.share.tick(CUT, 130);
  run(5000);
  ok(sent("done") === 0 && two.known === "", "nobody answers while the box is still broken");
  one.known = CUT.id;
  two.share.welcome();
  two.share.tick(CUT, 140);
  run(2000);
  ok(two.known === CUT.id, "a player who reconnects asks again");
}
reset();
{
  const [knower, late] = [player("Knower", CUT.id), player("Late")];
  late.refuse = 1;
  knower.refuse = 1;
  late.share.tick(CUT, 120);
  late.share.tick(CUT, 120.1);
  run(4000);
  ok(late.known === CUT.id, "a question and an answer held back by the rate limit are sent again");
  late.known = "";
  late.share.welcome();
  late.share.tick(CUT, 121);
  knower.online = false;
  run(4000);
  ok(timers.size === 0, "a player who drops out stops trying to answer");
}
reset();
{
  const [fixer, friend] = [player("Fixer", CUT.id), player("Friend")];
  fixer.online = false;
  fixer.share.fixed(CUT.id);
  fixer.share.tick(CUT, 110);
  ok(friend.known === "", "a fix made offline stays local");
  fixer.online = true;
  fixer.share.tick(CUT, 111);
  ok(friend.known === CUT.id, "and is told once the connection is back");
}
reset();
ok(M.decodeFixed("join", M.encodeFixed(CUT.id)) === null, "the previous client does not take a question for a fix");
ok(M.decodeFixed("done", M.encodeAnswer(CUT.id)) === CUT.id, "the previous client reads an answer as a fix");
process.exit(bad ? 1 : 0);
