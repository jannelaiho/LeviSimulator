import { buildArt } from "./helpers/art.mjs";
import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();

const out = await buildArt({
  contents: `export * from "./src/interiors/knots.ts";
    export { InteriorSystem } from "./src/interiors/index.ts";
    export { InteriorLife } from "./src/interiors/life.ts";
    export { makeCollider, makeLayout } from "./src/interiors/layout.ts";
    export { iconFor } from "./src/ui/touchIcons.ts";`,
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const spot = { x: 0, z: 0 };
const setup = (guests, builder = near) => {
  const log = [];
  const room = { guests, builder, standing: true };
  const talk = new M.KnotTalk({
    builder: () => room.builder,
    guests: () => room.guests,
    say: (from, _voice, text) => log.push(`${from.name}: ${text}`),
    leave: (who) => {
      log.push(`${who.name} leaves`);
      room.guests = room.guests.filter((g) => g !== who);
    },
    tell: (text) => log.push(text),
    standingAt: (at) => at === spot && room.standing,
  });
  const run = (seconds, id = "v44") => {
    for (let i = 0; i < seconds * 10; i++) talk.update(0.1, id);
  };
  run(0.1);
  return { log, room, talk, run };
};
const near = { name: "near", x: 1, z: 0 };
const far = { name: "far", x: 3, z: 0 };
const farther = { name: "farther", x: 4, z: 0 };

{
  const { log, talk, run } = setup([farther, far]);
  ok(talk.label === M.ADMIRE, "at first they look like knots");
  talk.look(spot);
  run(5);
  ok(talk.label === M.ADMIRE, "the prompt does not give the turn away while the builder talks");
  run(10);
  const told = M.TALK.map((t) => `${t.voice === "builder" ? "near" : "far"}: ${t.text}`);
  ok(JSON.stringify(log) === JSON.stringify([...told, "far leaves", M.TRUTH]), "the builder tells, the nearest guest leaves, and it is told once");
  ok(talk.label === M.AGAIN, "then they are dark spots");
  talk.look(spot);
  ok(log.at(-1) === M.STILL[0], "looking again gives a short answer");
  run(0.1, null);
  run(0.1);
  ok(talk.label === M.ADMIRE, "the next visit starts afresh");
}
{
  const { log, talk, run } = setup([]);
  talk.look(spot);
  run(15);
  ok(log.length === 4 && log.at(-1) === M.TRUTH, "with only the builder there nobody leaves");
}
{
  const { log, room, talk, run } = setup([far]);
  talk.look(spot);
  run(1);
  room.builder = undefined;
  run(8);
  ok(log.length === 1, "a builder who has gone says nothing more");
}
{
  const { log, talk, run } = setup([far]);
  for (let i = 0; i <= M.TALK.length; i++) {
    talk.look(spot);
    run(0.2);
  }
  ok(log.length === M.TALK.length + 2 && log.at(-1) === M.TRUTH, "pressing again brings the next line at once");
}
{
  const { log, talk, run } = setup([]);
  for (let i = 0; i < M.TALK.length; i++) {
    talk.look(spot);
    run(0.2);
  }
  ok(log.length === M.TALK.length && log.at(-1) === M.TRUTH, "with only the builder there no press is lost on the missing one");
}
{
  const { log, room, talk, run } = setup([far]);
  talk.look(spot);
  run(5);
  room.standing = false;
  run(15);
  ok(!log.includes(M.TRUTH) && talk.label === M.AGAIN, "somebody who sat down or walked off is not told that they stand");
}
{
  const { log, talk, run } = setup([far]);
  talk.look(spot);
  run(1);
  run(15, null);
  ok(log.length === 1, "leaving the sauna ends the talk");
}

const lay = M.makeLayout({ id: "v44", kind: "sauna", name: "Sauna", area: 0 });
const point = lay.points.find((p) => p.kind === "knots");
const knots = lay.props.find((p) => p.t === "benchKnots");
const bench = lay.props.find((p) => p.t === "lauteet");
ok(point && !lay.solids.some((r) => point.x > r.x0 && point.x < r.x1 && point.z > r.z0 && point.z < r.z1), "a player can stand at the knots");
ok(lay.points.indexOf(point) === lay.points.length - 1, "the point comes last, so the others keep their places");
ok(
  M.BENCH_KNOTS.every(
    ([x, z, r]) =>
      Math.abs(((knots.x + x - (bench.x - bench.w / 2) - 0.11 + 0.06) % 0.12) - 0.06) + r <= 0.0501 && knots.z + z + r < bench.z + bench.d / 2 - 0.1,
  ),
  "every spot lies on a slat of the lower bench",
);
ok(M.STILL.some((l) => l.includes("Nine")) && M.BENCH_KNOTS.length === 9, "there are as many spots as the player counts");
const spots = M.BENCH_KNOTS.map(([x, z]) => [knots.x + x, knots.z + z]);
const toSpots = (q) => Math.min(...spots.map(([x, z]) => Math.hypot(q.x - x, q.z - z)));
const sitters = Array.from({ length: 24 }, (_, hour) => {
  const guests = new M.InteriorLife();
  guests.setLayout(lay);
  guests.setHour(hour);
  return guests.activeSpots.filter((q) => q.act === "sauna");
});
const isBuilder = (q) => q.role === M.BENCH_BUILDER;
ok(
  sitters.every((there) => there.filter(isBuilder).length === 1),
  "the bench builder sits there at every hour",
);
ok(
  sitters.flat().every((q) => (isBuilder(q) ? toSpots(q) > 0.3 && toSpots(q) < 0.6 : toSpots(q) > 0.75)),
  "he sits beside the spots, and no other guest is near them",
);
ok(Math.max(...sitters.map((there) => there.length)) === 4, "a busy evening still has three other guests");
ok(M.iconFor(M.ADMIRE) === "eye" && M.iconFor(M.AGAIN) === "eye", "the touch button shows an eye");

const hook = { fresh: () => fresh, talks: () => fresh, label: () => M.ADMIRE, use: () => (fresh = false) };
let fresh = true;
const life = {
  playerSeats: new Set(),
  seatsTaken: new Set(),
  canMakeRoom: () => true,
  activeSpots: [],
  nearest: (x, z) => ({ label: "sauna-goer", line: () => "", x, z }),
};
const pushed = [];
const room = Object.create(M.InteriorSystem.prototype, {
  entry: { value: () => ({ lay, col: M.makeCollider(lay) }) },
  life: { value: life },
  knotsHook: { value: hook },
  focus: { value: null, writable: true },
  busy: { value: false },
  pickedKey: { value: "", writable: true },
  anim: { value: {} },
  o: { value: { hooks: { push: (c) => pushed.push(c) } } },
});
const inside = { interior: { id: "v44", x: 0, z: 0, yaw: 0, seat: -1 } };
const offered = (x, z, yaw = 0) => {
  Object.assign(inside.interior, { x, z, yaw });
  const t = room.target(inside);
  return t?.kind === "point" ? t.p.kind : t?.kind;
};
const front = [];
for (let x = bench.x - bench.w / 2 + 0.3; x < bench.x + bench.w / 2 - 0.2; x += 0.1)
  for (const z of [-4.7, -4.4, -4.1]) for (const yaw of [0, 1.6, -1.6, 3.1]) front.push([x, z, yaw]);
const seatsOnBench = lay.seats.flatMap((q, i) => (q.z < -4 ? [i] : []));
for (const [name, taken] of [
  ["empty", []],
  ["full", seatsOnBench],
  ["half full", seatsOnBench.slice(0, 3)],
]) {
  life.seatsTaken = new Set(taken);
  ok(
    front.every((at) => offered(...at) === "knots"),
    `all along the front, facing any way, E admires the knots in a ${name} sauna`,
  );
}
const stove = lay.points.find((p) => p.kind === "kiuas");
room.focus = null;
ok(offered(stove.x, stove.z - 0.3, 3.1) === "kiuas", "and where both are in reach, the nearer stove keeps E");
const seated = seatsOnBench.map((seat) => {
  Object.assign(inside.interior, { x: lay.seats[seat].x, z: lay.seats[seat].z, yaw: lay.seats[seat].yaw, seat });
  return room.target(inside)?.kind;
});
inside.interior.seat = -1;
ok(seated.length === 6 && seated.every((kind) => kind === "stand"), "from every place on the benches E stands up");
ok(offered(stove.x, stove.z) === "kiuas", "at the stove E still throws löyly");
life.seatsTaken = new Set();
const free = lay.seats.find((q) => q.z > -5.2 && q.z < -4 && q.x > 0);
offered(free.x, -4.7);
room.touchPick(inside, `s${lay.seats.indexOf(free)}`);
room.target(inside);
room.interact(inside);
ok(fresh && pushed[0]?.type === "sit" && pushed[0].seat === lay.seats.indexOf(free), "a tap on the Sit button sits down");
room.focus = null;
offered(free.x, -4.7);
room.interact(inside);
ok(!fresh && offered(free.x, -4.7) === "seat", "one press later E sits down on the same place");

fresh = true;
Object.assign(life, { seatsTaken: new Set(seatsOnBench), nearest: (x, z) => ({ label: M.BENCH_BUILDER, line: () => "", x, z }) });
room.focus = null;
ok(offered(0.4, -3.3) === "npc", "from further off E talks to the builder");
room.interact(inside);
ok(!fresh, "and that starts the same talk");

process.exit(bad ? 1 : 0);
