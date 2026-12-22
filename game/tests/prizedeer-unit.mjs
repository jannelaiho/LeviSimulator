import { installStorageStub } from "./helpers/browser.mjs";
import { build } from "esbuild";
import { flatSource } from "./flat-source.mjs";

const out = await build({
  stdin: {
    contents: [
      `import "./src/render/flagSim.ts";`,
      `export * from "./src/prizeDeer/rules.ts";`,
      `export * from "./src/prizeDeer/wire.ts";`,
      `export * from "./src/prizeDeer/link.ts";`,
      `export { earCuts, MARKS } from "./src/prizeDeer/earmark.ts";`,
      `export { REINDEER_TINTS } from "./src/npc/beast/tints.ts";`,
      `export { REINDEER_COATS } from "./src/npc/beast/coats.ts";`,
      `export { validQuest } from "./src/net/protocol.ts";`,
      `export { newState, serialize, deserialize } from "./src/sim/state.ts";`,
      `export { PADDOCK_R, stepHome } from "../places/levi/content/tours/paddock.ts";`,
      `export { Rules } from "./src/events/rules.ts";`,
      `export { slalomField } from "./src/events/schedule.ts";`,
      `export { applyCommand } from "./src/sim/commands.ts";`,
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
installStorageStub();
const g = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

const command = (s, cmd) => g.applyCommand(s, { type: "prizeDeer", cmd }, null);
let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

{
  const s = g.newState();
  g.cleanPrizeDeer(s);
  ok(!("prizeDeer" in s), "a save from before the prize is left alone");
  command(s, { a: "name", name: "Nalle" });
  ok(!s.prizeDeer, "nothing to name without a win");
  command(s, { a: "win" });
  const won = structuredClone(s.prizeDeer);
  ok(won.name === null && won.tint < g.REINDEER_TINTS && won.mark < g.MARKS, "a win gives a reindeer without a name");
  command(s, { a: "win" });
  ok(JSON.stringify(won) === JSON.stringify(s.prizeDeer), "a second win changes nothing");
  command(s, { a: "name", name: "  <b>Pörrö</b> 🦌" });
  ok(s.prizeDeer.name === "bPörröb", "a name goes through the nickname filter");
  command(s, { a: "name", name: "!" });
  ok(s.prizeDeer.name === "bPörröb", "a name the filter empties is refused");
  command(s, { a: "win" });
  ok(s.prizeDeer.name === "bPörröb", "winning again keeps the name");
  const back = g.deserialize(g.serialize(s));
  g.cleanPrizeDeer(back);
  ok(JSON.stringify(back.prizeDeer) === JSON.stringify(s.prizeDeer), "the reindeer survives a save");
}
{
  const s = g.newState();
  s.prizeDeer = { v: 1, name: "<img onerror=x>", tint: 99, mark: -4, hoof: 3 };
  g.cleanPrizeDeer(s);
  ok(s.prizeDeer.name === "imgonerrorx" && s.prizeDeer.tint === 0 && s.prizeDeer.mark === 0, "an edited save is put right");
  ok(s.prizeDeer.hoof === 3, "a field from a newer game is kept");
  for (const junk of [null, 7, "x"]) {
    s.prizeDeer = junk;
    g.cleanPrizeDeer(s);
    ok(!("prizeDeer" in s), `${JSON.stringify(junk)} in a save is no reindeer`);
  }
}
ok(g.REINDEER_TINTS === g.REINDEER_COATS.length, "every coat can be won");
{
  let uncut = 0;
  const seen = new Set();
  for (let m = 0; m < g.MARKS; m++) {
    const [l, r] = g.earCuts(m);
    const all = [l.tip, l.front, l.back, r.tip, r.front, r.back];
    if (all.every((c) => c === 0)) uncut++;
    if (all.some((c) => !(c >= 0 && c < 4))) uncut = NaN;
    seen.add(all.join());
  }
  ok(uncut === 0 && seen.size >= g.MARKS - 1, "every earmark has a cut and tells its owner apart");
}
{
  const names = ["Nalle", "Pörrö", "Jäätelöauto_10", "北極の熊", "𐐀".repeat(16), "ab"];
  for (const name of names) {
    const data = g.encodePrizeDeer({ name, tint: 4, mark: g.MARKS - 1 });
    const relayed = g.validQuest("prog", g.PRIZE_DEER_QID, data);
    ok(relayed && JSON.stringify(relayed.data) === JSON.stringify(data), `the previous server relays ${name} unchanged`);
    ok(g.validPrizeDeer("prog", data) && g.decodePrizeDeer(data)?.name === name, `${name} arrives as it was`);
  }
  const good = g.encodePrizeDeer({ name: "Nalle", tint: 1, mark: 5 });
  const text = (s) => Buffer.from(s).toString("base64url");
  const refused = [
    ["prog", [1, 5]],
    ["prog", [9, 5, good[2]]],
    ["prog", [1, 1e6, good[2]]],
    ["prog", [1, 5, "%%%"]],
    ["prog", [1, 5, "A"]],
    ["prog", [1, 5, Buffer.from([0xff, 0xfe]).toString("base64url")]],
    ["prog", [1, 5, text("<b>x</b>")]],
    ["prog", [1, 5, text("x")]],
    ["prog", [1, 5, text("a".repeat(17))]],
    ["prog", [1, 5, good[2], "", "", ""]],
    ["prog", ["1", 5, good[2]]],
    ["join", [1]],
    ["done", good],
  ];
  ok(
    refused.every(([op, d]) => !g.validPrizeDeer(op, d)),
    "the server refuses a bad name, coat, mark or message",
  );
  ok(g.validPrizeDeer("join", []), "the server lets a visitor ask");
  ok(
    g.validPrizeDeer("leave", []) && !g.validPrizeDeer("leave", [1]) && g.validQuest("leave", g.PRIZE_DEER_QID, []),
    "both servers relay that a reindeer is gone",
  );
  ok(
    /\w+\.qid===PRIZE_DEER_QID&&!validPrizeDeer\(\w+\.op,\w+\.data\)\)return/.test(flatSource(new URL("../worker/room.ts", import.meta.url))),
    "the room checks them",
  );
}
{
  const room = { name: "sirkka", online: true, id: 1, sent: [], there: new Set([2, 3]), full: false };
  const link = new g.PrizeDeerLink({
    online: () => room.online,
    self: () => room.id,
    room: () => room.name,
    present: (id) => room.there.has(id),
    send: (op, data) => !room.full && room.sent.push([op, data]) > 0,
    random: () => 0.5,
  });
  const deer = { name: "Nalle", tint: 1, mark: 5 };
  const ops = () =>
    room.sent
      .splice(0)
      .map(([op]) => op)
      .join();
  link.tick(0, deer, false);
  link.tick(1, deer, false);
  ok(ops() === "", "nothing is sent at once on joining");
  link.tick(2, deer, false);
  ok(ops() === "prog", "the room hears about a named reindeer");
  for (let t = 3; t < 60; t++) link.tick(t, deer, false);
  ok(ops() === "", "and hears it once");
  link.tick(60, deer, true);
  link.tick(61, deer, true);
  ok(ops() === "join", "a visitor at the farm asks once");
  for (let t = 62; t < 72; t++) {
    link.hear(2, "join", [], t);
    link.tick(t + 0.9, deer, true);
  }
  ok(room.sent.length <= 3 && room.sent.length > 0, `a player who keeps asking gets few answers (${room.sent.length} in 10 s)`);
  ops();
  link.tick(80, deer, true);
  ops();
  link.changed(90);
  room.full = true;
  link.tick(90, deer, true);
  room.full = false;
  link.tick(90.5, deer, true);
  ok(ops() === "prog", "a new name the relay had no room for is sent again");
  link.hear(2, "prog", g.encodePrizeDeer({ name: "Pörrö", tint: 2, mark: 9 }), 91);
  link.hear(3, "prog", [0, 0, "????"], 91);
  link.hear(1, "prog", g.encodePrizeDeer(deer), 91);
  ok(link.others.size === 1 && link.others.get(2).name === "Pörrö", "only another player's readable reindeer is kept");
  room.there.delete(2);
  link.tick(92, deer, true);
  ok(link.others.size === 0, "it leaves with its owner");
  room.online = false;
  link.tick(93, deer, true);
  room.online = true;
  link.tick(94, deer, true);
  link.tick(97, deer, true);
  ok(ops() === "join,prog", "after a lost connection it asks and tells again");
  link.changed(110);
  room.full = true;
  link.tick(110, null, true);
  room.full = false;
  link.tick(110.5, null, true);
  ok(ops() === "leave", "changing to a character without a reindeer tells the room, also when the relay was full");
  link.changed(110.6);
  link.tick(110.6, deer, true);
  room.online = false;
  link.tick(110.7, null, true);
  room.online = true;
  link.changed(110.8);
  link.tick(110.8, null, true);
  ok(/leave/.test(ops()), "also when the change came during a lost connection");
  link.hear(2, "join", [], 111);
  link.tick(120, null, true);
  ok(ops() === "", "a player without a named reindeer stays silent");
  const other = g.encodePrizeDeer({ name: "Pörrö", tint: 2, mark: 9 });
  room.there.add(2);
  link.hear(2, "prog", other, 121);
  link.hear(3, "prog", other, 121);
  link.hear(3, "leave", [], 122);
  ok(link.others.size === 1 && link.others.has(2), "a reindeer goes when its owner says so");
  room.name = "levi";
  room.full = true;
  link.tick(123, deer, true);
  ok(link.others.size === 0, "a quick change of room leaves the old room's reindeer behind");
  room.full = false;
  link.tick(123.5, deer, true);
  link.tick(126, deer, true);
  ok(ops() === "join,prog", "and asks and tells in the new one, also when the relay was full");
  link.hear(2, "join", [], 140);
  link.tick(140.1, deer, true);
  ok(ops() === "", "an answer waits its turn");
  link.tick(141.5, deer, true);
  ok(ops() === "prog", "and then comes");
  link.hear(2, "prog", other, 142);
  room.online = false;
  link.tick(143, deer, true);
  ok(link.others.size === 0, "offline the others are gone");
}
{
  const gates = [{ x: 0, z: 20 }];
  const rules = new g.Rules({ slalom: { gates, start: [0, 0], finish: [0, 100], path: { total: 105 } } });
  const day = { id: "slalom-1", kind: "slalom", start: 0, end: 1e9, x: 0, z: 0 };
  rules.active = () => day;
  rules.attend = () => {};
  let wins = 0;
  rules.onSlalomWin = () => (wins++ ? null : "A reindeer.");
  const race = (seconds) => {
    const s = g.newState();
    const hs = rules.state(s);
    hs.run = { id: day.id, t: seconds, next: 1, missed: 0, still: 0 };
    s.player.x = 0;
    s.player.z = 95;
    s.player.mode = "ski";
    rules.tickSlalom(s, 0, []);
    return s.events.map((e) => e.text).join(" ");
  };
  ok(/A reindeer\./.test(race(5)) && wins === 1, "first place in the slalom wins a reindeer");
  ok(!/A reindeer\./.test(race(5)) && wins === 2, "a win with nothing left to give says nothing more");
  const second = g.slalomField(day, 105)[0].t + 0.01;
  ok(/place 2\//.test(race(second)) && wins === 2, "second place wins none");
}

{
  const R = g.PADDOCK_R;
  const post = (i) => [Math.cos((i / 22) * Math.PI * 2) * R, Math.sin((i / 22) * Math.PI * 2) * R];
  const fence = Array.from({ length: 21 }, (_, i) => [post(i), post(i + 1)]);
  const world = {
    collide(at, radius) {
      let hit = false;
      for (const [[ax, az], [bx, bz]] of fence) {
        const t = Math.max(0, Math.min(1, ((at.x - ax) * (bx - ax) + (at.z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2)));
        const dx = at.x - (ax + (bx - ax) * t);
        const dz = at.z - (az + (bz - az) * t);
        const d = Math.hypot(dx, dz);
        if (d >= radius) continue;
        at.x += (dx / d) * (radius - d);
        at.z += (dz / d) * (radius - d);
        hit = true;
      }
      return hit;
    },
  };
  const middle = { x: 300, z: -80 };
  const moved = {
    collide: (at, radius) => {
      const local = { x: at.x - middle.x, z: at.z - middle.z };
      const hit = world.collide(local, radius);
      at.x = local.x + middle.x;
      at.z = local.z + middle.z;
      return hit;
    },
  };
  const walk = (angle, from, yaw) => {
    const d = { x: middle.x + Math.cos(angle) * from, z: middle.z + Math.sin(angle) * from, yaw, v: 0 };
    const at = { x: 0, z: 0 };
    let t = 0;
    while (t < 200 && g.stepHome(d, middle, at, moved, 1 / 60)) t += 1 / 60;
    return t;
  };
  const slowest = (from) => {
    let worst = 0;
    for (let a = 0; a < 24; a++) for (const yaw of [0, 2, 4]) worst = Math.max(worst, walk((a / 24) * Math.PI * 2, from, yaw));
    return worst;
  };
  for (const from of [R - 2.2, R - 1.5, R - 0.7])
    ok(slowest(from) < 12, `left ${from} m from the middle, inside the fence, it is back in seconds (${slowest(from).toFixed(1)})`);
  for (const from of [R + 0.6, R + 3, R + 25]) ok(slowest(from) < 120, `left ${from} m from the middle, it finds the gate (${slowest(from).toFixed(1)} s)`);
}

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);
