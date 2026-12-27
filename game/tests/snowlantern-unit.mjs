import { buildArt } from "./helpers/art.mjs";

const out = await buildArt({
  contents: `
export * from "./src/snowlantern/rules.ts";
export * from "./src/snowlantern/wire.ts";
export { LanternBook } from "./src/snowlantern/book.ts";
export { validQuest } from "./src/net/protocol.ts";
`,
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const at = { x: 0, y: 0, z: 0 };
const balls = [];
M.RINGS.forEach((n, row) => {
  for (let i = 0; i < n; i++) {
    M.ballAt(row, i, at);
    balls.push({ ...at, row });
  }
});
ok(balls.length === M.BALLS && M.ballsUpTo(M.BUILT) === M.BALLS && M.ballsUpTo(2) === M.RINGS[0] + M.RINGS[1], `a lantern is ${M.BALLS} snowballs`);
const gaps = balls
  .filter((b) => b.row === 0)
  .map((b, i, ring) => Math.hypot(b.x - ring[(i + 1) % ring.length].x, b.z - ring[(i + 1) % ring.length].z) - 2 * M.BALL_R);
ok(
  gaps.every((g) => g > 0.02 && g < 0.12),
  `the candle shows between the snowballs of the first ring (${gaps[0].toFixed(3)} m apart)`,
);
ok(
  balls.every((b) => Math.hypot(b.x, b.z) <= M.BASE_RING_R + 1e-9 && b.y + M.BALL_R <= M.HEIGHT + 1e-9),
  "every snowball lies within the lantern's foot and height",
);
ok(
  M.RINGS.every((_, row) => row === 0 || balls.find((b) => b.row === row).y > balls.find((b) => b.row === row - 1).y),
  "each ring lies above the one before",
);
ok(
  M.CANDLE_Y < M.HEIGHT / 2 && M.SOLID_R < M.ROOM_M / 2 && M.AHEAD_M > M.SOLID_R + 0.3 && M.REACH_M > M.AHEAD_M,
  "it is begun out of the builder's feet and within reach",
);

const PUT = [5, 1234, -5678, 3];
ok(
  M.validLantern(M.PUT, PUT) && M.validLantern(M.PUT, [5, 0, 0, M.BUILT]) && M.validLantern(M.PUT, [5, 0, 0, M.BUILT + M.LIT_BIT]),
  "a lantern of one ring to a lit one may be told",
);
ok(M.validLantern(M.GONE, [5]) && M.validLantern(M.ASK, []), "a lantern may be taken back, and the room asked");
for (const [op, data, why] of [
  [M.PUT, [5, 1234, -5678, 0], "no rings"],
  [M.PUT, [5, 1234, -5678, M.BUILT + 1], "too many rings"],
  [M.PUT, [5, 1234, -5678, 3 + M.LIT_BIT], "lit before it is built"],
  [M.PUT, [5, 1234, -5678, 16], "unknown bits"],
  [M.PUT, [0, 1234, -5678, 3], "no number"],
  [M.PUT, [5, 1234.5, 0, 3], "a place between centimetres"],
  [M.PUT, [5, 3e6, 0, 3], "a place off the map"],
  [M.PUT, [5, 1234, -5678], "too short"],
  [M.PUT, [5, 1234, -5678, 3, 1], "too long"],
  [M.PUT, ["5", 1234, -5678, 3], "a text"],
  [M.GONE, [], "no number"],
  [M.GONE, [5, 1], "too long"],
  [M.ASK, [1], "too long"],
  ["done", [5], "another word"],
])
  ok(!M.validLantern(op, data), `refused: ${op} with ${why}`);
ok(
  [M.PUT, M.GONE, M.ASK].every((op) => M.validQuest(op, M.LANTERN_QID, op === M.PUT ? PUT : op === M.GONE ? [5] : [])),
  "its words pass the relay's own rule, on a server from before the lanterns too",
);
ok(M.mayLantern(M.PUT, PUT, [0]) && !M.mayLantern(M.PUT, PUT, null), "the server takes them only from a player it has seen");
ok(M.mayLantern(M.ASK, [], null) && !M.mayLantern(M.ASK, [1], null), "but an arrival may ask before the server has seen where they stand");
const p = M.decodePut(M.encodePut(77, 12.345, -6.789, M.BUILT + M.LIT_BIT), {});
ok(
  p.sid === 77 && Math.abs(p.x - 12.35) < 1e-9 && Math.abs(p.z + 6.79) < 1e-9 && p.stage === M.BUILT && p.lit === true,
  "a told lantern is read back to the centimetre",
);

/** A room that relays every word to the other pages, as the server does. */
function room() {
  const pages = [];
  const join = (id, { free = () => true, allow = () => true } = {}) => {
    const page = { id, online: true, sent: [], refuse: 0 };
    const send = (catchUp) => (op, data) => {
      if (!page.online || page.refuse-- > 0 || !allow(op, catchUp)) return false;
      page.sent.push([op, data, catchUp]);
      for (const other of pages) if (other !== page && other.online) other.book.hear(id, op, data);
      return true;
    };
    page.book = new M.LanternBook(
      { online: () => page.online, selfId: () => id, send: send(false), sendCatchUp: send(true), inRoom: (who) => pages.some((q) => q.id === who && q.online) },
      { heightAt: (x) => x / 10, free },
      () => 0.5,
    );
    page.run = (s) => {
      for (let t = 0; t < s; t += 0.1) page.book.tick(0.1);
    };
    pages.push(page);
    page.book.welcome();
    return page;
  };
  const run = (s) => {
    for (let t = 0; t < s; t += 0.1) for (const page of pages) page.book.tick(0.1);
  };
  return { join, run };
}
const seen = (page) => page.book.list.map((l) => `${l.owner}:${l.x},${l.z}:${l.stage}${l.lit ? "*" : ""}`).join(" ");

{
  const r = room();
  const a = r.join(1);
  const b = r.join(2);
  r.run(1);
  const l = a.book.begin(10, 20);
  ok(l.owner === 0 && l.stage === 1 && !l.lit && l.y === 1, "a lantern begins as one ring on the ground");
  r.run(1);
  ok(seen(b) === "1:10,20:1", `a friend sees the first ring (${seen(b)})`);
  ok(a.sent.at(-1)[2] === false, "what the player just did is not sent as catching up");
  const rings = [];
  for (let i = 0; i < 10; i++) {
    a.book.addRing(l);
    r.run(1);
    rings.push(b.book.list[0].stage);
  }
  ok(rings.slice(0, 6).join() === "2,3,4,5,6,6", `a friend sees each ring as it comes (${rings})`);
  ok(l.stage === M.BUILT && M.isBuilt(l), "it takes no more rings than it has");
  a.book.light(l);
  r.run(1);
  ok(seen(b) === `1:10,20:${M.BUILT}*`, `a friend sees it built and lit (${seen(b)})`);
  const before = a.sent.length;
  r.run(30);
  ok(a.sent.length === before, "nothing is sent while nothing changes");

  const c = r.join(3);
  r.run(3);
  ok(seen(c) === `1:10,20:${M.BUILT}*`, `a friend who comes later asks and sees it (${seen(c)})`);
  ok(c.sent[0][0] === M.ASK && c.sent[0][2] === true && a.sent.at(-1)[2] === true, "asking and answering are sent as catching up");
  const answered = a.sent.length;
  r.run(10);
  ok(a.sent.length === answered, "having answered, the builder is quiet again");

  b.book.begin(30, 40);
  r.run(1);
  a.online = false;
  r.run(3);
  ok(seen(c).startsWith("1:"), "a builder who drops for a moment keeps their lanterns with friends");
  r.run(5);
  ok(seen(c) === "2:30,40:1" && seen(b) === "0:30,40:1", `a builder's lanterns go with them (${seen(c)})`);
  a.online = true;
  a.book.welcome();
  r.run(3);
  ok(
    seen(c).includes(`1:10,20:${M.BUILT}*`) && seen(a).includes("2:30,40:1"),
    "back in the room, the builder's own lanterns are told again and the others learnt anew",
  );
}

{
  const r = room();
  const a = r.join(1);
  const b = r.join(2);
  r.run(1);
  const l = b.book.begin(30, 40);
  r.run(1);
  ok(seen(a) === "2:30,40:1", "a friend's lantern is known");
  a.online = false;
  b.book.remove(l);
  r.run(2);
  a.online = true;
  a.book.welcome();
  r.run(3);
  ok(seen(a) === "", `a lantern that went while the page was away is not kept (${seen(a)})`);
}

{
  const r = room();
  const a = r.join(1);
  r.run(1);
  a.book.begin(10, 20);
  a.book.begin(20, 20);
  r.run(2);
  const c = r.join(3);
  c.refuse = 3;
  r.run(6);
  ok(seen(c) === "1:10,20:1 1:20,20:1", `an arrival whose asking is refused asks until it is heard (${seen(c)})`);
  const d = r.join(4);
  r.run(0.5);
  a.refuse = 3;
  r.run(6);
  ok(seen(d) === "1:10,20:1 1:20,20:1", `a refused answer is given again (${seen(d)})`);
}

{
  const r = room();
  const a = r.join(1);
  const b = r.join(2);
  r.run(1);
  const l = a.book.begin(10, 20);
  r.run(1);
  a.refuse = 3;
  a.book.remove(l);
  r.run(4);
  ok(seen(b) === "", `a lantern taken back goes from a friend's page, also when the word is first refused (${seen(b)})`);
}

{
  const r = room();
  const a = r.join(1);
  const b = r.join(2);
  r.run(1);
  a.book.begin(10, 20);
  r.run(1);
  a.online = false;
  r.run(2);
  const later = r.join(1);
  r.run(3);
  ok(seen(b) === "1:10,20:1", `what a leaver's number held waits a moment for the newcomer to tell of it (${seen(b)})`);
  r.run(4);
  ok(seen(b) === "", `a newcomer who gets a leaver's number does not inherit their lanterns (${seen(b)})`);
  later.book.begin(10.3, 20);
  r.run(2);
  ok(seen(b) === "1:10.3,20:1", "and builds their own");
}

{
  const r = room();
  const a = r.join(1);
  const b = r.join(2);
  r.run(1);
  a.book.begin(10, 20);
  r.run(1);
  a.online = false;
  r.run(2);
  const back = r.join(5);
  back.book.begin(10.2, 20);
  r.run(3);
  ok(seen(b).includes("5:10.2,20:1") && !seen(b).includes("1:"), `a lantern takes the place of one whose builder has gone (${seen(b)})`);
}

{
  const r = room();
  const a = r.join(1);
  const b = r.join(2);
  r.run(1);
  const first = a.book.begin(0, 0);
  for (let i = 1; i <= M.MAX_MINE; i++) a.book.begin(i * 5, 0);
  ok(a.book.list.length === M.MAX_MINE && !a.book.list.includes(first), `the oldest goes when a lantern more than ${M.MAX_MINE} is begun`);
  r.run(3);
  ok(seen(b) === seen(a).replace(/(^| )0:/g, "$11:"), `friends see the same ones (${seen(b)})`);
  a.book.begin(50, 0);
  r.run(3);
  ok(b.book.list.length === M.MAX_MINE && seen(b) === seen(a).replace(/(^| )0:/g, "$11:"), "a lantern taken back is taken from friends too");
}

{
  const r = room();
  const a = r.join(1);
  const b = r.join(2, { free: (x) => x < 100 });
  r.run(1);
  a.refuse = 3;
  const l = a.book.begin(10, 0);
  r.run(0.5);
  ok(b.book.list.length === 0, "a refused word is not heard");
  r.run(2);
  ok(seen(b) === "1:10,0:1", "and is sent again until it is");
  b.book.hear(1, M.PUT, [9, 1000, 0, 2]);
  ok(b.book.list.length === 1, "no second lantern inside the first");
  b.book.hear(1, M.PUT, [9, 20000, 0, 2]);
  ok(b.book.list.length === 1, "no lantern where one may not stand");
  b.book.hear(1, M.PUT, [l.sid, 20000, 0, 2]);
  ok(b.book.list.length === 0, "a lantern told to a place where none may stand is dropped");
  b.book.hear(1, M.PUT, [9, 2000, 0, 99]);
  b.book.hear(2, M.PUT, [9, 2000, 0, 2]);
  b.book.hear(0, M.PUT, [9, 2000, 0, 2]);
  ok(b.book.list.length === 0, "a broken word, an own echo and a word from nobody change nothing");
  for (let i = 0; i < 10; i++) b.book.hear(1, M.PUT, [100 + i, i * 300, 5000, 1]);
  ok(b.book.list.length === M.MAX_MINE && b.book.list.at(-1).x === 27, `one builder never has more than ${M.MAX_MINE} with a friend`);
  for (let who = 3; who < 30; who++) b.book.hear(who, M.PUT, [1, who * 300, 9000, 1]);
  ok(b.book.list.length === M.MAX_SHOWN - M.MAX_MINE, "friends' lanterns leave room for the player's own");
  for (let i = 0; i <= M.MAX_MINE; i++) b.book.begin(i * 5, -50);
  ok(b.book.list.length === M.MAX_SHOWN, `a page never holds more than ${M.MAX_SHOWN}`);
}

{
  const r = room();
  const a = r.join(1, { allow: (_op, catchUp) => !catchUp });
  const b = r.join(2);
  r.run(1);
  const l = a.book.begin(10, 0);
  r.run(1);
  b.book.welcome();
  r.run(3);
  a.book.remove(l);
  r.run(1);
  ok(a.sent.at(-1)[0] === M.GONE, "a lantern taken back while a retelling waits is still taken back from the room");
}

{
  const r = room();
  const a = r.join(1);
  const b = r.join(2);
  const c = r.join(3);
  r.run(1);
  a.online = false;
  const theirs = b.book.begin(10, 20);
  r.run(1);
  a.online = true;
  a.book.begin(10.3, 20);
  a.book.hear(2, M.PUT, [theirs.sid, 1000, 2000, 1]);
  r.run(6);
  ok(
    seen(a) === "0:10.3,20:1" && seen(b) === "1:10.3,20:1" && seen(c) === "1:10.3,20:1",
    `two who begin at one spot at once end with one lantern that all see (${seen(a)} | ${seen(b)} | ${seen(c)})`,
  );
  const built = b.book.begin(30, 20);
  b.book.addRing(built);
  r.run(2);
  a.book.hear(2, M.PUT, [9, 1030, 2000, 1]);
  c.book.hear(1, M.PUT, [8, 3020, 2000, 1]);
  ok(seen(a).startsWith("0:10.3,20:1") && seen(c).includes("2:30,20:2"), "a lantern already standing does not give way");
}

{
  const r = room();
  const b = r.join(2);
  const friends = [];
  for (let who = 3; who < 12; who++) friends.push(r.join(who));
  r.run(2);
  friends.forEach((f, i) => {
    for (let k = 0; k < M.MAX_MINE; k++) f.book.begin(i * 10, k * 10);
  });
  r.run(20);
  const full = M.MAX_SHOWN - M.MAX_MINE;
  ok(b.book.list.length === full, `a full page leaves the rest out (${b.book.list.length})`);
  for (let k = 0; k < M.MAX_MINE; k++) b.book.begin(500, k * 10);
  const watcher = r.join(30, { free: (x) => x >= 400 });
  r.run(4);
  const ofB = () => watcher.book.list.filter((l) => l.owner === 2).length;
  ok(ofB() === M.MAX_MINE, `friends see the full page's own lanterns (${ofB()})`);
  const asksBefore = b.sent.filter(([op]) => op === M.ASK).length;
  friends[0].online = false;
  b.refuse = 3;
  let fewest = ofB();
  for (let t = 0; t < 15; t += 0.1) {
    r.run(0.1);
    fewest = Math.min(fewest, ofB());
  }
  ok(b.book.list.length === M.MAX_SHOWN, `and asks for them when one goes (${b.book.list.length})`);
  const asks = b.sent.filter(([op]) => op === M.ASK).slice(asksBefore);
  ok(asks.length === 1 && asks[0][1].length === 0 && asks[0][2] === true, `asking once, in the word every release answers (${JSON.stringify(asks)})`);
  ok(fewest === M.MAX_MINE, `so its own lanterns never leave a friend's page (${fewest})`);
  b.online = false;
  r.join(2);
  r.run(7);
  ok(ofB() === 0, "while a newcomer who got the same number and tells of none is left with none");
}

{
  const r = room();
  const a = r.join(1);
  const b = r.join(2);
  r.run(1);
  const kept = a.book.begin(10, 0);
  const dropped = a.book.begin(20, 0);
  r.run(2);
  a.online = false;
  a.book.remove(dropped);
  a.online = true;
  a.book.welcome();
  let fewest = b.book.list.length;
  for (let t = 0; t < 5; t += 0.1) {
    r.run(0.1);
    fewest = Math.min(fewest, b.book.list.filter((l) => l.sid === kept.sid).length);
  }
  ok(fewest === 1 && seen(b) === "1:10,0:1 1:20,0:1", `one who comes back keeps their lanterns at friends without a blink (${seen(b)})`);
  r.run(3);
  ok(seen(b) === "1:10,0:1", `and the one they no longer have goes (${seen(b)})`);
}

{
  const r = room();
  const a = r.join(1);
  const b = r.join(2);
  r.run(1);
  a.book.begin(10, 0);
  r.run(2);
  a.online = false;
  r.run(1);
  const later = r.join(1);
  for (let k = 0; k < 5; k++) later.book.remove(later.book.begin(900, 0));
  later.book.begin(10.2, 0);
  r.run(3);
  ok(seen(b) === "1:10.2,0:1", `a lantern waiting to be told of again gives way to the newcomer's own (${seen(b)})`);
}

{
  const r = room();
  const b = r.join(2);
  for (const sid of [2, 3, 1]) b.book.hear(1, M.PUT, [sid, sid * 1000, 0, 1]);
  b.book.hear(1, M.ASK, []);
  for (const sid of [2, 3, 4]) b.book.hear(1, M.PUT, [sid, sid * 1000, 0, 1]);
  ok(seen(b) === "1:20,0:1 1:30,0:1 1:40,0:1", `a builder's fourth takes the place of one not told of again, not of one that was (${seen(b)})`);
}

if (bad) process.exit(1);
