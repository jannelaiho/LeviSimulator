// Node unit checks for live races between players (src/race/model.ts) and the room's check of their messages
// (validRace in src/net/protocol.ts): hosting, joining, the start, standings, a dropped connection, stale racers.
import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: `export * from "./src/race/model.ts"; export { validRace, RACE_MAX } from "./src/net/protocol.ts";`,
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

// a room that relays every accepted message to everyone, the sender too, as worker/room.ts does
const room = () => {
  const players = [];
  let refused = 0;
  const add = (id, nick, opts = {}) => {
    const p = { id, nick, online: true, near: true, s: [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0, ""], book: null, sent: [] };
    p.book = new m.RaceBook(
      (op, data) => {
        if (!p.online) return false;
        if (!m.validRace(op, data, p.id, p.s)) {
          refused++;
          return true;
        }
        p.sent.push(op);
        for (const q of players) if (q.online) q.book.onMsg(p.id, p.nick, op, data, clock.t);
        return true;
      },
      () => ({ id: p.online ? p.id : 0, nick: p.nick }),
      () => opts.near?.() ?? true,
    );
    players.push(p);
    return p;
  };
  return { add, refused: () => refused };
};
const clock = { t: 100 };
const tickAll = (...ps) => {
  for (const p of ps) p.book.tick(clock.t);
};
const advance = (s, ...ps) => {
  const end = clock.t + s;
  while (clock.t < end) {
    clock.t = Math.min(end, clock.t + 0.25);
    tickAll(...ps);
  }
};

// --- a whole race between two players
{
  const r = room();
  const A = r.add(1, "Anna");
  const B = r.add(2, "Pekka");
  const race = A.book.host("piste1", 10, 20, 777, clock.t);
  check(!!race && race.phase === "gather" && race.racers.length === 1, "hosting starts a race that gathers, the host its only racer");
  const offer = B.book.offers.get(777);
  check(
    !!offer && offer.nick === "Anna" && offer.x === 10 && offer.z === 20 && offer.course === "piste1",
    "the open reaches the other player as an offer with the start in metres",
  );
  check(!A.book.offers.has(777), "the host does not offer their own race to themself");
  check(!A.book.start(clock.t), "the host cannot start alone");
  B.book.join(offer, clock.t);
  check(A.book.race.racers.length === 2 && A.book.race.racers[1].id === 2, "a join puts the player in the host's roster");
  check(B.book.race.inRoster && B.book.race.racers.map((q) => q.id).join() === "1,2", "the roster confirms the joiner, host first");
  advance(4, A, B);
  check(A.book.race.phase === "gather" && B.book.race?.phase === "gather", "both keep gathering while the host repeats the open");
  check(A.book.start(clock.t), "the host starts once someone is in");
  check(A.book.race.phase === "count" && B.book.race.phase === "count", "both count down");
  advance(3, A, B);
  check(A.book.race.phase === "run" && B.book.race.phase === "run", "GO after three seconds");
  A.book.progress(100, clock.t);
  B.book.progress(60, clock.t);
  check(B.book.race.racers[0].s === 100 && A.book.race.racers[1].s === 60, "progress marks reach the other racer");
  check(A.book.ranking()[0].id === 1 && B.book.ranking()[0].id === 1, "the racer further down leads on both screens");
  advance(5, A, B);
  B.book.finish(50.25, clock.t);
  check(B.book.ranking()[0].id === 2 && A.book.ranking()[0].id === 2, "a finisher ranks ahead of one still racing");
  check(A.book.race.phase === "run", "the race goes on until everyone has a result");
  A.book.finish(48.5, clock.t);
  check(A.book.race.phase === "over" && B.book.race.phase === "over", "the last finish ends it for both");
  const rk = B.book.ranking();
  check(rk[0].id === 1 && rk[0].time === 48.5 && rk[1].time === 50.25, "the standings agree: fastest first, times to the millisecond");
  advance(m.RESULT_S + 1, A, B);
  check(!A.book.race && !B.book.race, "the standings go away after a while");
  check(r.refused() === 0, "the room refused none of the messages");
}

// --- a racer whose connection drops at the finish still gets everyone's result
{
  clock.t = 1000;
  const r = room();
  const A = r.add(1, "Anna");
  const B = r.add(2, "Pekka");
  A.book.host("piste1", 0, 0, 55, clock.t);
  B.book.join(B.book.offers.get(55), clock.t);
  A.book.start(clock.t);
  advance(3.5, A, B);
  B.online = false;
  A.book.finish(40, clock.t);
  B.book.finish(42, clock.t);
  check(A.book.race.phase === "run" && A.book.race.racers[1].time === null, "while offline, the finish has not reached the host");
  check(B.book.race.racers[0].time === null, "nor the host's finish the offline racer");
  advance(5, A, B);
  B.online = true;
  B.book.reconnected(clock.t);
  check(A.book.race.racers[1].time === 42, "back online, the racer's time reaches the host at once");
  advance(m.DONE_S + 0.5, A, B);
  check(B.book.race.racers[0].time === 40 && B.book.race.phase === "over", "and the host's repeated finish reaches the racer");
}

