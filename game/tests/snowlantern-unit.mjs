import { buildArt } from "./helpers/art.mjs";

const out = await buildArt({
  contents: `
export * from "./src/snowlantern/rules.ts";
export * from "./src/snowlantern/wire.ts";
export { LanternBook } from "./src/snowlantern/book.ts";
export * from "./src/snowlantern/keep.ts";
export { SnowKeep } from "./src/snowman/keep.ts";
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

/** A room that relays every word to the other pages, as the server does; with `keep`, as a server that keeps lanterns does. */
function room(keep = null) {
  const pages = [];
  const clock = { now: 1e9 };
  const roomSays = () => {
    for (const [op, data] of keep?.take() ?? []) for (const page of pages) if (page.online) page.book.hear(M.LANTERN_ROOM_ID, op, data);
  };
  const leave = (page) => {
    page.online = false;
    keep?.leave(page.id, clock.now);
    roomSays();
  };
  const sweep = () => {
    keep.sweep(new Set(pages.filter((p) => p.online).map((p) => p.id)), clock.now);
    roomSays();
  };
  const join = (id, { free = () => true, allow = () => true, tok = `t${id}` } = {}) => {
    const page = { id, online: true, sent: [], refuse: 0 };
    const send = (catchUp) => (op, data) => {
      if (!page.online || page.refuse-- > 0 || !allow(op, catchUp)) return false;
      page.sent.push([op, data, catchUp]);
      const heard = keep?.hear(page.id, tok, op, data, clock.now) ?? { relay: true, answer: [] };
      if (!heard.relay) return true;
      for (const other of pages) if (other !== page && other.online) other.book.hear(page.id, op, data);
      for (const [o, d] of heard.answer) page.book.hear(M.LANTERN_ROOM_ID, o, d);
      roomSays();
      return true;
    };
    page.book = new M.LanternBook(
      {
        online: () => page.online,
        selfId: () => page.id,
        send: send(false),
        sendCatchUp: send(true),
        inRoom: (who) => pages.some((q) => q.id === who && q.online),
      },
      { heightAt: (x) => x / 10, free },
      () => 0.5,
    );
    page.run = (s) => {
      for (let t = 0; t < s; t += 0.1) page.book.tick(0.1);
    };
    pages.push(page);
    page.book.welcome("sirkka");
    return page;
  };
  const run = (s, watch) => {
    for (let t = 0; t < s; t += 0.1) {
      for (const page of pages) page.book.tick(0.1);
      watch?.();
    }
  };
  /** The server starts anew from what it stored, and the pages come back one after the other, under the numbers of `ids`; 0 stays away. */
  const restart = (ids, watch) => {
    const back = [...pages];
    for (const page of back) page.online = false;
    keep.load(JSON.parse(JSON.stringify(keep.save())));
    keep.sweep(new Set(back.filter((page, i) => page.id === ids[i]).map((page) => page.id)), clock.now);
    keep.take();
    run(1, watch);
    back.forEach((page, i) => {
      if (!ids[i]) return;
      page.id = ids[i];
      page.online = true;
      page.book.welcome("sirkka");
      run(0.7, watch);
    });
    run(9, watch);
  };
  return { join, run, leave, sweep, clock, restart };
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
  a.book.welcome("sirkka");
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
  a.book.welcome("sirkka");
  r.run(7);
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
  b.book.welcome("sirkka");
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
  a.book.welcome("sirkka");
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

const finished = (page, x, z) => {
  const l = page.book.begin(x, z);
  for (let k = 1; k < M.BUILT; k++) page.book.addRing(l);
  page.book.light(l);
  return l;
};
const ROOM = M.LANTERN_ROOM_ID;

{
  const keep = new M.LanternKeep();
  const r = room(keep);
  const a = r.join(1);
  const b = r.join(2);
  r.run(1);
  finished(a, 10, 0);
  a.book.begin(20, 0);
  r.run(3);
  ok(seen(b) === `1:10,0:${M.BUILT}* 1:20,0:1`, `friends see a builder's lanterns (${seen(b)})`);
  r.leave(a);
  let fewest = 1;
  for (let t = 0; t < 8; t += 0.1) {
    r.run(0.1);
    fewest = Math.min(fewest, b.book.list.filter((l) => l.x === 10).length);
  }
  ok(
    fewest === 1 && seen(b) === `${ROOM}:10,0:${M.BUILT}*`,
    `the room keeps a finished lantern of a builder who left, with no blink, and not a begun one (${seen(b)})`,
  );
  ok(b.book.list[0].ringAgeS > 5, "and it is the same lantern, not one built anew");
  const c = r.join(3);
  r.run(3);
  ok(seen(c) === seen(b), `one who comes later sees it (${seen(c)})`);
  ok(keep.save().list.length === 1 && keep.list.length === 1, "and the room stores it");
  r.run(20);
  ok(seen(b) === `${ROOM}:10,0:${M.BUILT}*` && seen(c) === seen(b), "it stays while nobody of its builder's is there");

  r.clock.now += M.CANDLE_BURNS_MS + 1;
  r.sweep();
  ok(seen(b) === `${ROOM}:10,0:${M.BUILT}` && seen(c) === seen(b), `its candle burns down (${seen(b)})`);
  r.clock.now += M.LANTERN_STANDS_MS;
  r.sweep();
  ok(seen(b) === "" && seen(c) === "" && keep.list.length === 0, `and the next day it is gone (${seen(b)})`);
}

{
  const keep = new M.LanternKeep();
  const r = room(keep);
  const a = r.join(1);
  const b = r.join(2);
  r.run(1);
  finished(a, 10, 0);
  r.run(3);
  a.online = false;
  const reloaded = r.join(1);
  let fewest = 1;
  for (let t = 0; t < 8; t += 0.1) {
    r.run(0.1);
    fewest = Math.min(fewest, b.book.list.length);
  }
  ok(
    fewest === 1 && seen(b) === `${ROOM}:10,0:${M.BUILT}*` && seen(reloaded) === seen(b),
    `a builder who reloads the page finds the lantern kept, as friends do without a blink (${seen(b)} | ${seen(reloaded)})`,
  );
}

{
  const keep = new M.LanternKeep();
  const r = room(keep);
  const a = r.join(1);
  const b = r.join(2);
  r.run(1);
  const mine = finished(a, 10, 0);
  r.run(3);
  r.leave(a);
  r.run(1);
  a.online = true;
  a.book.welcome("sirkka");
  let fewest = 1;
  for (let t = 0; t < 8; t += 0.1) {
    r.run(0.1);
    fewest = Math.min(fewest, b.book.list.length);
  }
  ok(
    fewest === 1 && seen(a) === `0:10,0:${M.BUILT}*` && seen(b) === `1:10,0:${M.BUILT}*` && b.book.list[0].sid === mine.sid,
    `a builder whose connection came back has the lantern again, once, and friends see it as theirs (${seen(a)} | ${seen(b)})`,
  );
  ok(keep.list.length === 1 && keep.list[0].owner === 1 && keep.list[0].sid === mine.sid, "and so does the room");
  a.book.remove(mine);
  r.run(2);
  ok(seen(b) === "" && keep.list.length === 0, "which they can take away as before");
}

{
  const keep = new M.LanternKeep();
  const r = room(keep);
  const a = r.join(1);
  const b = r.join(2);
  r.run(1);
  const mine = finished(a, 10, 0);
  r.run(3);
  a.book.hear(9, M.PUT, [1, 1010, 0, 1]);
  a.book.remove(a.book.begin(900, 0));
  let fewest = 1;
  for (let t = 0; t < 8; t += 0.1) {
    r.run(0.1);
    fewest = Math.min(fewest, b.book.list.length);
  }
  ok(
    a.sent.filter(([op]) => op === M.ASK).length === 2 && fewest === 1 && seen(a) === `0:10,0:${M.BUILT}*` && seen(b) === `1:10,0:${M.BUILT}*`,
    `a page that only asks again keeps its lanterns, at friends and in the room (${seen(a)} | ${seen(b)})`,
  );
  ok(keep.list.length === 1 && keep.list[0].owner === 1 && keep.list[0].sid === mine.sid, "under its own name");
  a.book.hear(9, M.PUT, [1, 1010, 0, 1]);
  a.book.remove(a.book.begin(900, 0));
  a.book.remove(mine);
  r.run(8);
  ok(seen(b) === "" && keep.list.length === 0, `and one it takes away while the room holds it goes from the room too (${seen(b)})`);
}

{
  const keep = new M.LanternKeep();
  const r = room(keep);
  const watcher = r.join(50);
  for (let who = 1; who <= 5; who++) {
    const p = r.join(who);
    r.run(1);
    for (let k = 0; k < M.MAX_MINE; k++) finished(p, who * 10, k * 10);
    r.run(4);
    r.leave(p);
    r.clock.now += 1000;
  }
  r.run(8);
  ok(watcher.book.list.length === 15, `the room gives leavers a while to come back before any lantern makes room (${watcher.book.list.length})`);
  r.clock.now += M.MAY_RETURN_MS;
  r.sweep();
  r.run(1);
  const kept = keep.list.filter((e) => e.owner === ROOM);
  ok(
    M.LANTERN_ROOM_CAP === 12 && ROOM === -1 && kept.length === 12 && kept[0].x === 2000,
    `the room keeps the 12 newest (${kept.length}, oldest at ${kept[0].x})`,
  );
  ok(watcher.book.list.length === 12 && watcher.book.list.every((l) => l.owner === ROOM), `and a page shows them all (${watcher.book.list.length})`);
  const late = r.join(60);
  r.run(3);
  ok(late.book.list.length === 12 && late.book.list.every((l) => l.owner === ROOM), `also one that comes later (${late.book.list.length})`);
  late.online = false;

  const stays = r.join(7);
  r.run(1);
  const own = [0, 1].map((k) => finished(stays, 55, k * 10));
  r.run(4);
  stays.book.hear(9, M.PUT, [1, 5510, 0, 1]);
  stays.book.remove(stays.book.begin(900, 900));
  r.run(8);
  ok(
    keep.list.filter((e) => e.owner === ROOM).length === M.LANTERN_ROOM_CAP &&
      keep.list.filter((e) => e.owner === 7 && e.by === undefined).length === 2 &&
      stays.sent.filter(([op]) => op === M.ASK).length === 2,
    `a builder who is there and only asks again takes no kept lantern's place (${keep.list.map((e) => `${e.owner}/${e.by ?? ""}`)} | ${seen(stays)})`,
  );
  for (const l of own) stays.book.remove(l);
  r.run(3);

  const back = r.join(6, { tok: "t5" });
  r.run(1);
  const fresh = back.book.begin(50, 30);
  r.run(2);
  const theirs = () => keep.list.filter((e) => e.tok === "t5");
  ok(
    theirs()
      .map((e) => e.z)
      .join() === "1000,2000,3000",
    `a builder has at most ${M.MAX_MINE} in the room, kept ones included (${theirs().map((e) => e.z)})`,
  );
  ok(watcher.book.list.filter((l) => l.x === 50).length === M.MAX_MINE, "and friends see the oldest kept one go for the new one");
  for (let k = 1; k < M.BUILT; k++) back.book.addRing(fresh);
  r.run(3);
  back.online = false;
  r.join(6, { tok: "t5" });
  r.run(8);
  ok(theirs().length === M.MAX_MINE && theirs().every((e) => e.owner === ROOM), `also after a reload (${theirs().map((e) => e.owner)})`);
  const asked = new M.LanternKeep();
  asked.load({ next: 50, list: Array.from({ length: 12 }, (_, i) => ({ owner: ROOM, sid: i + 1, x: i * 100, z: 0, state: M.BUILT, at: 1e9, osid: i + 1 })) });
  asked.hear(7, "t7", M.PUT, [5, 9000, 0, M.BUILT], 1e9);
  asked.hear(7, "t7", M.ASK, [], 1e9);
  asked.hear(7, "t7", M.ASK, [], 1e9);
  asked.leave(8, 1e9);
  asked.sweep(new Set([7]), 1e9);
  ok(asked.list.length === 13 && asked.list[0].sid === 1, "a builder who asked anew, twice even, and is still there pushes no kept lantern out");
  asked.leave(7, 1e9);
  asked.sweep(new Set(), 1e9 + M.MAY_RETURN_MS);
  ok(asked.list.length === 12 && asked.list[0].sid === 2, "until they leave");
  const full = new M.LanternKeep();
  const stored = (sid, more) => ({ owner: ROOM, sid, x: sid * 100, z: 0, state: M.BUILT, at: 1e9, osid: sid, ...more });
  full.load({ next: 50, list: [...Array.from({ length: M.LANTERN_ROOM_CAP }, (_, i) => stored(i + 1)), stored(40, { by: 7 })] });
  full.sweep(new Set([7]), 1e9);
  ok(full.list.length === M.LANTERN_ROOM_CAP + 1, "a lantern whose builder asked anew and is still there is over and above the room's own");
  full.sweep(new Set(), 1e9);
  full.sweep(new Set(), 1e9 + M.MAY_RETURN_MS);
  ok(full.list.length === M.LANTERN_ROOM_CAP && full.list.at(-1).sid === 40 && full.take().length === 1, "until they leave: then the oldest goes for it");
}

{
  const keep = new M.LanternKeep();
  const r = room(keep);
  const a = r.join(1);
  const b = r.join(2);
  r.run(1);
  finished(a, 10, 0);
  r.run(3);
  r.leave(a);
  r.run(1);
  const sent = b.sent.length;
  b.book.hear(ROOM, M.GONE, [keep.list[0].sid]);
  const over = b.book.begin(10, 0);
  r.run(2);
  const c = r.join(3);
  r.run(3);
  ok(
    b.sent.length > sent && keep.list.length === 1 && keep.list[0].owner === ROOM && seen(c) === `${ROOM}:10,0:${M.BUILT}*`,
    `a word for the spot of a kept lantern from another than its builder is not passed on, and takes nothing over (${seen(c)})`,
  );
  b.book.remove(over);
  const spot = new M.LanternKeep();
  spot.hear(3, "t3", M.PUT, [5, 500, 0, 1], 1e9);
  spot.hear(1, "t1", M.PUT, [7, 1000, 0, M.BUILT], 1e9);
  spot.hear(4, "t4", M.PUT, [6, 1000, 0, 1], 1e9);
  spot.leave(1, 1e9);
  ok(
    !spot.hear(3, "t3", M.PUT, [5, 1000, 0, 1], 1e9).relay &&
      !spot.hear(4, "t4", M.PUT, [6, 1000, 0, 2], 1e9).relay &&
      spot.hear(1, "t1", M.PUT, [7, 1000, 0, M.BUILT], 1e9).relay,
    "nor a lantern of their own moved there, or told of there before: only its builder's page is heard for that spot",
  );
  spot.hear(8, "t8", M.PUT, [1, 3000, 0, M.BUILT], 1e9);
  spot.hear(9, "t9", M.PUT, [2, 3000, 0, M.BUILT], 1e9);
  spot.hear(9, "t9", M.ASK, [], 1e9);
  ok(
    spot.list.filter((e) => e.x === 3000).length === 1 && spot.list.find((e) => e.x === 3000).owner === 8,
    "and no second lantern is kept on the spot of a present builder's",
  );
  const longest = new M.LanternKeep();
  longest.hear(1, "t1", M.PUT, [1, 100, 0, M.BUILT], 1e9);
  for (let who = 2; who <= 13; who++) {
    longest.hear(who, `t${who}`, M.PUT, [1, who * 100, 0, M.BUILT], 1e9);
    longest.leave(who, 1e9 + who);
  }
  longest.leave(1, 1e9 + 100);
  longest.sweep(new Set(), 1e9 + 100 + M.MAY_RETURN_MS);
  ok(
    longest.list.length === 12 && longest.list.some((e) => e.x === 100) && !longest.list.some((e) => e.x === 200),
    "the room's oldest is the one left longest ago, not the one built first",
  );
  const HOUR = 3_600_000;
  const T = 1e9;
  const reloads = {
    "whose old connection closed first": (keep, now) => {
      keep.leave(1, now);
      keep.hear(9, "t1", M.ASK, [], now + 2000);
      return 9;
    },
    "whose new page came before the old connection closed": (keep, now) => {
      keep.hear(1, "t1", M.ASK, [], now);
      return 1;
    },
  };
  for (const [how, reload] of Object.entries(reloads)) {
    const keep = new M.LanternKeep();
    keep.hear(1, "t1", M.PUT, [1, 100, 0, M.BUILT + M.LIT_BIT], T);
    const id = reload(keep, T);
    for (let who = 11; who <= 22; who++) {
      keep.hear(who, `t${who}`, M.PUT, [1, who * 100, 0, M.BUILT], T);
      keep.leave(who, T + HOUR + who);
    }
    keep.save();
    keep.leave(id, T + 5 * HOUR);
    keep.sweep(new Set(), T + 5 * HOUR + M.MAY_RETURN_MS);
    const theirs = keep.list.find((e) => e.x === 100);
    ok(
      keep.list.length === 12 && theirs && !keep.list.some((e) => e.x === 1100) && keep.dirty,
      `nor that of a builder ${how} when they reloaded, and who left last`,
    );
    keep.take();
    keep.sweep(new Set(), T + 10 * HOUR);
    ok(theirs?.state === M.BUILT + M.LIT_BIT && keep.take().length === 0, "whose candle burns on from their leaving");
    keep.sweep(new Set(), T + 11 * HOUR);
    ok(theirs?.state === M.BUILT && keep.take().length === 1, "for six hours");

    const long = new M.LanternKeep();
    long.hear(1, "t1", M.PUT, [1, 100, 0, M.BUILT + M.LIT_BIT], T);
    const still = reload(long, T);
    long.take();
    const stored = JSON.parse(JSON.stringify(long.save()));
    long.sweep(new Set([still]), T + 30 * HOUR);
    ok(long.list[0]?.state === M.BUILT + M.LIT_BIT && long.take().length === 0, "and does not age while they are still in the room");
    long.sweep(new Set(), T + 31 * HOUR);
    ok(long.list[0]?.at === T + 31 * HOUR && long.list[0].by === undefined, "until a sweep finds them gone");
    const restarted = new M.LanternKeep();
    restarted.load(stored);
    restarted.sweep(new Set([still]), T + 30 * HOUR);
    ok(restarted.list[0]?.state === M.BUILT + M.LIT_BIT, "nor in a room that restarted meanwhile");
  }
  const crowded = () => {
    const keep = new M.LanternKeep();
    for (let who = 11; who <= 22; who++) {
      keep.hear(who, `t${who}`, M.PUT, [1, who * 100, 0, M.BUILT], T);
      keep.leave(who, T + who);
    }
    for (let sid = 1; sid <= M.MAX_MINE; sid++) keep.hear(1, "t1", M.PUT, [sid, sid * 5000, 0, M.BUILT], T + HOUR);
    keep.take();
    return keep;
  };
  const gone = (keep) => keep.take().filter(([op]) => op === M.GONE).length;
  for (const [how, reload] of Object.entries(reloads)) {
    const keep = crowded();
    const id = reload(keep, T + 2 * HOUR);
    keep.sweep(new Set([id]), T + 2 * HOUR + 5000);
    keep.sweep(new Set([id]), T + 3 * HOUR);
    ok(keep.list.length === 15 && gone(keep) === 0, `beside twelve kept ones, a builder of three ${how} pushes none out`);
    keep.leave(id, T + 4 * HOUR);
    keep.sweep(new Set(), T + 4 * HOUR + M.MAY_RETURN_MS - 1);
    ok(keep.list.length === 15 && gone(keep) === 0, "nor, for a while, when they leave");
    keep.sweep(new Set(), T + 4 * HOUR + M.MAY_RETURN_MS);
    ok(
      keep.list.length === 12 && gone(keep) === 3 && ![1100, 1200, 1300].some((x) => keep.list.some((e) => e.x === x)),
      "and when they stay away, the three left longest ago go",
    );
  }
  const slow = crowded();
  slow.leave(1, T + 2 * HOUR);
  slow.sweep(new Set(), T + 2 * HOUR + 60_000);
  slow.hear(9, "t9", M.PUT, [1, 40000, 0, M.BUILT], T + 2 * HOUR + 61_000);
  ok(slow.list.length === 16 && gone(slow) === 0, "nor while a page takes a minute to load, whether the room sweeps or another begins a lantern");
  slow.hear(1, "t1", M.ASK, [], T + 2 * HOUR + 90_000);
  slow.sweep(new Set([1, 9]), T + 3 * HOUR);
  ok(slow.list.length === 16 && gone(slow) === 0, "and none go once it is back");
  const restart = new M.LanternKeep();
  restart.load(JSON.parse(JSON.stringify(crowded().save())));
  restart.sweep(new Set(), T + 2 * HOUR);
  restart.hear(1, "t1", M.ASK, [], T + 2 * HOUR + 5000);
  restart.sweep(new Set([1]), T + 3 * HOUR);
  ok(restart.list.length === 15 && gone(restart) === 0, "nor does a room that restarts take those it finds gone for leavers at once");
  const busy = new M.LanternKeep();
  for (let who = 1; who <= M.LIST_MAX + 20; who++) {
    busy.hear(who, `t${who}`, M.PUT, [1, who * 100, 0, M.BUILT], T + who);
    busy.leave(who, T + who);
  }
  ok(
    busy.list.length <= M.LIST_MAX && busy.list.at(-1).x === (M.LIST_MAX + 20) * 100,
    `however many come and go in that while, the list stays within its limit and still takes a new one (${busy.list.length})`,
  );
  const other = new M.LanternKeep();
  other.hear(1, "t1", M.PUT, [1, 100, 0, M.BUILT], T);
  other.leave(1, T);
  other.hear(1, "t2", M.ASK, [], T + HOUR);
  other.leave(1, T + 2 * HOUR);
  ok(other.list[0].at === T, "another player who got the leaver's number changes no age");
  const direct = new M.LanternKeep();
  for (let sid = 1; sid <= 4; sid++) direct.hear(5, "t5", M.PUT, [sid, sid * 1000, 0, M.BUILT], 1e9);
  ok(direct.list.map((e) => e.sid).join() === "2,3,4", "the room holds a present builder to three too");
  direct.save();
  direct.hear(5, "t5", M.PUT, [4, 4000, 0, 2], 1e9);
  ok(direct.dirty && direct.save().list.length === 2, "a finished lantern told of as unfinished is no longer stored as finished");
  direct.hear(5, "t5", M.GONE, [3], 1e9);
  ok(direct.dirty && direct.save().list.length === 1 && !direct.dirty, "nor one its builder took away");
  direct.hear(6, undefined, M.PUT, [1, 9000, 0, M.BUILT], 1e9);
  direct.hear(6, undefined, M.ASK, [], 1e9);
  ok(!direct.list.some((e) => e.x === 9000), "a page without a token that asks anew has nothing kept, since nothing could be handed back");
  direct.hear(6, undefined, M.PUT, [1, 9000, 0, M.BUILT], 1e9);
  direct.leave(6, 1e9);
  direct.leave(5, 1e9);
  const next = direct.save().next;
  const reread = new M.LanternKeep();
  reread.load(JSON.parse(JSON.stringify(direct.save())));
  reread.hear(7, "t7", M.PUT, [1, 7000, 0, M.BUILT], 1e9);
  reread.leave(7, 1e9);
  ok(
    next === 3 && new Set(reread.list.map((e) => e.sid)).size === 3 && reread.list.at(-1).sid === 3,
    `a restarted room goes on numbering where it was (${reread.list.map((e) => e.sid)})`,
  );
  const snow = new M.SnowKeep();
  ok(!snow.dirty, "a room with nothing new has nothing to store");
  snow.lanterns.hear(1, "t1", M.PUT, [5, 1000, 0, 3], 1e9);
  ok(!snow.dirty && snow.save().lanterns.list.length === 0, "a lantern being built is not stored");
  snow.lanterns.hear(1, "t1", M.PUT, [5, 1000, 0, M.BUILT], 1e9);
  ok(snow.dirty, "a finished one is");
  const saved = JSON.parse(JSON.stringify(snow.save()));
  snow.lanterns.hear(1, "t1", M.PUT, [5, 1000, 0, M.BUILT], 1e9);
  ok(!snow.dirty && saved.lanterns.list.length === 1, "once: telling of it again stores nothing");
  snow.leave(1, 2e9);
  ok(snow.dirty && snow.lanterns.take().length === 1, "the snow keep hands a leaver's lanterns over with their snowmen");
  const again = new M.SnowKeep();
  again.load({ ...saved, lanterns: { next: 7, list: [...saved.lanterns.list, { owner: 1, sid: 2 }, null, { ...saved.lanterns.list[0], state: 99 }] } });
  again.sweep(new Set(), 2e9);
  ok(
    again.lanterns.list.length === 1 && again.lanterns.list[0].owner === ROOM && again.lanterns.list[0].sid === 7,
    "a restarted room reads what it stored, drops what it cannot read, and takes over the lanterns of those no longer there",
  );
  const old = new M.SnowKeep();
  old.load({ next: 4, list: [] });
  ok(old.next === 4 && old.lanterns.list.length === 0, "and reads what a server from before the lanterns stored");
}

for (const [ids, how] of [
  [[1, 2, 3], "under their old numbers"],
  [[2, 3, 1], "under each other's numbers"],
  [[7, 8, 9], "under new numbers"],
]) {
  const keep = new M.LanternKeep();
  const r = room(keep);
  const left = r.join(5);
  const [a, b, c] = [1, 2, 3].map((id) => r.join(id));
  r.run(1);
  finished(left, 50, 0);
  finished(a, 10, 0);
  a.book.begin(10, 20);
  finished(b, 30, 0);
  r.run(3);
  r.leave(left);
  r.run(7);
  const places = (page) =>
    page.book.list
      .map((l) => `${l.x}/${l.z}`)
      .sort()
      .join();
  const before = seen(c);
  let fewest = 9;
  let newest = 9;
  r.restart([0, ...ids], () => {
    for (const page of [a, b, c]) {
      fewest = Math.min(fewest, page.book.list.length);
      for (const l of page.book.list) newest = Math.min(newest, l.ringAgeS);
    }
  });
  ok(
    fewest === 4 && newest > 6 && [a, b, c].every((page) => places(page) === "10/0,10/20,30/0,50/0"),
    `after a server restart all come back ${how}, and no page ever misses a lantern or sees one laid anew (${fewest}, ${before} | ${seen(c)})`,
  );
  ok(
    c.book.list.filter((l) => l.x === 10).every((l) => l.owner === a.id) && c.book.list.find((l) => l.x === 30).owner === b.id,
    `and each is its builder's (${seen(c)})`,
  );
}

{
  const r = room();
  const a = r.join(1);
  const b = r.join(2);
  r.run(1);
  a.book.begin(10, 0);
  r.run(2);
  a.online = b.online = false;
  r.run(3);
  b.online = true;
  b.book.welcome("sirkka");
  r.run(4);
  ok(seen(b) === "1:10,0:1", `a builder who is slower to come back keeps theirs meanwhile (${seen(b)})`);
  r.run(3);
  ok(seen(b) === "", `and one who does not come back does not (${seen(b)})`);
}

{
  const r = room();
  const a = r.join(1);
  const b = r.join(2);
  r.run(1);
  a.book.begin(10, 0);
  const mine = b.book.begin(20, 0);
  r.run(2);
  a.online = false;
  b.book.welcome("yllas");
  ok(b.book.list.length === 1 && b.book.list[0] === mine, `in another room the old room's lanterns go at once and the own stay (${seen(b)})`);
}

{
  const r = room();
  const b = r.join(2);
  b.book.hear(ROOM, M.PUT, [5, 1000, 0, M.BUILT]);
  b.book.hear(3, M.PUT, [8, 2000, 0, M.BUILT]);
  b.book.welcome("sirkka");
  b.book.hear(ROOM, M.PUT, [5, 2000, 0, M.BUILT]);
  b.book.hear(3, M.PUT, [8, 2000, 0, M.BUILT]);
  b.book.hear(ROOM, M.GONE, [5]);
  ok(seen(b) === `${ROOM}:10,0:6 3:20,0:6`, `nor takes the wrong one away when it hands one back (${seen(b)})`);
  b.book.hear(ROOM, M.PUT, [6, 1000, 0, M.BUILT]);
  ok(seen(b) === `${ROOM}:10,0:6 3:20,0:6`, `a room that numbers its lanterns anew after a restart moves none of them (${seen(b)})`);
  b.book.hear(ROOM, M.PUT, [7, 2000, 0, M.BUILT]);
  b.online = false;
  b.book.welcome("sirkka");
  r.run(20);
  ok(b.book.list.length === 2, "nothing goes for not being told of while the connection is away again");
}

if (bad) process.exit(1);
