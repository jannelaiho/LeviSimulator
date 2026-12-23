import { buildArt } from "./helpers/art.mjs";

const out = await buildArt({
  contents: `export * from "./src/interiors/knots.ts";
    export { makeLayout } from "./src/interiors/layout.ts";
    export { iconFor } from "./src/ui/touchIcons.ts";`,
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const spot = { x: 0, z: 0 };
const setup = (guests) => {
  const log = [];
  const room = { guests, standing: true };
  const talk = new M.KnotTalk({
    bathers: () => room.guests,
    say: (from, text) => log.push(`${from.name}: ${text}`),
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

{
  const { log, talk, run } = setup([far, near]);
  ok(talk.label === M.ADMIRE, "at first they look like knots");
  talk.look(spot);
  run(5);
  ok(talk.label === M.ADMIRE, "the prompt does not give the turn away while the builder talks");
  run(10);
  const told = M.TALK.map((t) => `${t.voice === "builder" ? "near" : "far"}: ${t.text}`);
  ok(JSON.stringify(log) === JSON.stringify([...told, "far leaves", M.TRUTH]), "the nearest guest built them, the other one leaves, and it is told once");
  ok(talk.label === M.AGAIN, "then they are dark spots");
  talk.look(spot);
  ok(log.at(-1) === M.STILL[0], "looking again gives a short answer");
  run(0.1, null);
  run(0.1);
  ok(talk.label === M.ADMIRE, "the next visit starts afresh");
}
{
  const { log, talk, run } = setup([near]);
  talk.look(spot);
  run(15);
  ok(log.length === 4 && log.at(-1) === M.TRUTH, "with one guest nobody leaves");
}
{
  const { log, talk, run } = setup([]);
  talk.look(spot);
  run(15);
  ok(JSON.stringify(log) === JSON.stringify([M.ALONE]), "an empty sauna tells it in writing");
}
{
  const { log, room, talk, run } = setup([near, far]);
  talk.look(spot);
  run(1);
  room.guests = [far];
  run(8);
  ok(log.length === 1, "a builder who has gone says nothing more");
}
{
  const { log, talk, run } = setup([near, far]);
  for (let i = 0; i <= M.TALK.length; i++) {
    talk.look(spot);
    run(0.2);
  }
  ok(log.length === M.TALK.length + 2 && log.at(-1) === M.TRUTH, "pressing again brings the next line at once");
}
{
  const { log, talk, run } = setup([near]);
  for (let i = 0; i < M.TALK.length; i++) {
    talk.look(spot);
    run(0.2);
  }
  ok(log.length === M.TALK.length && log.at(-1) === M.TRUTH, "with one guest no press is lost on the missing one");
}
{
  const { log, room, talk, run } = setup([near, far]);
  talk.look(spot);
  run(5);
  room.standing = false;
  run(15);
  ok(!log.includes(M.TRUTH) && talk.label === M.AGAIN, "somebody who sat down or walked off is not told that they stand");
}
{
  const { log, talk, run } = setup([near, far]);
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
ok(M.iconFor(M.ADMIRE) === "eye" && M.iconFor(M.AGAIN) === "eye", "the touch button shows an eye");

process.exit(bad ? 1 : 0);