// --- a racer who is never heard from again counts as out, so the race ends
{
  clock.t = 2000;
  const r = room();
  const A = r.add(1, "Anna");
  const B = r.add(2, "Pekka");
  A.book.host("piste1", 0, 0, 56, clock.t);
  B.book.join(B.book.offers.get(56), clock.t);
  A.book.start(clock.t);
  advance(3.5, A, B);
  B.book.progress(50, clock.t);
  B.online = false;
  A.book.finish(40, clock.t);
  advance(m.STALE_S - 2, A);
  check(A.book.race.phase === "run", "a quiet racer is waited for");
  advance(4, A);
  check(A.book.race.phase === "over" && A.book.race.racers[1].out, "past the resume grace they are out and the race is over");
}

// --- leaving, calling off, refusals
{
  clock.t = 3000;
  const r = room();
  let near = true;
  const A = r.add(1, "Anna", { near: () => near });
  const B = r.add(2, "Pekka");
  const C = r.add(3, "Late");
  A.book.host("piste1", 0, 0, 57, clock.t);
  near = false;
  C.book.join(C.book.offers.get(57), clock.t);
  check(A.book.race.racers.length === 1, "the host does not take a joiner far from the start");
  advance(m.OPEN_S + 0.5, A, B, C);
  check(!C.book.race, "the left-out joiner drops the race once the host's roster leaves them out");
  near = true;
  B.book.join(B.book.offers.get(57), clock.t);
  B.book.leave(clock.t);
  check(!B.book.race && A.book.race.racers.length === 1, "leaving before the start takes the racer off the roster");
  B.book.join(B.book.offers.get(57), clock.t);
  A.book.leave(clock.t);
  check(!A.book.race && !B.book.race && !B.book.offers.has(57), "a host calling it off ends it for the joiners and the offer goes");

  A.book.host("piste1", 0, 0, 58, clock.t);
  advance(m.OPEN_TTL_S - 1, A, B);
  check(B.book.offers.has(58), "an offer stays while the host repeats it");
  A.online = false;
  advance(m.OPEN_TTL_S + 1, B);
  check(!B.book.offers.has(58), "an offer the host stopped repeating expires");
}

// --- the room's check of race messages
{
  const s = [1000, 0, 2000, 0, 1, 0, 0, 0, 0, 0, 0, ""];
  const v = m.validRace;
  check(v("open", [5, 9, "piste1", 1500, 2500], 5, s), "the host opens next to where they stand");
  check(!v("open", [5, 9, "piste1", 1500, 2500], 6, s), "nobody else opens a host's race");
  check(!v("open", [5, 9, "piste1", 99000, 2500], 5, s), "an open far from the sender is refused");
  check(!v("open", [5, 9, "piste1", 1500, 2500], 5, [...s.slice(0, 11), "bar"]), "no race opens indoors");
  check(!v("open", [5, 9, "", 1500, 2500], 5, s), "an open names its course");
  check(v("join", [5, 9], 6, s) && !v("join", [5, 9], 5, s), "joining is for the others");
  check(v("roster", [5, 9, 6, 7], 5, s) && !v("roster", [5, 9, 6, 6], 5, s) && !v("roster", [5, 9, 5], 5, s), "a roster lists other players once each");
  check(!v("roster", [5, 9, 6, 7, 8, 10, 11, 12], 5, s), `a roster holds at most ${m.RACE_MAX - 1} besides the host`);
  check(v("prog", [5, 9], 5, s) && !v("prog", [5, 9], 6, s), "only the host starts");
  check(v("done", [5, 9, 42000], 6, s) && !v("done", [5, 9, 10], 6, s) && !v("done", [5, 9, 2e6], 6, s), "finish times are bounded");
  check(v("mark", [5, 9, 300], 6, s) && !v("mark", [5, 9, -1], 6, s), "progress is metres along the course");
  check(!v("pass", [5, 9], 5, s) && !v("leave", [0, 9], 5, s), "unknown ops and a host id of 0 are refused");
}

// --- ranking
{
  const R = (id, time, s, out = false) => ({ id, nick: "", s, time, out, heard: 0 });
  const rk = m.rank([R(1, null, 300), R(2, 55, 0), R(3, null, 500, true), R(4, 51, 0), R(5, null, 400)]);
  check(rk.map((q) => q.id).join() === "4,2,5,1,3", "finishers by time, then racers by distance, then those out");
  check(
    m.ordinal(1) === "1st" && m.ordinal(2) === "2nd" && m.ordinal(3) === "3rd" && m.ordinal(4) === "4th" && m.ordinal(11) === "11th",
    "places read as 1st, 2nd, 3rd",
  );
}

if (failures) {
  console.log(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log("\nall race checks passed");
