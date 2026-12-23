import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `export * from "./src/interiors/armDuel.ts"; export { validArmDuel, validQuest, ARM_QID } from "./src/net/protocol.ts"; export { applyBarGameCommand } from "./src/sim/bargames.ts"; export { newState } from "./src/sim/state.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const m = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
let failures = 0;
const check = (c, name) => {
  console.log(`${c ? "PASS" : "FAIL"} ${name}`);
  if (!c) failures++;
};

let seed = 7;
Math.random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;

const DT = 0.05;
const LAG = 0.1;
const indoors = [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, "v12"];

/** players in one bar behind the real room check, each message arriving LAG later */
function bar(...ids) {
  const w = {
    now: 100,
    wire: [],
    lag: {},
    arrived: {},
    sent: [],
    refused: 0,
    down: new Set(),
    limited: new Set(),
    asleep: new Set(),
    elsewhere: new Set(),
    p: {},
  };
  for (const id of ids) {
    const d = new m.ArmDuel();
    const seen = { watched: [], challenges: [], ends: [] };
    d.link = {
      send(op, data) {
        if (w.down.has(id) || w.limited.has(id)) return false;
        const q = m.validQuest(op, m.ARM_QID, data);
        if (!q || !m.validArmDuel(q.op, q.data, id, indoors)) return (w.refused++, true);
        w.sent.push([id, op, q.data]);
        w.arrived[id] = Math.max(w.arrived[id] ?? 0, w.now + (w.lag[id]?.(w.now) ?? LAG));
        w.wire.push({ at: w.arrived[id], from: id, op, data: q.data });
        return true;
      },
      selfId: () => (w.down.has(id) ? 0 : id),
      nick: String,
      inRoom: (other) => !w.elsewhere.has(other),
      company: () => true,
    };
    d.onWatched = (winner) => seen.watched.push(winner);
    d.onChallenge = (host, bet) => seen.challenges.push([host, bet]);
    w.p[id] = { d, seen };
  }
  w.run = (secs, each) => {
    for (let i = 0; i < Math.round(secs / DT); i++) {
      w.now += DT;
      const due = w.wire.filter((q) => q.at <= w.now);
      w.wire = w.wire.filter((q) => q.at > w.now);
      for (const q of due) for (const id of ids) if (id !== q.from && !w.down.has(id)) w.p[id].d.onMsg(q.from, q.op, q.data, w.now);
      each?.(i);
      for (const id of ids) {
        if (w.asleep.has(id)) continue;
        const { d, seen } = w.p[id];
        d.tick(DT, w.now);
        const e = d.takeEnd();
        if (e) seen.ends.push(e);
      }
    }
  };
  return w;
}
const pulls = (w, strength) => (i) => {
  if (i % 10 === 0) for (const id in strength) w.p[id].d.push(strength[id], w.now);
};
function started(...ids) {
  const w = bar(...ids);
  w.p[ids[0]].d.challenge(10, w.now);
  w.run(0.5);
  w.p[ids[1]].d.join(w.now);
  w.run(0.5);
  return w;
}

{
  const w = bar(1, 2, 3);
  check(w.p[1].d.challenge(10, w.now) && w.p[1].d.stage(w.now) === "waiting", "a challenge waits for the other chair");
  w.run(0.5);
  check(w.p[2].d.offer?.bet === 10 && w.p[3].d.offer?.host === 1, "everyone in the room is offered the chair with its stake");
  w.run(7);
  check(w.p[2].seen.challenges.length === 1, "a repeated challenge is called out once");
  check(!w.p[2].d.challenge(5, w.now), "no second challenge while one stands");
  w.p[2].d.join(w.now);
  w.run(0.5);
  check(w.p[1].d.stage(w.now) === "grip" && w.p[2].d.role === "guest" && w.p[3].d.role === "watch" && !w.p[3].d.offer, "the chair goes to the one who asked");
  w.p[1].d.push(1, w.now);
  check(w.p[1].d.bout.hostPull === 0, "a push before GO does nothing");
  w.run(1.8);
  w.run(6, pulls(w, { 1: 0.05, 2: 0.13 }));
  check(w.p[2].d.leadOf(2) > 0.3 && w.p[1].d.leadOf(1) < -0.3 && w.p[3].d.leadOf(2) > 0.3, "all three screens lean towards the stronger one");
  w.run(10, pulls(w, { 1: 0.05, 2: 0.13 }));
  check(w.p[2].seen.ends[0]?.kind === "won" && w.p[1].seen.ends[0]?.kind === "lost", "the stronger guest wins on both screens");
  check(w.p[1].seen.ends.length === 1 && w.p[2].seen.ends.length === 1, "the result comes once");
  check(w.p[3].seen.watched.join() === "2", "a watcher hears who won");
  w.run(3);
  check(!w.p[1].d.bout && !w.p[2].d.bout && !w.p[3].d.bout, "the table is free again");
  check(w.refused === 0, "the room accepts every message of a bout");
  check(w.p[2].d.challenge(0, w.now), "the next challenge can start");
}
{
  const w = started(1, 2);
  w.run(2);
  const before = w.sent.length;
  w.run(10, pulls(w, { 1: 0.085, 2: 0.085 }));
  const each = w.sent.slice(before).filter((q) => q[0] === 1).length / 10;
  check(each < 2.5, `the host stays under the relay's rate (${each}/s)`);
  w.run(40, pulls(w, { 1: 0.085, 2: 0.085 }));
  check(w.p[1].seen.ends.length === 1 && w.p[2].seen.ends.length === 1, "an even bout ends at the time limit");
  check(w.p[1].seen.ends[0].kind !== w.p[2].seen.ends[0].kind, "an even bout has one winner");
}
for (const [host, guest] of [
  [0.087, 0.085],
  [0.085, 0.087],
]) {
  const w = started(1, 2);
  w.run(2);
  w.run(m.PULL_MAX_S + 2, pulls(w, { 1: host, 2: guest }));
  const [h, g] = [w.p[1].seen.ends[0], w.p[2].seen.ends[0]];
  check(
    h?.secs === m.PULL_MAX_S && h.kind === (host > guest ? "won" : "lost") && g?.kind === (host > guest ? "lost" : "won"),
    "at the time limit whoever is ahead wins",
  );
}
{
  let hostWins = 0;
  for (let k = 0; k < 1000; k++) {
    const w = started(1, 2);
    w.run(2);
    w.run(48, (i) => {
      if (i % 10 === 0) for (const id of [1, 2]) w.p[id].d.push([0.025, 0.085, 0.13][Math.floor(Math.random() * 3)], w.now);
    });
    if (w.p[1].seen.ends[0].kind === "won") hostWins++;
  }
  check(hostWins > 420 && hostWins < 580, `equal players win about as often from either chair (host ${hostWins} of 1000)`);
}
for (const slow of [1, 2]) {
  let slowWins = 0;
  let bouts = 0;
  for (let k = 0; k < 1000; k++) {
    const w = bar(1, 2);
    // a phone on a lift: 0.3 to 0.8 s there and back, and every eight seconds or so nothing at all for a while
    const from = Math.random() * 8;
    const mobile = (now) => 0.15 + Math.random() * 0.25 + Math.max(0, 1.5 - ((now + from) % 8));
    w.lag = { [slow]: mobile };
    w.p[1].d.challenge(10, w.now);
    w.run(3);
    w.p[2].d.join(w.now);
    w.run(6);
    w.run(50, (i) => {
      if (i % 10 === 0) for (const id of [1, 2]) w.p[id].d.push([0.025, 0.085, 0.13][Math.floor(Math.random() * 3)], w.now);
    });
    const end = w.p[slow].seen.ends[0]?.kind;
    if (end !== "won" && end !== "lost") continue;
    bouts++;
    if (end === "won") slowWins++;
  }
  const share = slowWins / bouts;
  check(bouts > 900, `a slow connection does not break the bout off (${bouts} of 1000 decided)`);
  check(
    share > 0.4 && share < 0.6,
    `the ${slow === 1 ? "host" : "guest"} on a slow connection wins about as often as an equal player (${Math.round(share * 100)} %)`,
  );
}
{
  const w = started(1, 2);
  w.run(3);
  const { run } = w.p[1].d.bout;
  for (const winner of [1, 2, 1]) w.p[2].d.onMsg(1, "done", [1, run, winner, 3], w.now);
  w.run(1);
  check(w.p[2].seen.ends.length === 1 && w.p[2].seen.ends[0].kind === "lost", "a repeated result counts once");
}
{
  const w = started(1, 2);
  w.run(3);
  w.down.add(1);
  w.p[2].d.giveUp(w.now);
  w.run(5);
  check(w.p[2].seen.ends[0]?.kind === "gaveUp", "a guest who lets go loses even if the host never answers");
}
for (const [how, gone] of [
  ["giveUp", 2.5],
  ["leaveRoom", 5.5],
]) {
  const w = started(1, 2);
  w.run(3);
  w.down.add(1);
  w.run(gone);
  w.p[2].d[how](w.now);
  w.run(5);
  check(w.p[2].seen.ends[0]?.kind === "off", `a guest who lets go of a host that had already dropped pays nothing (${how})`);
}
for (const how of ["giveUp", "leaveRoom"]) {
  const w = started(1, 2);
  w.run(3);
  w.limited.add(1);
  w.run(2);
  w.p[2].d[how](w.now);
  w.run(0.5);
  w.limited.delete(1);
  w.run(4);
  check(w.p[1].seen.ends[0]?.kind === "won" && w.p[2].seen.ends[0]?.kind === "gaveUp", `a host that only stalled wins what the guest pays (${how})`);
}
{
  const w = started(1, 2);
  w.run(3);
  w.p[2].d.leaveRoom(w.now);
  check(w.p[2].d.takeEnd()?.kind === "gaveUp", "a guest who leaves the room mid-pull loses at once");
  w.run(1);
  check(w.p[1].seen.ends[0]?.kind === "won", "and the host wins");
}
{
  const w = started(1, 2);
  w.run(3);
  w.limited.add(1);
  w.p[1].d.giveUp(w.now);
  w.run(1);
  check(!w.p[2].seen.ends.length, "a result held back by the relay's rate");
  w.limited.delete(1);
  w.run(1);
  check(w.p[2].seen.ends[0]?.kind === "won", "is sent as soon as it can be");
}
for (const away of [1, 3, 30]) {
  const w = started(1, 2);
  w.run(3);
  w.down.add(2);
  w.run(away, pulls(w, { 1: 0.05 }));
  w.down.delete(2);
  w.run(10, pulls(w, { 1: 0.05 }));
  check(w.p[1].seen.ends[0]?.kind === "off" && w.p[2].seen.ends[0]?.kind === "off", `a guest gone for ${away} s is no win for a host who pushes on`);
}
{
  const w = started(1, 2);
  w.run(3);
  w.down.add(2);
  w.run(3);
  w.p[1].d.giveUp(w.now);
  check(w.p[1].d.takeEnd()?.kind === "off", "a host who gets up after the guest dropped pays nothing");
}
for (const nap of [5, 9, 12, 16]) {
  const w = started(1, 2);
  w.run(3);
  w.asleep.add(1);
  w.run(nap, pulls(w, { 2: 0.05 }));
  w.asleep.delete(1);
  w.run(10, pulls(w, { 2: 0.05 }));
  check(w.p[1].seen.ends[0]?.kind === "off" && w.p[2].seen.ends[0]?.kind === "off", `a host asleep for ${nap} s leaves no result on either side`);
}
{
  const w = started(1, 2);
  while (w.p[1].d.stage(w.now) !== "pull") w.run(DT);
  check(w.p[2].d.stage(w.now) === "grip", "the guest hears GO a moment later");
  w.p[2].d.giveUp(w.now);
  w.run(1);
  check(w.p[1].seen.ends[0]?.kind === "off" && !w.p[2].seen.ends.length, "getting up in that moment pays nobody");
}
{
  const w = bar(1, 2);
  w.p[1].d.challenge(5, w.now);
  w.run(0.5);
  w.p[2].d.leaveRoom(w.now);
  w.run(4);
  check(w.p[2].d.offer?.bet === 5, "someone who steps out and back is offered the chair again");
  w.down.add(2);
  w.run(1);
  w.down.delete(2);
  w.run(4);
  check(w.p[2].d.offer?.bet === 5, "and so is someone who lost the connection for a moment");
  w.elsewhere.add(2);
  w.p[2].d.join(w.now);
  w.run(1);
  check(!w.p[1].d.bout.guest, "a player in another room is not seated");
}
{
  const w = started(1, 2, 3);
  w.run(3);
  w.p[2].d.giveUp(w.now);
  check(w.p[2].d.yielded && !w.p[2].seen.ends.length, "a guest who lets go waits for the host's word");
  w.run(1);
  check(w.p[1].seen.ends[0]?.kind === "won" && w.p[2].seen.ends[0]?.kind === "gaveUp" && w.p[3].seen.watched.join() === "1", "a guest who lets go loses");
}
{
  const w = started(1, 2);
  w.run(3);
  w.p[1].d.giveUp(w.now);
  w.run(1);
  check(w.p[1].seen.ends[0]?.kind === "gaveUp" && w.p[2].seen.ends[0]?.kind === "won", "a host who lets go loses");
}
{
  const w = started(1, 2);
  w.p[2].d.giveUp(w.now);
  w.run(1);
  check(!w.p[2].seen.ends.length && w.p[1].seen.ends[0]?.kind === "off" && !w.p[1].d.bout, "getting up before GO costs nobody anything");
}
for (const [gone, left] of [
  [1, 2],
  [2, 1],
]) {
  const w = started(1, 2, 3);
  w.run(3);
  w.down.add(gone);
  w.run(12);
  check(w.p[gone].seen.ends[0]?.kind === "off" && w.p[left].seen.ends[0]?.kind === "off", `a dropped ${gone === 1 ? "host" : "guest"} leaves no result`);
  check(!w.p[3].d.bout && !w.p[3].seen.watched.length, "and the watcher's table is cleared");
}
{
  const w = started(1, 2, 3);
  w.run(3);
  w.p[1].d.leaveRoom(w.now);
  check(w.p[1].d.takeEnd()?.kind === "gaveUp" && !w.p[1].d.bout, "leaving the room mid-pull gives the bout up at once");
  w.run(1);
  check(w.p[2].seen.ends[0]?.kind === "won", "and the other one wins");
}
{
  const w = bar(1, 2, 3);
  w.p[1].d.challenge(5, w.now);
  w.run(0.5);
  w.p[2].d.join(w.now);
  w.p[3].d.join(w.now);
  w.run(1);
  check(
    w.p[1].d.bout.guest === 2 && w.p[3].seen.ends[0]?.why === "taken" && w.p[3].d.role === "watch",
    "of two takers the first gets the chair, the other watches",
  );
}
{
  const w = bar(1, 2, 3);
  w.p[2].d.challenge(5, w.now);
  w.p[1].d.challenge(20, w.now);
  w.run(1);
  check(
    w.p[1].d.role === "host" && w.p[2].seen.ends[0]?.why === "taken" && w.p[2].d.offer?.bet === 20 && w.p[3].d.offer?.host === 1,
    "of two challenges at once the lower id stands",
  );
}
{
  const w = bar(1, 2);
  w.p[1].d.challenge(5, w.now);
  w.run(0.5);
  w.down.add(1);
  w.p[2].d.join(w.now);
  w.run(5);
  check(w.p[2].seen.ends[0]?.kind === "off" && !w.p[2].d.joining, "a host who does not answer frees the taker");
}
{
  const w = bar(1, 2);
  w.p[1].d.challenge(5, w.now);
  w.run(0.5);
  w.p[2].d.join(w.now);
  w.p[2].d.giveUp(w.now);
  w.run(1);
  check(!w.p[1].d.bout?.guest && w.p[2].d.role !== "guest", "a taker who changes their mind is not seated");
}
{
  const w = bar(1, 2);
  w.p[1].d.challenge(5, w.now);
  w.run(0.5);
  const tick = w.p[1].d.tick;
  w.p[1].d.tick = () => {};
  w.run(m.SILENT_S + 2);
  check(!w.p[2].d.offer, "a host gone quiet has no chair to offer");
  w.p[1].d.tick = tick;
  w.run(4);
  check(w.p[2].d.offer?.bet === 5, "and offers it again when its tab wakes");
}
{
  const w = bar(1, 2);
  w.p[1].d.challenge(5, w.now);
  w.run(m.CHALLENGE_S + 1);
  check(w.p[1].seen.ends[0]?.why === "nobody" && !w.p[2].d.bout, "a challenge nobody takes ends by itself");
}
for (const held of [1, 3]) {
  let hostWins = 0;
  for (let k = 0; k < 1000; k++) {
    const w = started(1, 2);
    const until = w.now + 1.5 + held;
    w.lag[2] = (now) => Math.max(LAG, until - now);
    w.run(1.5);
    w.run(50, (i) => {
      if (i % 10 === 0) for (const id of [1, 2]) w.p[id].d.push([0.025, 0.085, 0.13][Math.floor(Math.random() * 3)], w.now);
    });
    if (w.p[1].seen.ends[0].kind === "won") hostWins++;
  }
  check(hostWins > 400 && hostWins < 600, `a stall of ${held} s right at GO favours neither (host ${hostWins} of 1000)`);
}
{
  const w = started(1, 2);
  w.run(2);
  w.run(m.PULL_MAX_S + 6, pulls(w, { 1: 0.085, 2: 0.085 }));
  w.p[1].d.challenge(0, w.now);
  w.run(1);
  w.p[2].d.join(w.now);
  w.run(3);
  w.run(12, pulls(w, { 1: 0.02, 2: 0.13 }));
  check(w.p[2].seen.ends[1]?.kind === "won", "nothing of the first bout counts in a rematch");
}
{
  const w = started(1, 2);
  w.run(3);
  const b = w.p[1].d.bout;
  w.p[1].d.onMsg(2, "mark", [1, b.run, 100_000], w.now);
  check(b.guestPull < 1.5, "a wild claim is held to what a player could have pulled");
  w.p[1].d.onMsg(7, "mark", [1, b.run, 900], w.now);
  w.p[2].d.onMsg(7, "done", [1, b.run, 1, 3], w.now);
  check(b.hostPull === 0 && !w.p[2].d.bout.winner, "a third player can neither pull nor decide");
}
{
  const V = m.validArmDuel;
  const out = [...indoors.slice(0, 11), ""];
  check(
    V("open", [1, 5, 20, 0], 1, indoors) && !V("open", [1, 5, 21, 0], 1, indoors) && !V("open", [1, 5, 5, 0], 2, indoors),
    "only the host opens, for at most 20",
  );
  check(!V("open", [1, 5, 5, 1], 1, indoors) && !V("open", [1, 5, 5, 0], 1, out) && !V("open", [1, 5, 5, 0], 1, null), "not against oneself, not outdoors");
  check(V("join", [1, 5], 2, indoors) && !V("join", [1, 5], 1, indoors) && !V("join", [1, 5], 2, out), "someone else joins, indoors");
  check(
    !V("mark", [1, 5, 900], 2, out) && !V("mark", [0, 5, 900], 2, indoors) && !V("mark", [1, 0.5, 900], 2, indoors),
    "no pulling from outdoors or in a bout without a proper name",
  );
  check(V("mark", [1, 5, 900], 2, indoors) && !V("mark", [1, 5, -1], 2, indoors) && !V("mark", [1, 5, 1.5], 2, indoors), "a pull is a whole positive sum");
  check(
    V("done", [1, 5, 2, 9], 1, out) && !V("done", [1, 5, 2, 9], 2, indoors) && !V("done", [1, 5, 2, 61], 1, indoors),
    "only the host decides, also from the doorstep",
  );
  check(
    V("leave", [1, 5, 1], 2, out) &&
      V("leave", [1, 5, 0], 1, indoors) &&
      !V("leave", [1, 5, 1], 1, indoors) &&
      !V("leave", [1, 5], 2, indoors) &&
      !V("roster", [1, 5], 1, indoors),
    "leaving passes, only a guest concedes, unused ops do not",
  );
}
{
  const play = (outcome, { inside = true, money = 50, friend = true } = {}) => {
    const s = m.newState(0, 0, 1);
    s.stats.money = money;
    if (inside) {
      s.player.mode = "inside";
      s.interior = { id: "v12", x: 0, y: 0, z: 0, yaw: 0, seat: -1 };
    }
    m.applyBarGameCommand(s, { type: "bargame", game: "arm", outcome, bet: 10, n: 9, vs: "Aino", friend });
    return s;
  };
  const won = play("win"),
    lost = play("lose"),
    quit = play("quit");
  check(won.stats.money === 60 && lost.stats.money === 40 && quit.stats.money === 40, "the stake moves from the loser to the winner");
  check(
    [won, lost, quit].every((s) => /Aino/.test(s.venueLine)),
    "the lines name the other player",
  );
  check(play("quit", { inside: false }).stats.money === 40, "a bout given up at the door is still paid");
  check(play("quit", { inside: false, friend: false }).stats.money === 50, "a bout against the local still needs the bar");
  check(play("lose", { money: 4 }).stats.money === 0, "nobody pays more than they have");
  check(won.venueLine !== play("win", { friend: false }).venueLine, "a friend's bout has its own lines");
}

if (failures) {
  console.error(`${failures} failed`);
  process.exit(1);
}
