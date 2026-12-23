import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `export * from "./src/race/model.ts"; export * from "./src/race/routes.ts"; export * from "./src/race/results.ts"; export { validRace, RACE_MAX } from "./src/net/protocol.ts"; export { StartHold } from "./src/race/standStill.ts"; export { stepSki } from "./src/sim/physics.ts"; export { newState, TICK } from "./src/sim/state.ts";`,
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

{
  const r = room();
  const A = r.add(1, "Anna");
  const B = r.add(2, "Pekka");
  const race = A.book.host("piste1", 10, 20, 777, clock.t);
  check(!!race && race.phase === "gather" && race.racers.length === 1, "hosting starts a race that gathers, the host its only racer");
  const offer = B.book.offers.get(m.offerKey(1, 777));
  check(
    !!offer && offer.nick === "Anna" && offer.x === 10 && offer.z === 20 && offer.course === "piste1",
    "the open reaches the other player as an offer with the start in metres",
  );
  check(!A.book.offers.has(m.offerKey(1, 777)), "the host does not offer their own race to themself");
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

{
  clock.t = 1000;
  const r = room();
  const A = r.add(1, "Anna");
  const B = r.add(2, "Pekka");
  A.book.host("piste1", 0, 0, 55, clock.t);
  B.book.join(B.book.offers.get(m.offerKey(1, 55)), clock.t);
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

{
  clock.t = 2000;
  const r = room();
  const A = r.add(1, "Anna");
  const B = r.add(2, "Pekka");
  A.book.host("piste1", 0, 0, 56, clock.t);
  B.book.join(B.book.offers.get(m.offerKey(1, 56)), clock.t);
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

{
  clock.t = 2500;
  const r = room();
  const A = r.add(1, "Anna");
  const B = r.add(2, "Pekka");
  A.book.host("piste1", 0, 0, 57, clock.t);
  B.book.join(B.book.offers.get(m.offerKey(1, 57)), clock.t);
  A.book.start(clock.t);
  advance(3.5, A, B);
  A.book.finish(38, clock.t);
  B.book.strangers(clock.t);
  check(B.book.race.phase === "run" && B.book.race.racers[0].time === 38, "back with a new id, a racer still finishes and keeps the times already heard");
  const sent = B.sent.length;
  B.book.finish(42, clock.t);
  B.book.onMsg(1, "Anna", "done", [1, 57, 50_000], clock.t);
  advance(m.DONE_S + 1, B);
  check(B.book.race.racers[0].time === 38 && B.book.race.me.time === 42, "nothing said under the old ids changes the standings");
  check(B.sent.length === sent && A.book.race.racers[1].time === null, "and the racer says nothing under them either");
  check(B.book.race.phase === "over", "the race ends");
  B.book.reconnected(clock.t);
  check(B.sent.length === sent, "a second reconnect does not repeat the old result under the new id");
  B.book.leave(clock.t);
  A.book.leave(clock.t);
  A.book.race = null;
  A.book.host("piste1", 0, 0, 58, clock.t);
  A.book.strangers(clock.t);
  check(!A.book.race, "a race that was still gathering is let go");
  A.book.against(["Rival"], "piste1", 0, 0, clock.t);
  A.book.strangers(clock.t);
  check(A.book.race?.solo && !A.book.race.racers[1].out, "a race against villagers does not notice");
}

{
  clock.t = 3000;
  const r = room();
  let near = true;
  const A = r.add(1, "Anna", { near: () => near });
  const B = r.add(2, "Pekka");
  const C = r.add(3, "Late");
  A.book.host("piste1", 0, 0, 57, clock.t);
  near = false;
  C.book.join(C.book.offers.get(m.offerKey(1, 57)), clock.t);
  check(A.book.race.racers.length === 1, "the host does not take a joiner far from the start");
  advance(m.OPEN_S + 0.5, A, B, C);
  check(!C.book.race, "the left-out joiner drops the race once the host's roster leaves them out");
  near = true;
  B.book.join(B.book.offers.get(m.offerKey(1, 57)), clock.t);
  B.book.leave(clock.t);
  check(!B.book.race && A.book.race.racers.length === 1, "leaving before the start takes the racer off the roster");
  B.book.join(B.book.offers.get(m.offerKey(1, 57)), clock.t);
  A.book.leave(clock.t);
  check(!A.book.race && !B.book.race && !B.book.offers.has(m.offerKey(1, 57)), "a host calling it off ends it for the joiners and the offer goes");

  A.book.host("piste1", 0, 0, 58, clock.t);
  advance(m.OPEN_TTL_S - 1, A, B);
  check(B.book.offers.has(m.offerKey(1, 58)), "an offer stays while the host repeats it");
  A.online = false;
  advance(m.OPEN_TTL_S + 1, B);
  check(!B.book.offers.has(m.offerKey(1, 58)), "an offer the host stopped repeating expires");
}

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

{
  const R = (id, time, s, out = false) => ({ id, nick: "", s, time, out, heard: 0 });
  const rk = m.rank([R(1, null, 300), R(2, 55, 0), R(3, null, 500, true), R(4, 51, 0), R(5, null, 400)]);
  check(rk.map((q) => q.id).join() === "4,2,5,1,3", "finishers by time, then racers by distance, then those out");
  check(
    m.ordinal(1) === "1st" && m.ordinal(2) === "2nd" && m.ordinal(3) === "3rd" && m.ordinal(4) === "4th" && m.ordinal(11) === "11th",
    "places read as 1st, 2nd, 3rd",
  );
}

{
  clock.t = 4000;
  const r = room();
  const A = r.add(1, "Anna");
  const B = r.add(2, "Pekka");
  const C = r.add(3, "Troll");
  A.book.host("piste1", 0, 0, 60, clock.t);
  C.book.onMsg(3, "Troll", "leave", [3, 60], clock.t);
  B.book.onMsg(3, "Troll", "leave", [3, 60], clock.t);
  check(B.book.offers.has(m.offerKey(1, 60)), "another player's leave with the same token does not remove the offer");
  B.book.onMsg(3, "Troll", "open", [3, 60, "piste9", 0, 0], clock.t);
  check(B.book.offers.get(m.offerKey(1, 60)).course === "piste1", "nor does their open overwrite it");
  B.book.offers.delete(m.offerKey(3, 60));
  B.book.join(B.book.offers.get(m.offerKey(1, 60)), clock.t);
  C.online = false;
  B.online = false;
  A.book.start(clock.t);
  advance(1.1, A);
  B.online = true;
  advance(0.5, A, B);
  advance(1, A, B);
  check(B.book.race?.phase === "count", "a joiner who missed the start hears a repeat during the countdown");
  check(Math.abs(B.book.race.goAt - A.book.race.goAt) < 0.6, "and goes at about the same moment as the host");
  C.online = true;
  advance(1, A, B, C);
  check(!B.book.offers.has(m.offerKey(1, 60)), "a started race is no longer offered");
  check(A.book.race.phase === "run" && B.book.race.phase === "run", "both race");
  A.book.progress(100, clock.t);
  B.book.progress(120, clock.t);
  B.book.finish(30, clock.t);
  for (let i = 0; i < (m.STALL_S + 2) * 4; i++) {
    clock.t += 0.25;
    A.book.progress(100, clock.t);
    tickAll(A, B);
  }
  check(A.book.race.phase === "over" && A.book.race.me.out, "a racer who stopped moving down the course is out, so the race ends");
  check(B.book.race?.phase === "over", "for the others too");
}

{
  const J = new m.Judge();
  J.reset(0, 0);
  check(J.step(500, 2, 1, 0, 0, true, 0.1, 0.25) === "on" && J.penalty === 0, "standing at the start line at GO costs nothing");
  J.reset(0, 30);
  J.step(500, 30, 1, 0, 30, true, 0.1, 0.25);
  check(J.penalty === m.FALSE_PENALTY_S + (30 - m.FALSE_M) * m.FALSE_S_PER_M, "already well down the course at GO is a jumped start");
  J.reset(0, 58);
  J.step(500, 58, 1, 0, 58, true, 0.1, 0.25);
  check(J.penalty > 12, `waiting far down the course costs more than the head start is worth (+${J.penalty} s for 58 m)`);
  J.reset(0, 0);
  let v = "on";
  for (let i = 0; i < 40 && v === "on"; i++) v = J.step(500, 10 + i, 60, 0, 0, true, i * 0.25, 0.25);
  check(v === "out", "off the piste for too long is out");
  J.reset(0, 0);
  check(J.step(500, 5, 1, 0, 0, false, 1, 0.25) === "out", "off the skis is out");
  J.reset(0, 0);
  check(J.step(500, 5, 1, 200, 0, true, 1, 0.25) === "out", "a teleport is out");
  J.reset(0, 0);
  J.step(500, 300, 1, 0, 0, true, 1, 0.25);
  check(J.step(500, 200, 1, 0, 0, true, 1.25, 0.25) === "on" && J.s === 300, "the furthest point counts, not a step back");
  check(J.step(500, 490, 2, 0, 0, true, 2, 0.25) === "finish", "near the bottom on the line is the finish");
}

{
  const roads = [
    {
      id: "t1",
      kind: "track",
      width: 3,
      points: [
        [0, 0],
        [300, 0],
      ],
    },
    {
      id: "t2",
      kind: "track",
      width: 3,
      points: [
        [600, 0],
        [300, 0],
      ],
    },
    {
      id: "t3",
      kind: "track",
      width: 3,
      points: [
        [600, 0],
        [900, 0],
      ],
    },
    {
      id: "p1",
      kind: "path",
      width: 2,
      points: [
        [900, 0],
        [1500, 0],
      ],
    },
  ];
  const ch = m.chains(roads, ["track"]);
  check(ch.length === 1 && ch[0].pts.length === 4 && ch[0].pts[0][0] === 0 && ch[0].pts[3][0] === 900, "ways meeting at plain joints join into one line");
  const fork = m.chains(
    [
      ...roads,
      {
        id: "t4",
        kind: "track",
        width: 3,
        points: [
          [300, 0],
          [300, 500],
        ],
      },
    ],
    ["track"],
  );
  check(fork.length === 3, `a junction of three ways ends the lines there (${fork.length})`);
  const rs = m.buildRoutes(roads);
  const sm = rs.filter((c) => c.kind === "snowmobile");
  check(sm.length === 2 && sm[0].id === "sm:t1:a" && sm[1].id === "sm:t1:b", "a route is raced from either end, with a stable id");
  check(sm[1].pts[0][0] === 900 && Math.abs(sm[1].len - 900) < 1e-6, "the other way starts at the other end");
  check(
    rs.some((c) => c.kind === "kicksled" && c.len === 600),
    "a footpath is a kick-sled route",
  );
  const long = m.cut(
    "x",
    "",
    "car",
    [
      [0, 0],
      [5000, 0],
    ],
    800,
    3000,
  );
  check(long.len === 3000 && long.pts[1][0] === 3000, "a long line is cut to a race length");
  check(
    m.cut(
      "x",
      "",
      "car",
      [
        [0, 0],
        [500, 0],
      ],
      800,
      3000,
    ) === null,
    "a short line is no route",
  );
  check(long.gates.length === 15 && long.gates[14] === 3000, `checkpoints every ~200 m, the finish last (${long.gates.length})`);
  check(m.nextGate(long, 0) === 0 && m.nextGate(long, 250) === 1 && m.nextGate(long, 3000) === 15, "the next checkpoint follows the racer");
  check(m.raceKindOf("taxi") === "car" && m.raceKindOf("kicksled") === "kicksled" && m.raceKindOf("snowcat") === null, "vehicle kinds race in classes");

  const pin = m.cut(
    "h",
    "",
    "car",
    [
      [0, 0],
      [500, 0],
      [500, 30],
      [0, 30],
    ],
    100,
    3000,
  );
  const h = { s: 0, d: 0 };
  m.projectSpan(pin, 10, 30, -40, 200, h);
  check(h.s < 200 && h.d > 25, `near the start, the far leg of a hairpin is not the route yet (s ${h.s.toFixed(0)}, ${h.d.toFixed(0)} m off)`);
  m.projectSpan(pin, 10, 30, 900, 1100, h);
  check(Math.abs(h.s - 1020) < 1 && h.d < 1, "on the way back it is");
  const pt = m.pointAt(pin, 515, [0, 0]);
  check(pt[0] === 500 && pt[1] === 15, "a point along the route");

  const J = new m.Judge();
  J.reset(0, 0, 20, 6);
  let v = "on";
  for (let i = 0; i < 40 && v === "on"; i++) v = J.step(500, 10 + i, 25, 0, 0, true, i * 0.25, 0.25);
  check(v === "out", "a kick sled 25 m off its path for long is out, where a skier would not be");
  J.reset(0, 0, 20, 6);
  check(J.step(500, 5, 1, 0, 0, false, 1, 0.25) === "out", "getting off the vehicle is out");
}

{
  const racer = (id, time, out = false) => ({ id, nick: `r${id}`, s: 0, time, out, heard: 0, moved: 0 });
  const me = racer(2, 61.5);
  const race = { course: "p1", racers: [racer(1, 58), me, racer(3, null, true)], me };
  const res = m.resultOf(race, 4, "Rukka");
  check(
    res && res.place === 2 && res.of === 3 && res.time === 61.5 && res.day === 4 && res.name === "Rukka",
    "a finisher's result has place, field, time and day",
  );
  check(m.resultOf({ ...race, me: race.racers[2] }, 4, "x") === null, "a racer who was out leaves no result");
  check(m.resultOf({ ...race, me: racer(2, null) }, 4, "x") === null, "a racer still on the course leaves no result");
  check(m.resultOf({ course: "p1", racers: [me], me }, 4, "x") === null, "a race with nobody else leaves no result");
  check(m.cleanResults([res, { ...res, place: 9 }, { ...res, time: "1" }, null, "x"]).length === 1, "stored results that do not make sense are dropped");
  check(m.cleanResults(Array.from({ length: 50 }, () => res)).length === m.KEEP, "only the latest results are kept");
  check(m.raceRow([]) === null, "no races, no recap row");
  const one = m.raceRow([res]);
  check(one.value === "2nd of 3" && /Rukka 1:01\.5/.test(one.label), `one race reads place and time (${one.value} / ${one.label})`);
  const many = m.raceRow([res, { ...res, place: 1, time: 50 }, { ...res, place: 3 }]);
  check(many.value === "3" && /best 1st of 3/.test(many.label), `several races read the count and the best (${many.value} / ${many.label})`);
}

{
  let sent = 0;
  const book = new m.RaceBook(
    () => {
      sent++;
      return false;
    },
    () => ({ id: 0, nick: "Anna" }),
  );
  let t = 10;
  const run = (s) => {
    for (const end = t + s; t < end; ) {
      t += 0.25;
      book.tick(t);
    }
  };
  const start = () => {
    const r = book.against(["Rauni", "Reijo", "Nigel"], "piste1", 10, 20, t);
    book.dropVillager(-3);
    run(60);
    book.start(t);
    run(3);
    return r;
  };
  const r = start();
  check(r.phase === "run" && r.racers.length === 3, "a race against villagers runs offline, without the one who never came");
  check(book.against(["Seija"], "piste1", 0, 0, t) === null, "a second race cannot start on top of it");
  book.progress(100, t);
  book.villager(-1, 150, t);
  book.villager(-2, 80, t);
  check(
    book
      .ranking()
      .map((q) => q.nick)
      .join() === "Rauni,Anna,Reijo",
    "villagers and the player are ranked by distance",
  );
  book.villagerDone(-1, 40, t);
  book.finish(42.5, t);
  check(r.phase === "run", "the race waits for the last villager");
  const page = m.resultOf(r, 3, "Piste 1");
  check(page.place === 2 && page.of === 3 && page.villagers === true, "the result says it was against villagers");
  check(
    m
      .cleanResults(JSON.parse(JSON.stringify([page, { ...page, villagers: "x" }])))
      .map((q) => q.villagers)
      .join() === "true,",
    "the mark survives saving, and nothing else passes for it",
  );
  book.villagerDone(-2, 50, t);
  check(r.phase === "over", "the race is over once everyone is down");
  run(10);
  book.reconnected(t);
  check(sent === 0, "nothing of it is sent, not even after a reconnect");
  run(5);
  check(book.race === null, "the standings close by themselves");

  const quit = start();
  book.leave(t);
  check(quit.phase === "over" && quit.me.out && m.resultOf(quit, 3, "Piste 1") === null, "leaving ends it at once and saves no result");
  book.leave(t);

  const stuck = start();
  for (let i = 0; i < 70; i++) {
    book.progress(100 + i, t);
    book.villager(-1, 50, t);
    book.villager(-2, i, t);
    run(1);
  }
  check(!stuck.racers[2].out, "one who is still on the way down after a minute is not");
  check(stuck.racers[1].out && stuck.phase === "run", "a villager who gets stuck is out, and the player races on");
  book.leave(t);
  book.leave(t);
  check(book.host("piste1", 0, 0, 5, t) === null, "a player race still needs a connection");
}

{
  const wait = (deg, { v = 0, input: keys = () => ({}), held = true, xc = false, s = 20 } = {}) => {
    const t = Math.tan((deg * Math.PI) / 180);
    const l = Math.hypot(t, 1);
    const slope = {
      features: { venues: [], lifts: [], pistes: [], roads: [], spawns: [], buildings: [], water: [], trails: [] },
      heightAt: (_x, z) => z * t,
      normalAt: (_x, _z, o) => Object.assign(o, { x: 0, y: 1 / l, z: -t / l }),
      pisteAt: () => ({ id: "p1" }),
      isOnRoad: () => false,
      collide: () => false,
      liftPath: () => null,
    };
    const st = m.newState();
    st.stats.hasSkis = true;
    st.stats.xcSkis = xc ? "classic" : undefined;
    const hold = new m.StartHold();
    const p = Object.assign(st.player, { mode: "ski", x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: -v, yaw: 0, grounded: true, speed: v });
    for (let i = 0; i < s / m.TICK; i++) {
      const input = { forward: 0, right: 0, run: false, jump: false, camYaw: 0, ...keys(i * m.TICK) };
      if (held) hold.step(st, input, m.TICK);
      m.stepSki(st, input, slope, m.TICK);
    }
    return { m: Math.hypot(p.x, p.z), yaw: p.yaw };
  };
  check(
    wait(25, { held: false }).m > 60 && wait(12, { v: 1, held: false }).m > 60,
    "a skier left alone on a steep piste, or gliding on an easy one, slides away",
  );
  check(
    [5, 12, 25, 35].every((deg) => wait(deg).m < 0.5),
    "at a race start the same skier stands, however steep it is",
  );
  check(wait(25, { v: 0.5 }).m < 0.5, "and one who drifts a little stops at once");
  check(wait(12, { v: 4 }).m < 8 && wait(25, { v: 8 }).m < 25, "one who comes in at a glide stops in a few metres");
  const tap = (t) => ({ forward: t < 0.3 ? 1 : 0 });
  check(wait(25, { input: tap }).m < 5 && wait(25, { input: tap, xc: true }).m < 40, "a tap on the push key does not send them down a steep start");
  check(wait(12, { input: () => ({ forward: 1 }), s: 3 }).m > 3, "pushing off still works");
  const taps = (t) => ({ forward: t % 0.8 < 0.3 ? 1 : 0 });
  const glide = (held) => wait(0, { xc: true, input: taps, held, s: 8 }).m;
  check(glide(true) > 5 && Math.abs(glide(true) - glide(false)) < 0.01, "a cross-country skier who pushes in strokes glides between them");
  const steer = (held) => wait(5, { v: 8, input: () => ({ right: 1 }), held, s: 1 }).yaw;
  check(Math.abs(steer(true) - steer(false)) < 0.1, "and one who comes in steering does not skid round");
}

{
  clock.t = 3000;
  const r = room();
  const A = r.add(1, "Anna");
  const B = r.add(2, "Pekka");
  A.book.host("piste1", 0, 0, 58, clock.t);
  B.book.join(B.book.offers.get(m.offerKey(1, 58)), clock.t);
  const go = clock.t + m.COUNT_S;
  B.book.onMsg(1, "Anna", "prog", [1, 58, 3000], clock.t + 1.4);
  B.book.onMsg(1, "Anna", "prog", [1, 58, 2000], clock.t + 1.4);
  check(Math.abs(B.book.race.goAt - (go + 0.4)) < 0.01, "a joiner whose connection stalled at the start goes by the least late countdown");
  B.book.onMsg(1, "Anna", "prog", [1, 58, 1000], clock.t + 3.2);
  check(Math.abs(B.book.race.goAt - (go + 0.4)) < 0.01, "and a later one that is late again changes nothing");
}

if (failures) {
  console.log(`\n${failures} check(s) failed`);
  process.exit(1);
}
console.log("\nall race checks passed");
